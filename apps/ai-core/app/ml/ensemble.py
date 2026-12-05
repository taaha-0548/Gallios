"""Stacked credit-default ensemble shared by training (scripts/train_real) and serving (app.ml.inference).

The class lives inside the app package so pickled models load in the AI service without the
training scripts. Base learners: class-weighted XGBoost, HistGradientBoosting and logistic
regression; an unweighted logistic meta-learner turns their logits into a calibrated PD.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.decomposition import PCA
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, QuantileTransformer
from xgboost import DMatrix, XGBClassifier

SEED = 42
NON_FEATURES = {"record_id", "use_case", "source_dataset", "target_default"}

# One column of every near-duplicate pair (|rho_S| >= 0.98, dataset report, Table "redundancy").
REDUNDANT = {
    "bnpl": ["wallet__online_spend_monthly_pkr_2016_18", "banking__goods_price",
             "derived__credit_utilization", "derived__credit_history_length"],
    "car_loan": ["banking__down_payment_ratio", "derived__car_ltv",
                 "derived__credit_history_length", "derived__credit_utilization"],
    "home_loan": ["fbr__declared_annual_income", "investment__has_securities",
                  "derived__credit_history_length", "derived__credit_utilization"],
    "sme_lending": ["banking__business_annual_revenue", "banking__business_profit_margin",
                    "fbr__pays_business_taxes", "derived__credit_history_length",
                    "derived__credit_utilization"],
}
MAX_LEVELS = 250  # HistGradientBoosting native categorical limit


# --------------------------------------------------------------------------------------------
# Feature engineering (identical in training and serving; a column already present is kept,
# so the serving mapper can supply a unit-harmonised value directly)
# --------------------------------------------------------------------------------------------
def _div(a, b):
    a = pd.to_numeric(a, errors="coerce")
    b = pd.to_numeric(b, errors="coerce")
    with np.errstate(divide="ignore", invalid="ignore"):
        out = a / b.where(b != 0)
    return out.replace([np.inf, -np.inf], np.nan)


def _col(df, c):
    return df[c] if c in df.columns else pd.Series(np.nan, index=df.index)


ENGINEERED = {
    "bnpl": {
        "fe__ext_score_mean": lambda d: d.reindex(columns=["bureau__external_score_1", "bureau__external_score_2",
                                                           "bureau__external_score_3"]).astype(float).mean(axis=1),
        "fe__ext_score_min": lambda d: d.reindex(columns=["bureau__external_score_1", "bureau__external_score_2",
                                                          "bureau__external_score_3"]).astype(float).min(axis=1),
        # Home Credit credit / annuity ~ loan term in months
        "fe__credit_term": lambda d: _div(_col(d, "banking__requested_amount"), _col(d, "banking__requested_instalment")),
        # Home Credit annuity / annual income ~ a payment-to-income ratio
        "fe__payment_to_income": lambda d: _div(_col(d, "banking__requested_instalment"), 12 * _col(d, "banking__monthly_income")),
        "fe__goods_to_credit": lambda d: _div(_col(d, "banking__goods_price"), _col(d, "banking__requested_amount")),
        "fe__employment_to_age": lambda d: _div(_col(d, "banking__employment_years"), _col(d, "banking__age_years")),
        "fe__card_balance_to_income": lambda d: _div(_col(d, "banking__card_avg_balance_12m"), _col(d, "banking__monthly_income")),
        "fe__bureau_outstanding_to_income": lambda d: _div(_col(d, "bureau__active_outstanding"), 12 * _col(d, "banking__monthly_income")),
    },
    "car_loan": {
        "fe__outstanding_to_sanctioned": lambda d: _div(_col(d, "bureau__outstanding_balance"), _col(d, "bureau__sanctioned_limit")),
        "fe__overdue_share": lambda d: _div(_col(d, "bureau__tradelines_overdue"), _col(d, "bureau__tradelines_total")),
        "fe__active_share": lambda d: _div(_col(d, "bureau__tradelines_active"), _col(d, "bureau__tradelines_total")),
        "fe__instalment_to_loan": lambda d: _div(_col(d, "bureau__monthly_instalments"), _col(d, "banking__loan_amount")),
    },
    "home_loan": {
        "fe__revolving_balance_to_income": lambda d: _div(_col(d, "bureau__revolving_balance"), 12 * _col(d, "banking__monthly_income")),
        "fe__outstanding_to_income": lambda d: _div(_col(d, "bureau__total_outstanding_balance"), 12 * _col(d, "banking__monthly_income")),
        "fe__open_account_share": lambda d: _div(_col(d, "bureau__open_credit_accounts"), _col(d, "bureau__total_credit_accounts")),
        "fe__loan_to_income": lambda d: _div(_col(d, "banking__loan_amount"), 12 * _col(d, "banking__monthly_income")),
    },
    "sme_lending": {
        "fe__loan_per_employee": lambda d: _div(_col(d, "banking__loan_amount_approved"), _col(d, "fbr__employees") + 1),
        "fe__disbursed_to_approved": lambda d: _div(_col(d, "banking__loan_amount_disbursed"), _col(d, "banking__loan_amount_approved")),
        "fe__jobs_to_employees": lambda d: _div(_col(d, "fbr__jobs_created") + _col(d, "fbr__jobs_retained"), _col(d, "fbr__employees") + 1),
    },
}


def engineer(df: pd.DataFrame, use_case: str) -> pd.DataFrame:
    df = df.copy()
    for name, fn in ENGINEERED[use_case].items():
        if name not in df.columns or df[name].isna().all():
            df[name] = fn(df)
    return df


def feature_columns(df: pd.DataFrame, use_case: str) -> list[str]:
    drop = NON_FEATURES | set(REDUNDANT[use_case])
    return [c for c in df.columns if c not in drop and not c.endswith("__provenance")]


def fit_categories(df: pd.DataFrame, feats: list[str]) -> dict[str, list[str]]:
    cats = {}
    for c in feats:
        if df[c].dtype == object or str(df[c].dtype) in ("string", "category"):
            cats[c] = sorted(df[c].dropna().astype(str).unique().tolist())
    return cats


def prepare(df: pd.DataFrame, feats: list[str], cats: dict[str, list[str]]) -> pd.DataFrame:
    X = df.reindex(columns=feats).copy()
    for c in feats:
        if c in cats:
            s = X[c].astype("string")
            if len(cats[c]) > MAX_LEVELS:  # high cardinality -> ordinal code
                X[c] = pd.Categorical(s, categories=cats[c]).codes.astype(float)
                X.loc[X[c] < 0, c] = np.nan
            else:
                X[c] = pd.Categorical(s, categories=cats[c])
        else:
            X[c] = pd.to_numeric(X[c], errors="coerce").astype(float)
            X[c] = X[c].replace([np.inf, -np.inf], np.nan)
    return X


def lr_frame(X: pd.DataFrame) -> pd.DataFrame:
    Z = X.copy()
    for c in Z.columns:
        if isinstance(Z[c].dtype, pd.CategoricalDtype):
            Z[c] = Z[c].astype(object).where(Z[c].notna(), "missing").astype(str)
    return Z


def cat_cols(X: pd.DataFrame) -> list[str]:
    return [c for c in X.columns if isinstance(X[c].dtype, pd.CategoricalDtype)]


XGB_DEFAULT = {"learning_rate": 0.05, "max_depth": 6, "min_child_weight": 5, "subsample": 0.8,
               "colsample_bytree": 0.7, "reg_lambda": 2.0, "reg_alpha": 0.0, "gamma": 0.0}
XGB_SMALL = {**XGB_DEFAULT, "learning_rate": 0.02, "max_depth": 4, "min_child_weight": 20}


def make_xgb(pos_weight: float, params: dict | None = None, n_estimators: int = 4000,
             early_stop: int | None = 150, monotone: dict | None = None) -> XGBClassifier:
    p = {**XGB_DEFAULT, **(params or {})}
    if monotone:
        p["monotone_constraints"] = dict(monotone)
    return XGBClassifier(
        n_estimators=n_estimators, tree_method="hist", enable_categorical=True, max_cat_to_onehot=8,
        scale_pos_weight=pos_weight, eval_metric="auc", early_stopping_rounds=early_stop,
        n_jobs=8, random_state=SEED, **p)


HGB_DEFAULT = {"learning_rate": 0.06, "max_leaf_nodes": 48, "min_samples_leaf": 80, "l2_regularization": 1.0}


def make_hgb(params: dict | None = None, monotone: dict | None = None) -> HistGradientBoostingClassifier:
    p = {**HGB_DEFAULT, **(params or {})}
    if monotone:
        p["monotonic_cst"] = dict(monotone)
    return HistGradientBoostingClassifier(
        max_iter=1000, class_weight="balanced", early_stopping=True, validation_fraction=0.1,
        n_iter_no_change=40, categorical_features="from_dtype", random_state=SEED, **p)


def make_lr(X: pd.DataFrame):
    cats = cat_cols(X)
    nums = [c for c in X.columns if c not in cats]
    pre = ColumnTransformer([
        ("num", make_pipeline(SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
                              QuantileTransformer(n_quantiles=200, output_distribution="normal",
                                                  subsample=200_000, random_state=SEED)), nums),
        ("cat", OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=0.005,
                              sparse_output=False), cats),
    ])
    return make_pipeline(pre, LogisticRegression(C=0.5, class_weight="balanced", max_iter=1000))


BASE_NAMES = ["xgboost", "hist_gbm", "logistic"]


# --------------------------------------------------------------------------------------------
# PCA 1: block principal components of correlated feature groups
# --------------------------------------------------------------------------------------------
# Groups of strongly correlated columns (dataset report, correlation analysis). Only columns present
# in a model's feature set are used, and a block needs at least two of them.
PCA_BLOCKS: dict[str, dict[str, list[str]]] = {
    "bnpl": {
        "bureau_scores": ["bureau__external_score_1", "bureau__external_score_2", "bureau__external_score_3"],
        "card_usage": ["banking__card_avg_balance_12m", "banking__card_credit_limit",
                       "banking__card_avg_utilization_12m", "banking__card_min_due_avg", "fe__card_balance_to_income"],
        "repayment": ["banking__instalment_late_rate", "banking__instalment_avg_days_late",
                      "banking__instalment_underpaid_rate", "banking__instalment_paid_to_due_ratio"],
        "delinquency": ["bureau__max_days_overdue", "bureau__late_months_24m", "bureau__severe_late_months_24m",
                        "bureau__bad_debt_accounts", "bureau__max_overdue_amount", "bureau__active_overdue_amount"],
        "inquiries": ["bureau__inquiries_1m", "bureau__inquiries_3m", "bureau__inquiries_12m"],
        "affordability": ["banking__instalment_to_income", "fe__payment_to_income", "derived__dbr",
                          "fe__bureau_outstanding_to_income"],
    },
    "car_loan": {
        "credit_depth": ["bureau__tradelines_total", "bureau__tradelines_active", "bureau__secured_tradelines_total",
                         "bureau__outstanding_balance", "bureau__sanctioned_limit", "bureau__monthly_instalments",
                         "bureau__credit_history_months", "bureau__avg_account_age_months"],
        "delinquency": ["bureau__tradelines_overdue", "bureau__delinquent_accounts_6m", "fe__overdue_share"],
        "loan_size": ["banking__loan_amount", "banking__vehicle_asset_cost", "banking__loan_to_value"],
    },
    "home_loan": {
        "credit_size": ["bureau__revolving_balance", "bureau__revolving_credit_limit", "bureau__total_outstanding_balance",
                        "bureau__open_credit_accounts", "bureau__total_credit_accounts"],
        "affordability": ["banking__instalment_to_income", "bureau__debt_to_income_ratio", "derived__dbr",
                          "fe__outstanding_to_income", "fe__loan_to_income"],
        "delinquency": ["bureau__delinquencies_2y", "bureau__accounts_now_delinquent", "bureau__public_records_defaults",
                        "bureau__collections_12m"],
    },
    "sme_lending": {
        "business_size": ["banking__loan_amount_approved", "banking__loan_amount_disbursed", "fbr__employees",
                          "fbr__jobs_created", "fbr__jobs_retained"],
    },
}
BLOCK_LABELS = {"bureau_scores": "Bureau score profile", "card_usage": "Card usage profile",
                "repayment": "Repayment behaviour profile", "delinquency": "Delinquency profile",
                "inquiries": "Credit-seeking profile", "affordability": "Affordability profile",
                "credit_depth": "Credit depth profile", "loan_size": "Loan size profile",
                "credit_size": "Credit size profile", "business_size": "Business size profile"}


def _normaliser():
    return make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True),
                         QuantileTransformer(n_quantiles=200, output_distribution="normal",
                                             subsample=200_000, random_state=SEED))


def _numeric(X: pd.DataFrame, cols) -> list[str]:
    return [c for c in cols if c in X.columns and not isinstance(X[c].dtype, pd.CategoricalDtype)]


class BlockPCA:
    """Per-block PCA on quantile-normalised inputs. Keeps the fewest components that explain
    ``var_target`` of the block's variance, capped at ``max_components``. Output columns are named pca__<block>_<k>."""

    def __init__(self, blocks: dict[str, list[str]], var_target: float = 0.8, max_components: int = 2):
        self.blocks = blocks
        self.var_target = var_target
        self.max_components = max_components

    def fit(self, X: pd.DataFrame) -> BlockPCA:
        self.blocks_, self.models_, self.explained_ = {}, {}, {}
        for name, cols in self.blocks.items():
            cols = _numeric(X, cols)
            if len(cols) < 2:
                continue
            pre = _normaliser()
            Z = pre.fit_transform(X[cols])
            full = PCA(random_state=SEED).fit(Z)
            k = int(np.searchsorted(np.cumsum(full.explained_variance_ratio_), self.var_target) + 1)
            k = max(1, min(k, self.max_components, len(cols) - 1))
            self.blocks_[name] = cols
            self.models_[name] = (pre, PCA(n_components=k, random_state=SEED).fit(Z))
            self.explained_[name] = [round(float(v), 4) for v in full.explained_variance_ratio_[:k]]
        return self

    @property
    def used_columns(self) -> list[str]:
        return sorted({c for cols in self.blocks_.values() for c in cols})

    @property
    def output_columns(self) -> list[str]:
        return [f"pca__{n}_{i + 1}" for n, (_, p) in self.models_.items() for i in range(p.n_components_)]

    def transform(self, X: pd.DataFrame) -> pd.DataFrame:
        out = {}
        for name, cols in self.blocks_.items():
            pre, pca = self.models_[name]
            S = pca.transform(pre.transform(X[cols]))
            for i in range(S.shape[1]):
                out[f"pca__{name}_{i + 1}"] = S[:, i]
        return pd.DataFrame(out, index=X.index)


