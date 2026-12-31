"""Additional learners on the same splits as the main experiment (train_models_v2.py), for comparison.

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/extra_models.py data/model_ready apps/ai-core/models_v3 <use_case> <feature_set>

Learners:
  woe_lr      Weight-of-Evidence logistic regression, the classic bank scorecard: every feature is binned (deciles
              for numeric values, categories with rare levels pooled, missing as its own bin), each bin is replaced
              by its WoE = ln(share of non-defaulters / share of defaulters), features with IV < 0.02 are dropped and an
              L2 logistic regression is fitted on the WoE values. Coefficients x WoE give scorecard points.
  lightgbm    leaf-wise gradient boosting with native categorical splits
  catboost    ordered gradient boosting with ordered target statistics for categories
  hist_gbm    scikit-learn histogram gradient boosting
  extra_trees extremely randomised trees (median imputation + missing indicators)
  mlp         two-layer neural network on the logistic-regression preprocessing (quantile-normal + one-hot)
Each is fitted on the training split (10% of it held out for early stopping where the learner supports it) and
evaluated once on the test split with the same metrics, plus a DeLong test against the stacking classifier of the
main experiment (same test rows, read from pred_<uc>_<fs>.npz).
"""
from __future__ import annotations

import json
import os
import sys
import time

import numpy as np
import pandas as pd
from sklearn.ensemble import ExtraTreesClassifier, HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.neural_network import MLPClassifier

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))
sys.path.insert(0, HERE)
from app.ml.stack import cat_cols, codes_frame, fit_categories, lr_frame, make_lr, prepare  # noqa: E402
from metrics_v3 import acc_threshold, delong, metrics, youden  # noqa: E402

DATA, OUT, UC, FS = sys.argv[1:5]
SEED = 42
META = json.load(open(os.path.join(DATA, "feature_sets.json")))


def log(m):
    print(time.strftime("%H:%M:%S"), m, flush=True)


# ------------------------------------------------------------------------------------------ WoE scorecard
class WoEScorecard:
    def __init__(self, n_bins=10, min_iv=0.02, C=0.1, rare=0.005):
        self.n_bins, self.min_iv, self.C, self.rare = n_bins, min_iv, C, rare

    def _bin(self, c, s):
        if c in self.edges_:
            e = self.edges_[c]
            b = np.searchsorted(e, s.to_numpy(dtype=float), side="right").astype(float)
            b[s.isna().to_numpy()] = -1
            return pd.Series(b, index=s.index)
        lv = self.levels_[c]
        v = s.astype(object).where(s.notna(), "__missing__").astype(str)
        return v.where(v.isin(lv) | (v == "__missing__"), "__other__")

    def fit(self, X, y):
        self.edges_, self.levels_, self.woe_, self.iv_ = {}, {}, {}, {}
        y = np.asarray(y)
        for c in X.columns:
            s = X[c]
            if isinstance(s.dtype, pd.CategoricalDtype) or not pd.api.types.is_numeric_dtype(s):
                share = s.astype(object).value_counts(normalize=True)
                self.levels_[c] = set(share[share >= self.rare].index.astype(str))
            else:
                q = np.unique(np.nanquantile(s.to_numpy(dtype=float), np.linspace(0, 1, self.n_bins + 1)[1:-1]))
                self.edges_[c] = q
            b = self._bin(c, s)
            g = pd.DataFrame({"b": b.to_numpy(), "y": y}).groupby("b")["y"].agg(["sum", "count"])
            bad, good = g["sum"] + 0.5, g["count"] - g["sum"] + 0.5
            w = np.log((good / good.sum()) / (bad / bad.sum()))
            self.woe_[c] = w.to_dict()
            self.iv_[c] = float(((good / good.sum() - bad / bad.sum()) * w).sum())
        self.kept_ = [c for c in X.columns if self.iv_[c] >= self.min_iv]
        self.lr_ = LogisticRegression(C=self.C, max_iter=2000).fit(self.transform(X), y)
        return self

    def transform(self, X):
        cols = {}
        for c in self.kept_:
            b = self._bin(c, X[c])
            cols[c] = b.map(self.woe_[c]).fillna(0.0).to_numpy()  # unseen bin -> WoE 0 (neutral)
        return pd.DataFrame(cols, index=X.index)

    def predict_proba(self, X):
        return self.lr_.predict_proba(self.transform(X))


