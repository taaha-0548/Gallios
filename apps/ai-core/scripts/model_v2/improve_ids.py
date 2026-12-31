"""
Can more origination-time information lift the research AUC?  (v4 experiment)
=============================================================================
Every learner already lands within ~0.01 AUC of the others on each feature set, so the limit is the information in
the features, not the algorithm. This script adds the remaining *legitimate* origination-time fields that the
model-ready sets leave out, all high-cardinality identifiers:

  car_loan     dealer (supplier_id), borrower area (Current_pincode_ID), loan officer (Employee_code_ID)
  sme_lending  lending bank (BankName), project county, congressional district, franchise name
  bnpl/home    no new field (the history aggregates are already in; LendingClub job title / ZIP were not kept)

Identifiers are encoded with out-of-fold target encoding: each training row gets the smoothed default rate of its
category computed on the other four folds only; test rows use the whole training split. The test split is never
used for encoding or tuning. Plus frequency encoding. A tuned LightGBM (lower learning rate, early stopping on a 10%
holdout of the training split) is fitted with and without the new fields; DeLong compares the two on the test split.

Fields excluded on purpose stay excluded (they leak the outcome or are another lender's risk model): SBA loan term,
LendingClub grade / sub-grade / interest rate, payment history. See data/model_ready/README.md.

Usage:  python -I improve_ids.py <data/model_ready> <data/consolidated/cleaned/by_source> <out_dir> <use_case>
"""
import json
import os
import sys
import time

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedKFold

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.dirname(__file__))
from app.ml.stack import fit_categories, prepare  # noqa: E402
from metrics_v3 import delong  # noqa: E402

SEED = 42
EXTRA = {
    "car_loan": ("car_loan__lt_vehicle_loan.csv", ["lt__supplier_id", "lt__Current_pincode_ID", "lt__Employee_code_ID"]),
    "sme_lending": ("sme_lending__sba_foia_7a.csv", ["sbafoia__BankName", "sbafoia__ProjectCounty",
                                                     "sbafoia__CongressionalDistrict", "sbafoia__FranchiseName"]),
}


def oof_target_encode(cat_tr: pd.Series, y_tr: np.ndarray, cat_te: pd.Series, m: float = 50.0):
    """Smoothed default rate per category: out-of-fold on the training split, full-train for the test split."""
    prior = y_tr.mean()
    enc_tr = np.full(len(cat_tr), prior)
    for a, b in StratifiedKFold(5, shuffle=True, random_state=SEED).split(cat_tr, y_tr):
        s = pd.DataFrame({"c": cat_tr.iloc[a].values, "y": y_tr[a]}).groupby("c")["y"].agg(["sum", "count"])
        rate = (s["sum"] + m * prior) / (s["count"] + m)
        enc_tr[b] = cat_tr.iloc[b].map(rate).fillna(prior).to_numpy()
    s = pd.DataFrame({"c": cat_tr.values, "y": y_tr}).groupby("c")["y"].agg(["sum", "count"])
    enc_te = cat_te.map((s["sum"] + m * prior) / (s["count"] + m)).fillna(prior).to_numpy()
    freq = cat_tr.value_counts()
    return enc_tr, enc_te, cat_tr.map(freq).fillna(0).to_numpy(), cat_te.map(freq).fillna(0).to_numpy()


def fit_lgbm(X_tr, y_tr, X_te):
    import lightgbm as lgb
    rng = np.random.default_rng(SEED)
    v = rng.random(len(y_tr)) < 0.1
    m = lgb.LGBMClassifier(n_estimators=8000, learning_rate=0.015, num_leaves=48, min_child_samples=150,
                           colsample_bytree=0.6, subsample=0.8, subsample_freq=1, reg_lambda=5.0,
                           random_state=SEED, verbose=-1, n_jobs=2)
    m.fit(X_tr[~v], y_tr[~v], eval_set=[(X_tr[v], y_tr[v])], eval_metric="auc",
          callbacks=[lgb.early_stopping(300, verbose=False)])
    return m.predict_proba(X_te)[:, 1], int(m.best_iteration_)


def main():
    data, by_source, out, uc = sys.argv[1:5]
    meta = json.load(open(os.path.join(data, "feature_sets.json")))[uc]
    feats = meta["research_features"]
    cats_decl = [c for k, v in meta.items() if k.endswith("_categorical") for c in v]
    df = pd.read_csv(os.path.join(data, meta["file"]), usecols=feats + ["record_uid", "target_default", "split"],
                     dtype={c: str for c in cats_decl if c in feats}, low_memory=False)
    tr, te = (df["split"] == "train").to_numpy(), (df["split"] == "test").to_numpy()
    y = df["target_default"].astype(int).to_numpy()
    X = prepare(df, feats, fit_categories(df[tr], feats))
    for c in X.columns:                                   # LightGBM takes pandas categories natively
        if X[c].dtype == object:
            X[c] = X[c].astype("category")
    t0 = time.time()
    p_base, it_base = fit_lgbm(X[tr], y[tr], X[te])
    res = {"use_case": uc, "n_features": len(feats), "test_rows": int(te.sum()),
           "baseline": {"auc_test": _auc(y[te], p_base), "trees": it_base}}
    if uc in EXTRA:
        fname, cols = EXTRA[uc]
        src = pd.read_csv(os.path.join(by_source, fname), usecols=["record_uid"] + cols, dtype=str)
        ext = df[["record_uid"]].merge(src.drop_duplicates("record_uid"), on="record_uid", how="left")
        assert len(ext) == len(df)
        Xe = X.copy()
        for c in cols:
            s = ext[c].fillna("__missing__").str.strip().str.upper()
            te_tr, te_te, f_tr, f_te = oof_target_encode(s[tr].reset_index(drop=True), y[tr], s[te].reset_index(drop=True))
            Xe.loc[tr, f"te_{c}"], Xe.loc[te, f"te_{c}"] = te_tr, te_te
            Xe.loc[tr, f"freq_{c}"], Xe.loc[te, f"freq_{c}"] = f_tr, f_te
            res.setdefault("extra_fields", {})[c] = {"categories_train": int(s[tr].nunique()),
                                                    "fill_rate": float(ext[c].notna().mean())}
        p_ext, it_ext = fit_lgbm(Xe[tr], y[tr], Xe[te])
        diff, pval = delong(y[te], p_ext, p_base)
        res["with_ids"] = {"auc_test": _auc(y[te], p_ext), "trees": it_ext, "delong_diff": float(diff),
                           "delong_p": float(pval)}
    res["seconds"] = round(time.time() - t0, 1)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, f"improve_{uc}.json"), "w") as f:
        json.dump(res, f, indent=2)
    print(json.dumps(res, indent=2))


def _auc(y, p):
    from sklearn.metrics import roc_auc_score
    return float(roc_auc_score(y, p))


if __name__ == "__main__":
    main()
