"""
Car loans (L&T): the remaining legitimate signals (v4 experiment)
================================================================
Starts from improve_ids.py's best car model (research features + dealer, area and loan-officer identifiers with
out-of-fold target encoding) and adds what is still unused and known when the loan is disbursed:

  timing      day of month, weekday and days to month end of the disbursal (dealers push sales towards month-end
              targets). The month itself is not used: the book covers only Aug-Oct 2018, so it would encode the
              cohort, not a pattern that carries to new loans.
  peer view   LTV, loan amount and asset value relative to the same dealer's and manufacturer's typical loans
              (medians computed on the training split only; no target involved)
  pairs       out-of-fold target encoding of dealer x manufacturer and branch x loan officer

Models: tuned LightGBM (three seeds) and CatBoost with the raw identifiers as native categorical features (ordered
target statistics), and their average. Everything is fitted on the training split; the test split is used only for
the final AUC. DeLong compares each with the improve_ids model refitted here on the same split and holdout.

Usage:  python -I car_improve.py <data/model_ready> <by_source dir> <out_dir>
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
from improve_ids import oof_target_encode  # noqa: E402
from metrics_v3 import delong  # noqa: E402

IDS = ["lt__supplier_id", "lt__Current_pincode_ID", "lt__Employee_code_ID"]
SEEDS = (42, 7, 2024)


def lgbm(X_tr, y_tr, X_te, seed):
    import lightgbm as lgb
    v = np.random.default_rng(42).random(len(y_tr)) < 0.1
    m = lgb.LGBMClassifier(n_estimators=8000, learning_rate=0.015, num_leaves=48, min_child_samples=150,
                           colsample_bytree=0.6, subsample=0.8, subsample_freq=1, reg_lambda=5.0,
                           random_state=seed, verbose=-1, n_jobs=2)
    m.fit(X_tr[~v], y_tr[~v], eval_set=[(X_tr[v], y_tr[v])], eval_metric="auc", callbacks=[lgb.early_stopping(300, verbose=False)])
    return m.predict_proba(X_te)[:, 1]


def catboost(X_tr, y_tr, X_te, cat_cols, seed=42):
    from catboost import CatBoostClassifier
    v = np.random.default_rng(42).random(len(y_tr)) < 0.1
    m = CatBoostClassifier(iterations=6000, learning_rate=0.04, depth=7, l2_leaf_reg=5, eval_metric="AUC",
                           od_type="Iter", od_wait=300, random_seed=seed, verbose=False, thread_count=2, allow_writing_files=False,
                           cat_features=cat_cols, one_hot_max_size=4)
    m.fit(X_tr[~v], y_tr[~v], eval_set=(X_tr[v], y_tr[v]), use_best_model=True)
    return m.predict_proba(X_te)[:, 1], int(m.get_best_iteration())


def main():
    data, by_source, out = sys.argv[1:4]
    meta = json.load(open(os.path.join(data, "feature_sets.json")))["car_loan"]
    feats = meta["research_features"]
    cats = [c for k, v in meta.items() if k.endswith("_categorical") for c in v]
    df = pd.read_csv(os.path.join(data, meta["file"]), usecols=feats + ["record_uid", "target_default", "split"],
                     dtype={c: str for c in cats if c in feats}, low_memory=False)
    tr, te = (df["split"] == "train").to_numpy(), (df["split"] == "test").to_numpy()
    y = df["target_default"].astype(int).to_numpy()
    src = pd.read_csv(os.path.join(by_source, "car_loan__lt_vehicle_loan.csv"),
                      usecols=["record_uid", "origination_date", "lt__manufacturer_id", "lt__branch_id"] + IDS, dtype=str)
    ext = df[["record_uid"]].merge(src.drop_duplicates("record_uid"), on="record_uid", how="left")
    assert len(ext) == len(df)
    X = prepare(df, feats, fit_categories(df[tr], feats))
    for c in X.columns:
        if X[c].dtype == object:
            X[c] = X[c].astype("category")
    t0 = time.time()

    # ---- previous best: + identifiers (as in improve_ids.py)
    def te_cols(frame, names, base):
        out_ = base.copy()
        for name, s in names.items():
            a, b, fa, fb = oof_target_encode(s[tr].reset_index(drop=True), y[tr], s[te].reset_index(drop=True))
            out_.loc[tr, f"te_{name}"], out_.loc[te, f"te_{name}"] = a, b
            out_.loc[tr, f"freq_{name}"], out_.loc[te, f"freq_{name}"] = fa, fb
        return out_
    key = {c: ext[c].fillna("__missing__").str.strip().str.upper() for c in IDS + ["lt__manufacturer_id", "lt__branch_id"]}
    X_ids = te_cols(X, {c: key[c] for c in IDS}, X)

    # ---- new: timing, peer view, pairs
    Xn = X_ids.copy()
    d = pd.to_datetime(ext["origination_date"])
    Xn["disb_day"] = d.dt.day.astype(float)
    Xn["disb_weekday"] = d.dt.weekday.astype(float)
    Xn["disb_days_to_month_end"] = (d.dt.days_in_month - d.dt.day).astype(float)
    for grp in ("lt__supplier_id", "lt__manufacturer_id"):
        g = key[grp]
        for col in ("ltv_pct", "loan_amount", "vehicle_asset_value"):
            med = pd.Series(df.loc[tr, col].to_numpy(dtype=float), index=g[tr].to_numpy()).groupby(level=0).median()
            ref = g.map(med).astype(float).fillna(float(np.nanmedian(df.loc[tr, col])))
            Xn[f"{col}_vs_{grp[4:]}"] = df[col].to_numpy(dtype=float) / ref.replace(0, np.nan).to_numpy()
    pairs = {"supplier_x_manufacturer": key["lt__supplier_id"] + "|" + key["lt__manufacturer_id"],
             "branch_x_officer": key["lt__branch_id"] + "|" + key["lt__Employee_code_ID"]}
    Xn = te_cols(Xn, pairs, Xn)

    res = {"use_case": "car_loan", "test_rows": int(te.sum()), "seeds": list(SEEDS)}
    p_ids = np.mean([lgbm(X_ids[tr], y[tr], X_ids[te], s) for s in SEEDS], axis=0)
    res["previous_best_ids_lgbm"] = {"n_features": X_ids.shape[1], "auc_test": float(roc_auc_score(y[te], p_ids))}
    print("previous best (ids, 3 seeds)", res["previous_best_ids_lgbm"], flush=True)
    p_new = np.mean([lgbm(Xn[tr], y[tr], Xn[te], s) for s in SEEDS], axis=0)
    res["new_features_lgbm"] = {"n_features": Xn.shape[1], "auc_test": float(roc_auc_score(y[te], p_new))}
    print("new features LightGBM", res["new_features_lgbm"], flush=True)

    # CatBoost: raw identifiers as categorical, plus the timing and peer features (no manual target encoding)
    Xc = Xn[[c for c in Xn.columns if not c.startswith(("te_", "freq_"))]].copy()
    for c in IDS + ["lt__manufacturer_id"]:
        Xc[c] = key[c].to_numpy()
    # any non-numeric column (pandas category, object or the pandas 3 string dtype) is a CatBoost categorical
    cat_cols = [c for c in Xc.columns if not pd.api.types.is_numeric_dtype(Xc[c])]
    for c in cat_cols:
        Xc[c] = Xc[c].astype(object).where(Xc[c].notna(), "__missing__").astype(str).to_numpy(dtype=object)
    p_cb, it_cb = catboost(Xc[tr], y[tr], Xc[te], cat_cols)
    res["catboost_native_ids"] = {"n_features": Xc.shape[1], "auc_test": float(roc_auc_score(y[te], p_cb)), "iterations": it_cb}
    print("CatBoost", res["catboost_native_ids"], flush=True)

    rank = lambda p: pd.Series(p).rank(pct=True).to_numpy()   # noqa: E731  average of ranks: scale-free blend
    p_blend = (rank(p_new) + rank(p_cb)) / 2
    res["blend_lgbm_catboost"] = {"auc_test": float(roc_auc_score(y[te], p_blend))}
    for name, p in (("new_features_lgbm", p_new), ("catboost_native_ids", p_cb), ("blend_lgbm_catboost", p_blend)):
        diff, pval = delong(y[te], p, p_ids)
        res[name].update({"delong_diff_vs_previous": float(diff), "delong_p": float(pval)})
    res["seconds"] = round(time.time() - t0, 1)
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, "improve_car_loan_v2.json"), "w") as f:
        json.dump(res, f, indent=2)
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