# ------------------------------------------------------------------------------------------ run
def main():
    m = META[UC]
    feats = m[f"{FS}_features"]
    cats_decl = [c for c in [c for k, v in m.items() if k.endswith("_categorical") for c in v] if c in feats]
    df = pd.read_csv(os.path.join(DATA, m["file"]), usecols=feats + ["target_default", "split"], low_memory=False,
                     dtype={c: str for c in cats_decl})
    tr, te = (df.split == "train").to_numpy(), (df.split == "test").to_numpy()
    y = df.target_default.astype(int).to_numpy()
    cats = fit_categories(df[tr], feats)
    X = prepare(df, feats, cats)
    del df
    X_tr, y_tr = X[tr].reset_index(drop=True), y[tr]
    X_te, y_te = X[te].reset_index(drop=True), y[te]
    a, v = train_test_split(np.arange(len(y_tr)), test_size=0.1, stratify=y_tr, random_state=SEED)
    ref = np.load(os.path.join(OUT, f"pred_{UC}_{FS}.npz"))
    assert np.array_equal(ref["y"], y_te), "test rows differ from the main experiment"
    p_stack = ref["stack"]
    cc = cat_cols(X)
    res = {"use_case": UC, "feature_set": FS, "models": {}}

    def record(name, model_v, model_t, extra=None):
        # threshold: Youden on the 10% validation part (the main experiment used OOF predictions)
        t = youden(y_tr[v], model_v)
        e = metrics(y_te, model_t, t)
        ta = acc_threshold(y_tr[v], model_v)
        e["accuracy_at_max"] = float(((model_t >= ta).astype(int) == y_te).mean())
        d, p = delong(y_te, model_t, p_stack)
        e["delong_vs_stacking"] = {"auc_diff": d, "p_value": p}
        if extra:
            e.update(extra)
        res["models"][name] = e
        log(f"{UC}/{FS} {name}: AUC={e['roc_auc']:.4f} (vs stack {d:+.4f}, p={p:.3g}) KS={e['ks']:.3f} Brier={e['brier']:.4f}")

    # WoE scorecard (fitted on the fit part so the validation part stays clean for the threshold)
    best = None
    for C in (0.01, 0.1, 1.0):
        w = WoEScorecard(C=C).fit(X_tr.iloc[a], y_tr[a])
        auc = delong(y_tr[v], w.predict_proba(X_tr.iloc[v])[:, 1])[0]
        if best is None or auc > best[0]:
            best = (auc, C)
    w = WoEScorecard(C=best[1]).fit(X_tr.iloc[a], y_tr[a])
    top_iv = dict(sorted(w.iv_.items(), key=lambda kv: -kv[1])[:15])
    record("woe_lr", w.predict_proba(X_tr.iloc[v])[:, 1], w.predict_proba(X_te)[:, 1],
           {"C": best[1], "n_features_kept": len(w.kept_), "top_iv": top_iv})

    # LightGBM
    import lightgbm as lgb
    lg = lgb.LGBMClassifier(n_estimators=5000, learning_rate=0.03, num_leaves=31, min_child_samples=100,
                            subsample=0.8, subsample_freq=1, colsample_bytree=0.7, reg_lambda=2.0,
                            random_state=SEED, n_jobs=8, verbose=-1)
    lg.fit(X_tr.iloc[a], y_tr[a], eval_set=[(X_tr.iloc[v], y_tr[v])], eval_metric="auc",
           callbacks=[lgb.early_stopping(200, verbose=False)])
    record("lightgbm", lg.predict_proba(X_tr.iloc[v])[:, 1], lg.predict_proba(X_te)[:, 1], {"trees": int(lg.best_iteration_)})

    # CatBoost
    from catboost import CatBoostClassifier, Pool

    def cb_frame(F):
        G = F.copy()
        for c in cc:
            G[c] = G[c].astype(object).where(G[c].notna(), "missing").astype(str)
        return G

    Ca, Cv, Ct = cb_frame(X_tr.iloc[a]), cb_frame(X_tr.iloc[v]), cb_frame(X_te)
    cb = CatBoostClassifier(iterations=4000, learning_rate=0.05, depth=6, l2_leaf_reg=3, eval_metric="AUC",
                            od_type="Iter", od_wait=200, random_seed=SEED, thread_count=8, verbose=False,
                            allow_writing_files=False)
    cb.fit(Pool(Ca, y_tr[a], cat_features=cc), eval_set=Pool(Cv, y_tr[v], cat_features=cc), use_best_model=True)
    record("catboost", cb.predict_proba(Pool(Cv, cat_features=cc))[:, 1], cb.predict_proba(Pool(Ct, cat_features=cc))[:, 1],
           {"trees": int(cb.get_best_iteration())})
    del Ca, Cv, Ct

    # HistGradientBoosting (native categories via integer codes)
    Za, Zv, Zt = codes_frame(X_tr.iloc[a]), codes_frame(X_tr.iloc[v]), codes_frame(X_te)
    mask = [c in cc for c in Za.columns]
    hg = HistGradientBoostingClassifier(learning_rate=0.05, max_leaf_nodes=31, min_samples_leaf=100, l2_regularization=1.0,
                                        max_iter=2000, early_stopping=True, validation_fraction=0.1, n_iter_no_change=50,
                                        categorical_features=mask if any(mask) else None, random_state=SEED)
    hg.fit(Za, y_tr[a])
    record("hist_gbm", hg.predict_proba(Zv)[:, 1], hg.predict_proba(Zt)[:, 1], {"iterations": int(hg.n_iter_)})

    # ExtraTrees
    imp = SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True).fit(Za)
    et = ExtraTreesClassifier(n_estimators=300, min_samples_leaf=50, max_features="sqrt", max_samples=0.5, bootstrap=True,
                              n_jobs=8, random_state=SEED).fit(imp.transform(Za), y_tr[a])
    record("extra_trees", et.predict_proba(imp.transform(Zv))[:, 1], et.predict_proba(imp.transform(Zt))[:, 1])
    del Za, Zv, Zt

    # MLP on the logistic-regression preprocessing
    pre = make_lr(X_tr)[0].fit(lr_frame(X_tr.iloc[a]))
    Aa, Av, At = pre.transform(lr_frame(X_tr.iloc[a])), pre.transform(lr_frame(X_tr.iloc[v])), pre.transform(lr_frame(X_te))
    mlp = MLPClassifier(hidden_layer_sizes=(64, 32), alpha=1e-3, batch_size=512, learning_rate_init=1e-3, max_iter=60,
                        early_stopping=True, validation_fraction=0.1, n_iter_no_change=6, random_state=SEED).fit(Aa, y_tr[a])
    record("mlp", mlp.predict_proba(Av)[:, 1], mlp.predict_proba(At)[:, 1], {"epochs": int(mlp.n_iter_)})

    json.dump(res, open(os.path.join(OUT, f"extra_{UC}_{FS}.json"), "w"), indent=1, default=float)


if __name__ == "__main__":
    main()