def model_inputs(X: pd.DataFrame, pca: BlockPCA | None, pca_trees: bool, pca_lr: bool):
    """Tree input (raw + optional PCs) and logistic input (PCs replace their block's raw columns)."""
    if pca is None or not pca.blocks_ or not (pca_trees or pca_lr):
        return X, X
    P = pca.transform(X)
    Xt = pd.concat([X, P], axis=1) if pca_trees else X
    Xl = pd.concat([X.drop(columns=pca.used_columns), P], axis=1) if pca_lr else X
    return Xt, Xl


def base_probs(models: dict, Xt: pd.DataFrame, Xl: pd.DataFrame | None = None) -> np.ndarray:
    Xl = Xt if Xl is None else Xl
    return np.column_stack([
        models["xgboost"].predict_proba(Xt)[:, 1],
        models["hist_gbm"].predict_proba(Xt)[:, 1],
        models["logistic"].predict_proba(lr_frame(Xl))[:, 1],
    ])


def logit(P: np.ndarray) -> np.ndarray:
    P = np.clip(P, 1e-6, 1 - 1e-6)
    return np.log(P / (1 - P))


# --------------------------------------------------------------------------------------------
# PCA 2: out-of-distribution detection for live applicants
# --------------------------------------------------------------------------------------------
class OODDetector:
    """Flags inputs unlike the training population:
    * PCA reconstruction error above the training 99th percentile, meaning the feature combination is unusual;
    * at least a third of the provided numeric features outside the training 0.5-99.5% range;
    * fewer than half of the model's features provided (low input coverage)."""

    def __init__(self, var_target: float = 0.9, quantile: float = 0.99, min_coverage: float = 0.5):
        self.var_target = var_target
        self.quantile = quantile
        self.min_coverage = min_coverage

    def fit(self, X: pd.DataFrame) -> OODDetector:
        self.cols_ = _numeric(X, X.columns)
        self.all_cols_ = list(X.columns)
        self.pre_ = _normaliser()
        Z = self.pre_.fit_transform(X[self.cols_])
        full = PCA(random_state=SEED).fit(Z)
        k = int(np.searchsorted(np.cumsum(full.explained_variance_ratio_), self.var_target) + 1)
        k = max(1, min(k, len(self.cols_) - 1))
        self.pca_ = PCA(n_components=k, random_state=SEED).fit(Z)
        err = self._error(Z)
        self.threshold_ = float(np.quantile(err, self.quantile))
        num = X[self.cols_].astype(float)
        self.lo_ = num.quantile(0.005).to_dict()
        self.hi_ = num.quantile(0.995).to_dict()
        self.explained_ = round(float(self.pca_.explained_variance_ratio_.sum()), 4)
        return self

    def _error(self, Z: np.ndarray) -> np.ndarray:
        R = self.pca_.inverse_transform(self.pca_.transform(Z))
        return ((Z - R) ** 2).mean(axis=1)

    def assess(self, X: pd.DataFrame) -> list[dict]:
        err = self._error(self.pre_.transform(X[self.cols_]))
        out = []
        for i, (_, row) in enumerate(X.iterrows()):
            provided = [c for c in self.all_cols_ if pd.notna(row[c])]
            num_provided = [c for c in self.cols_ if pd.notna(row[c])]
            outside = [c for c in num_provided
                       if (pd.notna(self.lo_[c]) and row[c] < self.lo_[c]) or (pd.notna(self.hi_[c]) and row[c] > self.hi_[c])]
            coverage = len(provided) / max(1, len(self.all_cols_))
            unusual = bool(err[i] > self.threshold_)
            out_of_range = bool(num_provided and len(outside) / len(num_provided) >= 1 / 3)
            out.append({
                "reconstructionError": round(float(err[i]), 4), "errorThreshold": round(self.threshold_, 4),
                "featuresOutsideTrainingRange": outside, "inputCoverage": round(coverage, 3),
                "outOfDistribution": unusual or out_of_range, "lowInputCoverage": coverage < self.min_coverage,
            })
        return out


