"""Class-imbalance study: does re-balancing the training data improve credit-default models?

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/imbalance_study.py data/model_ready apps/ai-core/models_v3 [use_case ...]

For each use case (research feature set) and two learners (logistic regression, XGBoost), five strategies:
  none            unweighted fit, default threshold 0.5
  threshold       the same unweighted model, threshold chosen by Youden's J on a validation split (threshold moving)
  class_weight    cost-sensitive fit, positive class weighted by n_neg / n_pos
  undersample     random undersampling of the majority class to 1:1
  smote           SMOTE (logistic: in the preprocessed space) / SMOTE-NC (XGBoost: categorical columns kept)
All fits use the same stratified training subsample (n <= 60,000; validation 20% of it for early stopping and the
Youden threshold) and are evaluated once on the full held-out test split. Threshold-free measures (AUC, PR-AUC)
show ranking quality; Brier score and ECE show calibration; accuracy, balanced accuracy, recall and specificity
are given at the operating threshold of each strategy.
"""
from __future__ import annotations

import json
import os
import sys
import time

import numpy as np
import pandas as pd
from imblearn.over_sampling import SMOTE, SMOTENC
from imblearn.under_sampling import RandomUnderSampler
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))
sys.path.insert(0, HERE)
from app.ml.stack import cat_cols, codes_frame, fit_categories, lr_frame, make_lr, make_xgb, prepare  # noqa: E402
from metrics_v3 import metrics, youden  # noqa: E402

DATA, OUT = sys.argv[1:3]
USE_CASES = sys.argv[3:] or ["bnpl", "car_loan", "home_loan", "sme_lending"]
SEED, N_SUB = 42, 60_000
META = json.load(open(os.path.join(DATA, "feature_sets.json")))
XGB = {"max_depth": 5, "min_child_weight": 20, "learning_rate": 0.05}


def log(m):
    print(time.strftime("%H:%M:%S"), m, flush=True)


def fit_xgb(X, y, Xv, yv, weight=1.0):
    m = make_xgb(XGB, n_estimators=2000, early_stop=100)
    if weight != 1.0:
        m.set_params(scale_pos_weight=weight)
    return m.fit(X, y, eval_set=[(Xv, yv)], verbose=False)


def run(uc):
    m = META[uc]
    feats = m["research_features"]
    df = pd.read_csv(os.path.join(DATA, m["file"]), usecols=feats + ["target_default", "split"], low_memory=False,
                     dtype={c: str for c in [c for k, v in m.items() if k.endswith("_categorical") for c in v] if c in feats})
    tr, te = (df.split == "train").to_numpy(), (df.split == "test").to_numpy()
    y = df.target_default.astype(int).to_numpy()
    cats = fit_categories(df[tr], feats)
    X = prepare(df, feats, cats)
    del df
    idx = np.flatnonzero(tr)
    if len(idx) > N_SUB:
        idx, _ = train_test_split(idx, train_size=N_SUB, stratify=y[idx], random_state=SEED)
    a, v = train_test_split(idx, test_size=0.2, stratify=y[idx], random_state=SEED)
    Xa, ya, Xv, yv = X.iloc[a].reset_index(drop=True), y[a], X.iloc[v].reset_index(drop=True), y[v]
    Xt, yt = X.iloc[np.flatnonzero(te)].reset_index(drop=True), y[te]
    w = float((ya == 0).sum() / (ya == 1).sum())
    res = {"use_case": uc, "n_fit": int(len(a)), "n_valid": int(len(v)), "n_test": int(len(yt)),
           "default_rate": float(ya.mean()), "pos_weight": w, "results": {}}

    # ---------------- XGBoost
    out = {}
    base = fit_xgb(Xa, ya, Xv, yv)
    p_v, p_t = base.predict_proba(Xv)[:, 1], base.predict_proba(Xt)[:, 1]
    out["none"] = metrics(yt, p_t, 0.5)
    out["threshold"] = metrics(yt, p_t, youden(yv, p_v))
    cw = fit_xgb(Xa, ya, Xv, yv, weight=w)
    out["class_weight"] = metrics(yt, cw.predict_proba(Xt)[:, 1], 0.5)
    ru = RandomUnderSampler(random_state=SEED)
    ri, _ = ru.fit_resample(np.arange(len(ya)).reshape(-1, 1), ya)
    ri = ri.ravel()
    us = fit_xgb(Xa.iloc[ri], ya[ri], Xv, yv)
    out["undersample"] = metrics(yt, us.predict_proba(Xt)[:, 1], 0.5)
    Z = codes_frame(Xa)
    cidx = [Z.columns.get_loc(c) for c in cat_cols(Xa)]
    imp = SimpleImputer(strategy="median", keep_empty_features=True).fit(Z)
    Zi = pd.DataFrame(imp.transform(Z), columns=Z.columns)
    sm = SMOTENC(categorical_features=cidx, random_state=SEED) if cidx else SMOTE(random_state=SEED)
    Zs, ys = sm.fit_resample(Zi, ya)
    to_frame = lambda F: pd.DataFrame(imp.transform(codes_frame(F)), columns=Z.columns)
    sx = make_xgb(XGB, n_estimators=2000, early_stop=100).fit(Zs, ys, eval_set=[(to_frame(Xv), yv)], verbose=False)
    out["smote"] = metrics(yt, sx.predict_proba(to_frame(Xt))[:, 1], 0.5)
    res["results"]["xgboost"] = out
    log(f"{uc} xgboost: " + ", ".join(f"{k} AUC={o['roc_auc']:.4f} bacc={o['balanced_accuracy']:.3f}" for k, o in out.items()))

    # ---------------- logistic regression
    out = {}
    La, Lv, Lt = lr_frame(Xa), lr_frame(Xv), lr_frame(Xt)
    lr = make_lr(Xa, C=0.1).fit(La, ya)
    p_v, p_t = lr.predict_proba(Lv)[:, 1], lr.predict_proba(Lt)[:, 1]
    out["none"] = metrics(yt, p_t, 0.5)
    out["threshold"] = metrics(yt, p_t, youden(yv, p_v))
    lcw = make_lr(Xa, C=0.1)
    lcw.set_params(logisticregression__class_weight="balanced")
    out["class_weight"] = metrics(yt, lcw.fit(La, ya).predict_proba(Lt)[:, 1], 0.5)
    lus = make_lr(Xa, C=0.1).fit(La.iloc[ri], ya[ri])
    out["undersample"] = metrics(yt, lus.predict_proba(Lt)[:, 1], 0.5)
    pre = lr[0]  # fitted preprocessing of the unweighted model
    A, At = pre.transform(La), pre.transform(Lt)
    As, ys2 = SMOTE(random_state=SEED).fit_resample(A, ya)
    lsm = LogisticRegression(C=0.1, max_iter=2000).fit(As, ys2)
    out["smote"] = metrics(yt, lsm.predict_proba(At)[:, 1], 0.5)
    res["results"]["logistic"] = out
    log(f"{uc} logistic: " + ", ".join(f"{k} AUC={o['roc_auc']:.4f} bacc={o['balanced_accuracy']:.3f}" for k, o in out.items()))
    json.dump(res, open(os.path.join(OUT, f"imbalance_{uc}.json"), "w"), indent=1, default=float)


if __name__ == "__main__":
    for uc in USE_CASES:
        run(uc)
    log("imbalance study done")
