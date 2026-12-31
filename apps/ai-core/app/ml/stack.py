"""Stacked credit-default model (v3) shared by training (scripts/model_v2) and serving (app.ml.inference).

Base learners: logistic regression (LR), random forest (RF) and gradient-boosted trees (XGBoost). A logistic
meta-learner combines their out-of-fold logits into one probability of default (PD):

    z_m(x) = logit(p_m(x)),   p(x) = sigma(b0 + sum_m w_m z_m(x)),   w_m >= 0

Non-negative weights plus monotone base learners (RF and XGBoost with monotone constraints, LR with sign-constrained
coefficients) make the stack monotone in every constrained feature
(e.g. a higher loan-to-value can never lower the PD). The class keeps the interface app.ml.inference uses:
predict_proba, contributions (TreeSHAP of the XGBoost learner), tree_frame, assess_inputs and .ood.
It lives inside the app package so pickled models load in the service without the training scripts.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.base import BaseEstimator, ClassifierMixin
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, QuantileTransformer
from xgboost import DMatrix, XGBClassifier

from app.ml.ensemble import OODDetector  # noqa: F401  (re-exported: same input monitor as the v2 ensemble)

SEED = 42
BASE_ORDER = ["logistic", "random_forest", "xgboost"]


# ------------------------------------------------------------------------------------------ data preparation
def is_text(s: pd.Series) -> bool:
    """Categorical/text column, whatever its pandas dtype (object, str/string in pandas >= 3, category)."""
    return not (pd.api.types.is_numeric_dtype(s) or pd.api.types.is_bool_dtype(s))


def fit_categories(df: pd.DataFrame, feats: list[str]) -> dict[str, list[str]]:
    return {c: sorted(df[c].dropna().astype(str).unique().tolist()) for c in feats if is_text(df[c])}


def prepare(df: pd.DataFrame, feats: list[str], cats: dict[str, list[str]]) -> pd.DataFrame:
    """Model frame: categorical columns as pandas Categorical with the training levels, numeric as float."""
    X = df.reindex(columns=feats).copy()
    for c in feats:
        if c in cats:
            X[c] = pd.Categorical(X[c].astype("string"), categories=cats[c])
        else:
            X[c] = pd.to_numeric(X[c], errors="coerce").astype(float).replace([np.inf, -np.inf], np.nan)
    return X


def cat_cols(X: pd.DataFrame) -> list[str]:
    return [c for c in X.columns if isinstance(X[c].dtype, pd.CategoricalDtype)]


def codes_frame(X: pd.DataFrame) -> pd.DataFrame:
    """Categoricals as integer codes (missing -> NaN), for the random forest."""
    Z = X.copy()
    for c in cat_cols(Z):
        z = Z[c].cat.codes.astype(float)
        Z[c] = z.where(z >= 0)
    return Z


def lr_frame(X: pd.DataFrame) -> pd.DataFrame:
    Z = X.copy()
    for c in cat_cols(Z):
        Z[c] = Z[c].astype(object).where(Z[c].notna(), "missing").astype(str)
    return Z


# ------------------------------------------------------------------------------------------ base learners
class SignedLogistic(BaseEstimator, ClassifierMixin):
    """L2 logistic regression whose coefficients on monotone-constrained columns keep the required sign.

    ``signs`` maps a column index of the design matrix to +1 (risk may only rise with the value) or -1. A column
    whose fitted coefficient has the wrong sign is dropped and the model refitted, until every kept constrained
    coefficient has the right sign (the same drop-and-refit rule the stack uses for negative learner weights).
    The quantile-normal transform before it is monotone increasing, so a correct coefficient sign makes the LR
    learner monotone in the raw feature, and with non-negative stacking weights the whole stack stays monotone.
    """

    def __init__(self, C: float = 1.0, signs: dict | None = None, max_iter: int = 2000):
        self.C = C
        self.signs = signs
        self.max_iter = max_iter

    def fit(self, X, y):
        X = np.asarray(X, dtype=float)
        keep = np.ones(X.shape[1], bool)
        signs = dict(self.signs or {})
        while True:
            lr = LogisticRegression(C=self.C, max_iter=self.max_iter).fit(X[:, keep], y)
            coef = np.zeros(X.shape[1])
            coef[keep] = lr.coef_[0]
            wrong = [j for j, s in signs.items() if keep[j] and coef[j] * s < 0]
            if not wrong:
                break
            keep[wrong] = False
        self.lr_, self.keep_, self.classes_ = lr, keep, lr.classes_
        self.dropped_ = [j for j in signs if not keep[j]]
        self.coef_full_ = coef
        return self

    def predict_proba(self, X):
        return self.lr_.predict_proba(np.asarray(X, dtype=float)[:, self.keep_])

    def predict(self, X):
        return self.lr_.predict(np.asarray(X, dtype=float)[:, self.keep_])


def make_lr(X: pd.DataFrame, C: float = 1.0, monotone: dict | None = None):
    """Median imputation with missing indicators, quantile-normal transform, one-hot categories, L2 logistic.
    With ``monotone`` ({feature: +1/-1}) the logistic coefficients of those features are sign-constrained."""
    cats = cat_cols(X)
    nums = [c for c in X.columns if c not in cats]
    pre = ColumnTransformer([
        ("num", make_pipeline(SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True),
                              QuantileTransformer(n_quantiles=200, output_distribution="normal",
                                                  subsample=200_000, random_state=SEED)), nums),
        ("cat", OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=0.005, sparse_output=False), cats),
    ])
    if monotone:
        # the numeric block comes first in the design matrix, one column per numeric feature in order
        signs = {i: int(np.sign(monotone[c])) for i, c in enumerate(nums) if monotone.get(c)}
        return make_pipeline(pre, SignedLogistic(C=C, signs=signs))
    return make_pipeline(pre, LogisticRegression(C=C, max_iter=2000))


class MonotoneForest(BaseEstimator, ClassifierMixin):
    """Random forest on median-imputed inputs plus missing indicators, with optional monotone constraints
    (scikit-learn applies monotonic_cst only to complete data, hence the imputation)."""

    def __init__(self, monotone: dict | None = None, n_estimators: int = 300, min_samples_leaf: int = 50,
                 max_features: float | str = "sqrt", max_samples: float = 0.5, max_depth: int | None = None):
        self.monotone = monotone
        self.n_estimators = n_estimators
        self.min_samples_leaf = min_samples_leaf
        self.max_features = max_features
        self.max_samples = max_samples
        self.max_depth = max_depth

    def fit(self, X: pd.DataFrame, y):
        Z = codes_frame(X)
        self.columns_ = list(Z.columns)
        self.imputer_ = SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True).fit(Z)
        A = self.imputer_.transform(Z)
        cst = [int((self.monotone or {}).get(c, 0)) for c in self.columns_] + [0] * (A.shape[1] - len(self.columns_))
        self.forest_ = RandomForestClassifier(
            n_estimators=self.n_estimators, min_samples_leaf=self.min_samples_leaf, max_features=self.max_features,
            max_samples=self.max_samples, max_depth=self.max_depth, n_jobs=8, random_state=SEED,
            monotonic_cst=cst if any(cst) else None).fit(A, y)
        self.classes_ = self.forest_.classes_
        return self

    def predict_proba(self, X: pd.DataFrame):
        return self.forest_.predict_proba(self.imputer_.transform(codes_frame(X)[self.columns_]))

    @property
    def feature_importances_(self):
        return self.forest_.feature_importances_[: len(self.columns_)]


def make_xgb(params: dict | None = None, n_estimators: int = 3000, early_stop: int | None = 100,
             monotone: dict | None = None) -> XGBClassifier:
    p = {"learning_rate": 0.05, "max_depth": 5, "min_child_weight": 10, "subsample": 0.8,
         "colsample_bytree": 0.7, "reg_lambda": 2.0, **(params or {})}
    if monotone:
        p["monotone_constraints"] = dict(monotone)
    return XGBClassifier(n_estimators=n_estimators, tree_method="hist", enable_categorical=True, max_cat_to_onehot=8,
                         eval_metric="auc", early_stopping_rounds=early_stop, n_jobs=8, random_state=SEED, **p)


def logit(P: np.ndarray) -> np.ndarray:
    P = np.clip(P, 1e-6, 1 - 1e-6)
    return np.log(P / (1 - P))


def base_proba(name: str, model, X: pd.DataFrame) -> np.ndarray:
    if name == "logistic":
        return model.predict_proba(lr_frame(X))[:, 1]
    return model.predict_proba(X)[:, 1]


# ------------------------------------------------------------------------------------------ the stack
class GalliosStack:
    """Stacked LR + RF + XGBoost returning a calibrated probability of default."""

    def __init__(self, use_case, features, categories, base_models, meta, meta_cols, threshold, info, ood=None):
        self.use_case = use_case
        self.features = features
        self.categories = categories
        self.base_models = base_models  # {name: fitted model}
        self.meta = meta
        self.meta_cols = meta_cols      # base learners kept by non-negative stacking, in BASE_ORDER
        self.threshold = threshold
        self.info = info
        self.ood = ood

    def frame(self, df: pd.DataFrame) -> pd.DataFrame:
        return prepare(df, self.features, self.categories)

    def base_probs(self, X: pd.DataFrame) -> np.ndarray:
        return np.column_stack([base_proba(n, self.base_models[n], X) for n in self.meta_cols])

    def predict_proba(self, df: pd.DataFrame) -> np.ndarray:
        return self.meta.predict_proba(logit(self.base_probs(self.frame(df))))[:, 1]

    def predict(self, df: pd.DataFrame) -> np.ndarray:
        return (self.predict_proba(df) >= self.threshold).astype(int)

    def contributions(self, df: pd.DataFrame) -> pd.DataFrame:
        """TreeSHAP contributions (log-odds) of the XGBoost base learner, one column per feature."""
        X = self.frame(df)
        booster = self.base_models["xgboost"].get_booster()
        contrib = booster.predict(DMatrix(X, enable_categorical=True), pred_contribs=True)
        return pd.DataFrame(contrib[:, :-1], columns=list(X.columns), index=df.index)

    def tree_frame(self, df: pd.DataFrame) -> pd.DataFrame:
        return self.frame(df)

    def assess_inputs(self, df: pd.DataFrame) -> list[dict]:
        return self.ood.assess(self.frame(df)) if self.ood is not None else [{} for _ in range(len(df))]