class GalliosEnsemble:
    """Stacked ensemble returning a calibrated probability of default."""

    def __init__(self, use_case, features, categories, base_models, meta, threshold, info,
                 pca=None, pca_trees=False, pca_lr=False, ood=None, meta_cols=None):
        self.use_case = use_case
        self.features = features
        self.categories = categories
        self.base_models = base_models
        self.meta = meta
        self.threshold = threshold
        self.info = info
        self.pca = pca
        self.pca_trees = pca_trees
        self.pca_lr = pca_lr
        self.ood = ood
        self.meta_cols = meta_cols  # base learners kept by non-negative stacking

    def frame(self, df: pd.DataFrame) -> pd.DataFrame:
        return prepare(engineer(df, self.use_case), self.features, self.categories)

    def inputs(self, df: pd.DataFrame):
        return model_inputs(self.frame(df), self.pca, self.pca_trees, self.pca_lr)

    def predict_proba(self, df: pd.DataFrame) -> np.ndarray:
        Xt, Xl = self.inputs(df)
        Z = logit(base_probs(self.base_models, Xt, Xl))
        if getattr(self, "meta_cols", None) is not None:  # absent in bundles saved before v2.1
            Z = Z[:, self.meta_cols]
        return self.meta.predict_proba(Z)[:, 1]

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        return (self.predict_proba(df) >= self.threshold).astype(int)

    def contributions(self, df: pd.DataFrame) -> pd.DataFrame:
        """TreeSHAP contributions (log-odds) of the XGBoost base learner, one column per tree input."""
        Xt, _ = self.inputs(df)
        booster = self.base_models["xgboost"].get_booster()
        contrib = booster.predict(DMatrix(Xt, enable_categorical=True), pred_contribs=True)
        return pd.DataFrame(contrib[:, :-1], columns=list(Xt.columns), index=df.index)

    def tree_frame(self, df: pd.DataFrame) -> pd.DataFrame:
        return self.inputs(df)[0]

    def assess_inputs(self, df: pd.DataFrame) -> list[dict]:
        return self.ood.assess(self.frame(df)) if self.ood is not None else [{} for _ in range(len(df))]
