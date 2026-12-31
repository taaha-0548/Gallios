"""Train and evaluate LR, RF, XGBoost and the stacking classifier for each Gallios use case (experiment v3).

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/train_models_v2.py data/model_ready apps/ai-core/models_v3 apps/ai-core/app/models [use_case ...]

For every use case and feature set (research = all origination fields, deployable = payload-mappable fields):
  1. light hyper-parameter search on a stratified subsample (3-fold CV AUC);
  2. 5-fold out-of-fold (OOF) predictions of the three base learners on the training split;
  3. stacking: logistic meta-learner on the OOF logits with non-negative weights;
  4. refit on the whole training split; evaluate once on the held-out 20% test split
     (AUC with DeLong 95% CI, DeLong test stack vs each base, Gini, KS, PR-AUC, Brier, log loss, ECE,
      threshold metrics at the Youden threshold chosen on the training OOF predictions);
  5. out-of-time check (home: issue year 2016; SME: approval FY2016) for the research feature set.
The deployable stack is saved as the live bundle <use_case>_model.joblib in the app's models directory.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time

import joblib
import numpy as np
import pandas as pd
import scipy
import sklearn
import xgboost

from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import StratifiedKFold, train_test_split

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))  # apps/ai-core, so "app" imports
sys.path.insert(0, HERE)
from app.ml.feature_mapper import SERVING_FEATURES, SERVING_MONOTONE  # noqa: E402
from app.ml.stack import (BASE_ORDER, GalliosStack, MonotoneForest, OODDetector, base_proba, fit_categories,  # noqa: E402
                          logit, lr_frame, make_lr, make_xgb, prepare)

DATA, OUT, APP_MODELS = sys.argv[1:4]
USE_CASES = sys.argv[4:] or ["bnpl", "car_loan", "home_loan", "sme_lending"]
SEED, K, VERSION = 42, 5, "3.0.0"
META = json.load(open(os.path.join(DATA, "feature_sets.json")))
OOT = {"home_loan": ("issue_year", 2016), "sme_lending": ("approval_fy", 2016)}
os.makedirs(OUT, exist_ok=True)


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


from metrics_v3 import acc_threshold, delong, metrics, youden  # noqa: E402


# ------------------------------------------------------------------------------------------ fitting
def strat_sample(y, size):
    if len(y) <= size:
        return np.arange(len(y))
    idx, _ = train_test_split(np.arange(len(y)), train_size=size, stratify=y, random_state=SEED)
    return np.sort(idx)


def fit_xgb(X, y, params, mono, trees=None):
    if trees is not None:
        return make_xgb(params, n_estimators=trees, early_stop=None, monotone=mono).fit(X, y, verbose=False)
    a, b = train_test_split(np.arange(len(y)), test_size=0.1, stratify=y, random_state=SEED)
    m = make_xgb(params, monotone=mono)
    return m.fit(X.iloc[a], y[a], eval_set=[(X.iloc[b], y[b])], verbose=False)


XGB_GRID = [{"max_depth": 4, "min_child_weight": 20, "learning_rate": 0.05},
            {"max_depth": 6, "min_child_weight": 10, "learning_rate": 0.05},
            {"max_depth": 3, "min_child_weight": 50, "learning_rate": 0.05, "colsample_bytree": 0.9},
            {"max_depth": 8, "min_child_weight": 30, "learning_rate": 0.03, "subsample": 0.7}]
RF_GRID = [{"min_samples_leaf": 25}, {"min_samples_leaf": 100}, {"min_samples_leaf": 50, "max_features": 0.33}]
LR_GRID = [{"C": 0.05}, {"C": 1.0}]


def tune(X, y, mono):
    idx = strat_sample(y, 60_000)
    Xs, ys = X.iloc[idx], y[idx]
    folds = list(StratifiedKFold(3, shuffle=True, random_state=SEED).split(Xs, ys))

    def cv(fit):
        return float(np.mean([roc_auc_score(ys[b], fit(Xs.iloc[a], ys[a], Xs.iloc[b])) for a, b in folds]))

    best = {}
    best["xgboost"] = max(XGB_GRID, key=lambda g: cv(lambda A, ya, B: fit_xgb(A, ya, g, mono).predict_proba(B)[:, 1]))
    best["random_forest"] = max(RF_GRID, key=lambda g: cv(
        lambda A, ya, B: MonotoneForest(mono, n_estimators=150, **g).fit(A, ya).predict_proba(B)[:, 1]))
    best["logistic"] = max(LR_GRID, key=lambda g: cv(
        lambda A, ya, B: base_proba("logistic", make_lr(A, monotone=mono, **g).fit(lr_frame(A), ya), B)))
    return best


def fit_base(name, X, y, tuned, mono, trees=None):
    if name == "logistic":
        return make_lr(X, monotone=mono, **tuned["logistic"]).fit(lr_frame(X), y)
    if name == "random_forest":
        return MonotoneForest(mono, **tuned["random_forest"]).fit(X, y)
    return fit_xgb(X, y, tuned["xgboost"], mono, trees)


def nonneg_meta(Z, y):
    cols = list(range(Z.shape[1]))
    while True:
        meta = LogisticRegression(C=1.0, max_iter=1000).fit(Z[:, cols], y)
        neg = [c for c, w in zip(cols, meta.coef_[0]) if w < 0]
        if not neg or len(cols) == 1:
            return meta, cols
        cols = [c for c in cols if c not in neg]


def fit_stack(X, y, tuned, mono, k, tag):
    folds = list(StratifiedKFold(k, shuffle=True, random_state=SEED).split(X, y))
    oof = np.zeros((len(y), len(BASE_ORDER)))
    trees = []
    for f, (a, b) in enumerate(folds, 1):
        for j, n in enumerate(BASE_ORDER):
            m = fit_base(n, X.iloc[a], y[a], tuned, mono)
            oof[b, j] = base_proba(n, m, X.iloc[b])
            if n == "xgboost":
                trees.append(m.best_iteration + 1)
        log(f"{tag} fold {f}/{k}: " + ", ".join(f"{n}={roc_auc_score(y[b], oof[b, j]):.4f}" for j, n in enumerate(BASE_ORDER)))
    Z = logit(oof)
    meta, cols = nonneg_meta(Z, y)
    # OOF prediction of the meta-learner itself (second-level CV) for the stack's CV metrics and threshold
    p_meta = np.zeros(len(y))
    for a, b in folds:
        p_meta[b] = LogisticRegression(C=1.0, max_iter=1000).fit(Z[a][:, cols], y[a]).predict_proba(Z[b][:, cols])[:, 1]
    n_trees = int(np.mean(trees) * 1.1)
    final = {n: fit_base(n, X, y, tuned, mono, trees=n_trees if n == "xgboost" else None) for n in BASE_ORDER}
    return final, meta, cols, oof, p_meta, folds, n_trees


def predict_all(final, meta, cols, X):
    P = np.column_stack([base_proba(n, final[n], X) for n in BASE_ORDER])
    return P, meta.predict_proba(logit(P)[:, cols])[:, 1]


def importances(final, X_te, feats):
    from xgboost import DMatrix
    s = X_te.iloc[strat_sample(np.zeros(len(X_te)), 3000)] if len(X_te) > 3000 else X_te
    shap = final["xgboost"].get_booster().predict(DMatrix(s, enable_categorical=True), pred_contribs=True)[:, :-1]
    rf = final["random_forest"].feature_importances_
    return {f: {"shap_mean_abs": float(np.abs(shap[:, i]).mean()), "rf_impurity": float(rf[i])} for i, f in enumerate(feats)}


# ------------------------------------------------------------------------------------------ one experiment
def run(uc, fset):
    m = META[uc]
    feats = m[f"{fset}_features"]  # deployable, research, or any named set in feature_sets.json
    if fset == "deployable":
        assert feats == SERVING_FEATURES[uc], f"{uc}: dataset deployable features differ from SERVING_FEATURES"
    mono = SERVING_MONOTONE.get(uc, {}) if fset == "deployable" else {}
    extra = [OOT[uc][0]] if uc in OOT else []
    path = os.path.join(DATA, m["file"])
    df = pd.read_csv(path, usecols=feats + ["target_default", "split"] + extra, low_memory=False,
                     dtype={c: str for c in [c for k, v in m.items() if k.endswith("_categorical") for c in v] if c in feats})
    tr, te = (df["split"] == "train").to_numpy(), (df["split"] == "test").to_numpy()
    y = df["target_default"].astype(int).to_numpy()
    cats = fit_categories(df[tr], feats)
    X = prepare(df, feats, cats)
    for c in X.columns:
        if X[c].dtype == float:
            X[c] = X[c].astype(np.float32).astype(float)
    tag = f"{uc}/{fset}"
    log(f"{tag}: {len(feats)} features, train {tr.sum():,}, test {te.sum():,}, default rate {y.mean():.4f}")
    X_tr, y_tr, X_te, y_te = X[tr].reset_index(drop=True), y[tr], X[te].reset_index(drop=True), y[te]

    tuned = tune(X_tr, y_tr, mono)
    log(f"{tag}: tuned {tuned}")
    final, meta, cols, oof, p_meta, folds, n_trees = fit_stack(X_tr, y_tr, tuned, mono, K, tag)
    names = BASE_ORDER + ["stacking"]
    cv = {}
    for j, n in enumerate(names):
        p = p_meta if n == "stacking" else oof[:, j]
        per = [roc_auc_score(y_tr[b], p[b]) for _, b in folds]
        cv[n] = {"roc_auc_mean": float(np.mean(per)), "roc_auc_std": float(np.std(per))}
    thr = {n: youden(y_tr, p_meta if n == "stacking" else oof[:, j]) for j, n in enumerate(names)}
    P_te, p_te = predict_all(final, meta, cols, X_te)
    test = {n: metrics(y_te, p_te if n == "stacking" else P_te[:, j], thr[n]) for j, n in enumerate(names)}
    soft = P_te.mean(axis=1)
    test["soft_voting"] = metrics(y_te, soft, youden(y_tr, oof.mean(axis=1)))
    for j, n in enumerate(names):  # accuracy at the accuracy-maximising threshold (chosen on training OOF)
        p_oof = p_meta if n == "stacking" else oof[:, j]
        p_t = p_te if n == "stacking" else P_te[:, j]
        ta = acc_threshold(y_tr, p_oof)
        test[n]["accuracy_max_threshold"] = ta
        test[n]["accuracy_at_max"] = float(((p_t >= ta).astype(int) == y_te).mean())
    tests = {n: dict(zip(["auc_diff", "p_value"], delong(y_te, p_te, P_te[:, j]))) for j, n in enumerate(BASE_ORDER)}
    log(f"{tag} TEST AUC " + ", ".join(f"{n}={test[n]['roc_auc']:.4f}" for n in names))

    res = {"use_case": uc, "feature_set": fset, "features": feats, "n_features": len(feats),
           "monotone_constraints": mono, "rows_train": int(tr.sum()), "rows_test": int(te.sum()),
           "default_rate_train": float(y_tr.mean()), "default_rate_test": float(y_te.mean()),
           "majority_baseline_accuracy": float(1 - y_te.mean()), "tuned": tuned, "xgb_trees_final": n_trees,
           "meta_coefficients": {BASE_ORDER[c]: float(w) for c, w in zip(cols, meta.coef_[0])},
           "meta_intercept": float(meta.intercept_[0]), "meta_kept": [BASE_ORDER[c] for c in cols],
           "cv": cv, "test": test, "delong_stack_vs_base": tests, "importance": importances(final, X_te, feats)}

    if uc in OOT and fset == "research":
        key, year = OOT[uc]
        t = df[key].to_numpy()
        a, b = t < year, t == year
        Xa, Xb = X[a].reset_index(drop=True), X[b].reset_index(drop=True)
        f2, m2, c2, oof2, pm2, _, _ = fit_stack(Xa, y[a], tuned, mono, 3, f"{tag}/out-of-time")
        Pb, pb = predict_all(f2, m2, c2, Xb)
        res["out_of_time"] = {"train": f"{key} < {year}", "test": f"{key} = {year}", "rows_train": int(a.sum()),
                              "rows_test": int(b.sum()), "default_rate_test": float(y[b].mean()),
                              "roc_auc": {**{n: float(roc_auc_score(y[b], Pb[:, j])) for j, n in enumerate(BASE_ORDER)},
                                          "stacking": float(roc_auc_score(y[b], pb))}}
        log(f"{tag} OUT-OF-TIME AUC {res['out_of_time']['roc_auc']}")

    np.savez_compressed(os.path.join(OUT, f"pred_{uc}_{fset}.npz"), y=y_te, P=P_te, stack=p_te,
                        names=np.array(BASE_ORDER), oof=oof, y_tr=y_tr, stack_oof=p_meta)
    stack = GalliosStack(uc, feats, cats, final, meta, [BASE_ORDER[c] for c in cols], thr["stacking"],
                         {k: v for k, v in res.items() if k not in ("importance",)}, ood=OODDetector().fit(X_tr))
    if fset == "deployable":
        flags = stack.ood.assess(X_te.iloc[strat_sample(y_te, 5000)])
        res["ood_test_flag_rate"] = float(np.mean([f["outOfDistribution"] for f in flags]))
        save_bundle(uc, stack, path, res)
    else:
        joblib.dump(stack, os.path.join(OUT, f"{uc}_research_stack.joblib"), compress=3)
    json.dump(res, open(os.path.join(OUT, f"metrics_{uc}_{fset}.json"), "w"), indent=1, default=float)
    return res


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def save_bundle(uc, stack, data_path, res):
    e = res["test"]["stacking"]
    repo = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
    bundle = {
        "model": stack, "features": stack.features, "model_type": "stacked_ensemble", "use_case": uc,
        "version": VERSION, "threshold": float(stack.threshold),
        "algorithm": "stacking(logistic,random_forest,xgboost)",
        "training_data": {"file": os.path.relpath(os.path.abspath(data_path), repo).replace(os.sep, "/"),
                          "sha256": sha256(data_path)},
        "metrics": {"cv_roc_auc": round(res["cv"]["stacking"]["roc_auc_mean"], 4), "test_roc_auc": round(e["roc_auc"], 4),
                    "test_gini": round(e["gini"], 4), "test_ks_stat": round(e["ks"], 4), "test_pr_auc": round(e["pr_auc"], 4),
                    "test_brier_score": round(e["brier"], 4), "test_accuracy": round(e["accuracy"], 4),
                    "test_balanced_accuracy": round(e["balanced_accuracy"], 4), "test_recall": round(e["recall"], 4),
                    "test_specificity": round(e["specificity"], 4), "test_f1": round(e["f1"], 4),
                    "threshold": round(float(stack.threshold), 4)},
        "library_versions": LIBS,
    }
    joblib.dump(bundle, os.path.join(APP_MODELS, f"{uc}_model.joblib"), compress=3)
    info = {"use_case": uc, "version": VERSION, "algorithm": bundle["algorithm"], "training_data": bundle["training_data"],
            "features": stack.features, "library_versions": LIBS, **{k: res[k] for k in ("cv", "test", "meta_coefficients", "tuned",
                                                                                          "rows_train", "rows_test", "monotone_constraints")}}
    json.dump(info, open(os.path.join(APP_MODELS, f"{uc}_model_metrics.json"), "w"), indent=1, default=float)
    log(f"{uc}: live bundle saved ({bundle['training_data']['file']})")


LIBS = {"python": sys.version.split()[0], "scikit-learn": sklearn.__version__, "xgboost": xgboost.__version__,
        "pandas": pd.__version__, "numpy": np.__version__, "scipy": scipy.__version__}

if __name__ == "__main__":
    # FEATURE_SETS=deployable (or research) limits the run to one feature set; default both.
    fsets = [f for f in os.environ.get("FEATURE_SETS", "deployable,research").split(",") if f]
    for uc in USE_CASES:
        for fset in fsets:
            run(uc, fset)
    log("all done")
