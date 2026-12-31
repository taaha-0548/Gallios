"""
Does the wide credit history lift the BNPL research AUC? (v4 experiment)
=======================================================================
Tuned LightGBM on the BNPL research set (142 features) versus the same model with the wide history aggregates from
hc_wide.py and a few application-level interactions of the external scores. Same split, same hyper-parameters, same
early-stopping holdout (10% of the training split); the test split is used only for the final AUC. Each variant is
averaged over three seeds. DeLong compares the two on the test split.

Usage:  python -I hc_wide_eval.py <data/model_ready> <by_source dir> <wide.csv> <out_dir>
"""
import json
import os
import sys
import time

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.dirname(__file__))
from app.ml.stack import fit_categories, prepare  # noqa: E402
from metrics_v3 import delong  # noqa: E402

SEEDS = (42, 7, 2024)


def fit_lgbm(X_tr, y_tr, X_te, seed):
    import lightgbm as lgb
    v = np.random.default_rng(42).random(len(y_tr)) < 0.1          # the same holdout for every variant and seed
    m = lgb.LGBMClassifier(n_estimators=10000, learning_rate=0.01, num_leaves=34, min_child_samples=100,
                           colsample_bytree=0.3, subsample=0.85, subsample_freq=1, reg_lambda=5.0, reg_alpha=0.05,
                           random_state=seed, verbose=-1, n_jobs=2)
    m.fit(X_tr[~v], y_tr[~v], eval_set=[(X_tr[v], y_tr[v])], eval_metric="auc",
          callbacks=[lgb.early_stopping(300, verbose=False)])
    return m.predict_proba(X_te)[:, 1], int(m.best_iteration_)


def run(X, y, tr, te):
    preds, trees = [], []
    for s in SEEDS:
        p, t = fit_lgbm(X[tr], y[tr], X[te], s)
        preds.append(p); trees.append(t)
        print(f"   seed {s}: AUC {roc_auc_score(y[te], p):.4f} ({t} trees)", flush=True)
    return np.mean(preds, axis=0), trees


def main():
    data, by_source, wide_path, out = sys.argv[1:5]
    meta = json.load(open(os.path.join(data, "feature_sets.json")))["bnpl"]
    feats = meta["research_features"]
    cats = [c for k, v in meta.items() if k.endswith("_categorical") for c in v]
    df = pd.read_csv(os.path.join(data, meta["file"]), usecols=feats + ["record_uid", "target_default", "split"],
                     dtype={c: str for c in cats if c in feats}, low_memory=False)
    tr, te = (df["split"] == "train").to_numpy(), (df["split"] == "test").to_numpy()
    y = df["target_default"].astype(int).to_numpy()
    X = prepare(df, feats, fit_categories(df[tr], feats))
    for c in X.columns:
        if X[c].dtype == object:
            X[c] = X[c].astype("category")
    t0 = time.time()
    print("baseline (research set)", flush=True)
    p_base, t_base = run(X, y, tr, te)

    ids = pd.read_csv(os.path.join(by_source, "bnpl__home_credit.csv"), usecols=["record_uid", "source_record_id"], dtype=str)
    sk = df[["record_uid"]].merge(ids, on="record_uid", how="left")["source_record_id"].astype("int64")
    wide = pd.read_csv(wide_path, index_col="SK_ID_CURR", dtype=np.float32)
    Xw = pd.concat([X.reset_index(drop=True), wide.reindex(sk.to_numpy()).reset_index(drop=True)], axis=1)
    e = Xw[["hc__EXT_SOURCE_1", "hc__EXT_SOURCE_2", "hc__EXT_SOURCE_3"]].astype(float)
    Xw["ext_prod"] = e.prod(axis=1, skipna=False)
    Xw["ext_min"], Xw["ext_max"], Xw["ext_std"] = e.min(axis=1), e.max(axis=1), e.std(axis=1)
    print(f"with wide history ({wide.shape[1]} + 4 features)", flush=True)
    p_wide, t_wide = run(Xw, y, tr, te)

    diff, pval = delong(y[te], p_wide, p_base)
    res = {"use_case": "bnpl", "seeds": list(SEEDS), "test_rows": int(te.sum()),
           "baseline": {"n_features": X.shape[1], "auc_test": float(roc_auc_score(y[te], p_base)), "trees": t_base},
           "wide": {"n_features": Xw.shape[1], "auc_test": float(roc_auc_score(y[te], p_wide)), "trees": t_wide,
                    "clients_with_history": float(wide.reindex(sk.to_numpy()).notna().any(axis=1).mean())},
           "delong_diff": float(diff), "delong_p": float(pval), "seconds": round(time.time() - t0, 1)}
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "improve_bnpl_wide.json"), "w") as f:
        json.dump(res, f, indent=2)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
