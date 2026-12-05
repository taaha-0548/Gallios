"""Train one stacked ensemble per Gallios use case: tuning, stratified k-fold CV, imbalance handling.

Usage (from Gallios/):
    python -I apps/ai-core/scripts/train_real/train_gallios_ensembles.py research data/final apps/ai-core/models_real_data [use_case ...]
    python -I apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving  data/final apps/ai-core/app/models    [use_case ...]

Modes
  research: every dataset column plus engineered features (the dataset report's model results).
  serving:  only app.ml.feature_mapper.SERVING_FEATURES, the columns a live connector payload can
            supply. It writes app/models/<use_case>_model.joblib bundles for the AI service.
            Run scripts/register_models.py afterwards.

Protocol per use case
  1. Feature engineering (app.ml.ensemble.ENGINEERED), then a stratified 80/20 split into train
     and an untouched test set.
  2. Hyperparameter search for XGBoost and HistGBM: random candidates scored by 3-fold CV AUC on a
     stratified sample of the training split (at most 120k rows).
  3. Stratified 5-fold CV on train with the tuned, class-weighted base learners. Out-of-fold
     probabilities are kept.
  4. Unweighted logistic meta-learner on the OOF logits gives a calibrated PD. A second 5-fold pass
     gives honest ensemble CV scores. The decision threshold is set on OOF by maximum Youden J.
  5. Refit on all of train, then score once on the test set.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time

import joblib
import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import sklearn  # noqa: E402
import xgboost  # noqa: E402
from sklearn.linear_model import LogisticRegression  # noqa: E402
from sklearn.metrics import (  # noqa: E402
    accuracy_score,
    average_precision_score,
    balanced_accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
    roc_curve,
)
from sklearn.model_selection import StratifiedKFold, cross_val_predict, train_test_split  # noqa: E402

AI_CORE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, AI_CORE)
from app.ml.ensemble import (  # noqa: E402
    BASE_NAMES,
    PCA_BLOCKS,
    SEED,
    XGB_SMALL,
    BlockPCA,
    GalliosEnsemble,
    OODDetector,
    base_probs,
    engineer,
    feature_columns,
    fit_categories,
    logit,
    lr_frame,
    make_hgb,
    make_lr,
    make_xgb,
    model_inputs,
    prepare,
)
from app.ml.feature_mapper import SERVING_FEATURES, SERVING_MONOTONE  # noqa: E402

MODE = sys.argv[1]
assert MODE in ("research", "serving"), "mode must be research or serving"
DATA, OUT = (os.path.abspath(a) for a in sys.argv[2:4])
USE_CASES = sys.argv[4:] or ["bnpl", "car_loan", "home_loan", "sme_lending"]
NAME = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME"}
K = 5
LR_MAX_ROWS = 300_000
TUNE_ROWS = 120_000
N_XGB_TRIALS = 12
N_HGB_TRIALS = 6
VERSION = "2.0.0"
COL = {"xgboost": "#257de0", "hist_gbm": "#f47230", "logistic": "#00b894", "ensemble": "#1a1a1a"}
T0 = time.time()
RNG = np.random.default_rng(SEED)
CONSTRAINTS: dict = {}  # monotone constraints of the use case being trained (serving mode)



def dataset_path(uc: str) -> str:
    """The full CSV when it has been rebuilt locally, otherwise the committed Parquet copy (identical content)."""
    csv = os.path.join(DATA, f"gallios_{uc}_dataset.csv")
    return csv if os.path.exists(csv) else os.path.join(DATA, "parquet", f"gallios_{uc}_dataset.parquet")

def log(msg):
    print(f"[{time.time() - T0:7.0f}s] {MODE} {msg}", flush=True)


def metrics(y, p, thr):
    yhat = (p >= thr).astype(int)
    tn, fp, fn, tp = confusion_matrix(y, yhat, labels=[0, 1]).ravel()
    fpr, tpr, _ = roc_curve(y, p)
    auc = roc_auc_score(y, p)
    return {
        "roc_auc": auc, "gini": 2 * auc - 1, "ks": float(np.max(tpr - fpr)),
        "pr_auc": average_precision_score(y, p), "brier": brier_score_loss(y, p),
        "accuracy": accuracy_score(y, yhat), "balanced_accuracy": balanced_accuracy_score(y, yhat),
        "precision": precision_score(y, yhat, zero_division=0), "recall": recall_score(y, yhat),
        "specificity": tn / (tn + fp), "f1": f1_score(y, yhat), "threshold": float(thr),
        "confusion": {"tn": int(tn), "fp": int(fp), "fn": int(fn), "tp": int(tp)},
    }


def youden_threshold(y, p):
    fpr, tpr, thr = roc_curve(y, p)
    return float(thr[np.argmax(tpr - fpr)])


def accuracy_threshold(y, p):
    grid = np.quantile(p, np.linspace(0.01, 0.99, 197))
    acc = [accuracy_score(y, (p >= t).astype(int)) for t in grid]
    return float(grid[int(np.argmax(acc))])


def strat_sample(n_rows, y, size):
    if len(y) <= size:
        return np.arange(len(y))
    idx, _ = train_test_split(np.arange(len(y)), train_size=size, stratify=y, random_state=SEED)
    return idx


def fit_xgb(X, y, params, trees=None):
    pw = float((y == 0).sum() / (y == 1).sum())
    if trees is None:
        tr, va = train_test_split(np.arange(len(y)), test_size=0.1, stratify=y, random_state=SEED)
        m = make_xgb(pw, params, monotone=CONSTRAINTS)
        m.fit(X.iloc[tr], y[tr], eval_set=[(X.iloc[va], y[va])], verbose=False)
    else:
        m = make_xgb(pw, params, n_estimators=trees, early_stop=None, monotone=CONSTRAINTS)
        m.fit(X, y, verbose=False)
    return m


# ---------------------------------------------------------------- hyperparameter search
def xgb_candidates(n_rows):
    base = dict(XGB_SMALL) if n_rows < 50_000 else {}
    cands = [base]
    for _ in range(N_XGB_TRIALS - 1):
        cands.append({
            "learning_rate": float(RNG.choice([0.02, 0.03, 0.05] if n_rows < 50_000 else [0.03, 0.05, 0.08])),
            "max_depth": int(RNG.choice([3, 4, 5] if n_rows < 50_000 else [4, 5, 6, 7, 8])),
            "min_child_weight": float(RNG.choice([1, 5, 10, 20, 50])),
            "subsample": float(RNG.choice([0.6, 0.7, 0.8, 0.9])),
            "colsample_bytree": float(RNG.choice([0.4, 0.5, 0.6, 0.7, 0.8])),
            "reg_lambda": float(RNG.choice([0.5, 1.0, 2.0, 5.0, 10.0])),
            "reg_alpha": float(RNG.choice([0.0, 0.1, 1.0])),
            "gamma": float(RNG.choice([0.0, 0.5, 1.0])),
        })
    return cands


def hgb_candidates():
    cands = [{}]
    for _ in range(N_HGB_TRIALS - 1):
        cands.append({
            "learning_rate": float(RNG.choice([0.03, 0.05, 0.08])),
            "max_leaf_nodes": int(RNG.choice([15, 31, 48, 63])),
            "min_samples_leaf": int(RNG.choice([20, 40, 80, 200])),
            "l2_regularization": float(RNG.choice([0.0, 1.0, 5.0])),
        })
    return cands


def tune(X, y, n_total):
    idx = strat_sample(len(y), y, TUNE_ROWS)
    Xs, ys = X.iloc[idx], y[idx]
    folds = list(StratifiedKFold(3, shuffle=True, random_state=SEED).split(Xs, ys))
    res = {}
    for kind, cands in (("xgboost", xgb_candidates(n_total)), ("hist_gbm", hgb_candidates())):
        scores = []
        for p in cands:
            aucs = []
            for a, b in folds:
                m = fit_xgb(Xs.iloc[a], ys[a], p) if kind == "xgboost" else make_hgb(p, CONSTRAINTS).fit(Xs.iloc[a], ys[a])
                aucs.append(roc_auc_score(ys[b], m.predict_proba(Xs.iloc[b])[:, 1]))
            scores.append(float(np.mean(aucs)))
        best = int(np.argmax(scores))
        res[kind] = {"params": cands[best], "tuning_auc": scores[best], "default_auc": scores[0],
                     "trials": len(cands)}
        log(f"tuned {kind}: default {scores[0]:.4f} -> best {scores[best]:.4f} {cands[best]}")
    return res


# ---------------------------------------------------------------- training
def choose_pca(X, y, tuned, blocks):
    """Keep block-PCA features for the trees and/or the logistic learner only if 3-fold CV AUC on
    the tuning sample improves by at least 0.001. PCA is refitted inside every fold."""
    probe = BlockPCA(blocks).fit(X.iloc[strat_sample(len(y), y, 20_000)])
    if not probe.blocks_:
        return {"trees": False, "lr": False, "blocks": {}, "reason": "no block with >= 2 features"}
    idx = strat_sample(len(y), y, TUNE_ROWS)
    Xs, ys = X.iloc[idx], y[idx]
    gains = {"xgboost": [], "logistic": []}
    for a, b in StratifiedKFold(3, shuffle=True, random_state=SEED).split(Xs, ys):
        pca = BlockPCA(blocks).fit(Xs.iloc[a])
        Xt_a, Xl_a = model_inputs(Xs.iloc[a], pca, True, True)
        Xt_b, Xl_b = model_inputs(Xs.iloc[b], pca, True, True)
        p_raw = fit_xgb(Xs.iloc[a], ys[a], tuned["xgboost"]["params"]).predict_proba(Xs.iloc[b])[:, 1]
        p_pca = fit_xgb(Xt_a, ys[a], tuned["xgboost"]["params"]).predict_proba(Xt_b)[:, 1]
        gains["xgboost"].append(roc_auc_score(ys[b], p_pca) - roc_auc_score(ys[b], p_raw))
        l_raw = make_lr(Xs.iloc[a]).fit(lr_frame(Xs.iloc[a]), ys[a]).predict_proba(lr_frame(Xs.iloc[b]))[:, 1]
        l_pca = make_lr(Xl_a).fit(lr_frame(Xl_a), ys[a]).predict_proba(lr_frame(Xl_b))[:, 1]
        gains["logistic"].append(roc_auc_score(ys[b], l_pca) - roc_auc_score(ys[b], l_raw))
    g = {k: float(np.mean(v)) for k, v in gains.items()}
    res = {"trees": g["xgboost"] >= 0.001, "lr": g["logistic"] >= 0.001, "auc_gain": g,
           "blocks": {n: {"columns": c, "explained_variance": probe.explained_[n]} for n, c in probe.blocks_.items()}}
    log(f"PCA blocks {list(probe.blocks_)}: AUC gain xgb {g['xgboost']:+.4f}, logistic {g['logistic']:+.4f} "
        f"-> trees {res['trees']}, logistic {res['lr']}")
    return res


def fit_bases(X, y, tuned, pcfg, blocks, xgb_trees=None):
    pca = BlockPCA(blocks).fit(X) if (pcfg["trees"] or pcfg["lr"]) else None
    Xt, Xl = model_inputs(X, pca, pcfg["trees"], pcfg["lr"])
    xgb = fit_xgb(Xt, y, tuned["xgboost"]["params"], trees=xgb_trees)
    hgb = make_hgb(tuned["hist_gbm"]["params"], CONSTRAINTS).fit(Xt, y)
    li = strat_sample(len(y), y, LR_MAX_ROWS)
    lr = make_lr(Xl.iloc[li]).fit(lr_frame(Xl.iloc[li]), y[li])
    return {"xgboost": xgb, "hist_gbm": hgb, "logistic": lr}, pca


def plot_curves(uc, y_te, P_te, p_ens, path):
    fig, axs = plt.subplots(1, 2, figsize=(7.2, 3.1))
    for j, nm in enumerate(BASE_NAMES + ["ensemble"]):
        p = p_ens if nm == "ensemble" else P_te[:, j]
        fpr, tpr, _ = roc_curve(y_te, p)
        pr, rc, _ = precision_recall_curve(y_te, p)
        lw = 2.4 if nm == "ensemble" else 1.4
        axs[0].plot(fpr, tpr, color=COL[nm], lw=lw, label=f"{nm} ({roc_auc_score(y_te, p):.3f})")
        axs[1].plot(rc, pr, color=COL[nm], lw=lw, label=f"{nm} ({average_precision_score(y_te, p):.3f})")
    axs[0].plot([0, 1], [0, 1], ls="--", color="#666666", lw=1)
    axs[1].axhline(y_te.mean(), ls="--", color="#666666", lw=1)
    axs[0].set(xlabel="False positive rate", ylabel="True positive rate", title=f"(a) ROC, {NAME[uc]} test set")
    axs[1].set(xlabel="Recall", ylabel="Precision", title=f"(b) Precision-recall, {NAME[uc]}")
    for a in axs:
        a.legend(fontsize=7, frameon=False, loc="lower right" if a is axs[0] else "upper right")
        a.title.set_fontsize(9)
        a.grid(color="#e6e6e6", lw=0.6)
        for s in ("top", "right"):
            a.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(path + ".png", dpi=200)
    fig.savefig(path + ".pdf")
    plt.close(fig)


def plot_importance(uc, xgb, path):
    imp = pd.Series(xgb.get_booster().get_score(importance_type="gain")).sort_values().tail(15)
    fig, ax = plt.subplots(figsize=(6.2, 4.0))
    ax.barh(imp.index, imp.values / imp.values.sum() * 100, color="#257de0", height=0.6)
    ax.set_xlabel(f"Share of total gain among top {len(imp)} (%)")
    ax.set_title(f"XGBoost feature importance, {NAME[uc]}", fontsize=9, loc="left")
    ax.tick_params(axis="y", labelsize=7)
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    fig.tight_layout()
    fig.savefig(path + ".png", dpi=200)
    fig.savefig(path + ".pdf")
    plt.close(fig)


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def train_use_case(uc):
    global CONSTRAINTS
    CONSTRAINTS = dict(SERVING_MONOTONE[uc]) if MODE == "serving" else {}
    csv = dataset_path(uc)
    log(f"== {uc}: loading")
    df = engineer(pd.read_csv(csv, low_memory=False) if csv.endswith(".csv") else pd.read_parquet(csv), uc)
    y_all = df["target_default"].astype(int).to_numpy()
    feats = list(SERVING_FEATURES[uc]) if MODE == "serving" else feature_columns(df, uc)
    missing = [f for f in feats if f not in df.columns]
    assert not missing, f"serving features absent from dataset: {missing}"
    idx_tr, idx_te = train_test_split(np.arange(len(df)), test_size=0.2, stratify=y_all, random_state=SEED)
    cats = fit_categories(df.iloc[idx_tr], feats)
    X_tr, y_tr = prepare(df.iloc[idx_tr], feats, cats), y_all[idx_tr]
    X_te, y_te = prepare(df.iloc[idx_te], feats, cats), y_all[idx_te]
    del df
    log(f"{uc}: {len(feats)} features, train {len(y_tr):,}, test {len(y_te):,}, default rate {y_all.mean():.4f}")

    tuned = tune(X_tr, y_tr, len(y_tr))
    blocks = PCA_BLOCKS[uc]
    pcfg = choose_pca(X_tr, y_tr, tuned, blocks)

    skf = StratifiedKFold(n_splits=K, shuffle=True, random_state=SEED)
    folds = list(skf.split(X_tr, y_tr))
    oof = np.zeros((len(y_tr), 3))
    best_trees = []
    for f, (a, b) in enumerate(folds, 1):
        m, pca_f = fit_bases(X_tr.iloc[a], y_tr[a], tuned, pcfg, blocks)
        oof[b] = base_probs(m, *model_inputs(X_tr.iloc[b], pca_f, pcfg["trees"], pcfg["lr"]))
        best_trees.append(m["xgboost"].best_iteration + 1)
        log(f"{uc} fold {f}/{K}: AUC " + ", ".join(
            f"{n}={roc_auc_score(y_tr[b], oof[b, j]):.4f}" for j, n in enumerate(BASE_NAMES))
            + f" (xgb trees {best_trees[-1]})")

    # Non-negative stacking: a learner that gets a negative meta weight is dropped and the meta-learner
    # refitted, so the ensemble is a positive combination of (monotone-constrained) learners.
    Z_all = logit(oof)
    meta_cols = [0, 1, 2]
    while True:
        meta = LogisticRegression(C=1.0, max_iter=1000).fit(Z_all[:, meta_cols], y_tr)
        neg = [c for c, w in zip(meta_cols, meta.coef_[0]) if w < 0]
        if not neg or len(meta_cols) == 1:
            break
        log(f"{uc} meta-learner: dropping {[BASE_NAMES[c] for c in neg]} (negative weight)")
        meta_cols = [c for c in meta_cols if c not in neg]
    Z = Z_all[:, meta_cols]
    p_meta_oof = cross_val_predict(LogisticRegression(C=1.0, max_iter=1000), Z, y_tr, cv=skf,
                                   method="predict_proba")[:, 1]
    thr = youden_threshold(y_tr, p_meta_oof)
    thr_acc = accuracy_threshold(y_tr, p_meta_oof)

    cv = {}
    for j, nm in enumerate(BASE_NAMES + ["ensemble", "soft_vote"]):
        p = {"ensemble": p_meta_oof, "soft_vote": oof.mean(axis=1)}.get(nm, oof[:, j] if j < 3 else None)
        t = youden_threshold(y_tr, p)
        per = [metrics(y_tr[b], p[b], t) for _, b in folds]
        cv[nm] = {k: {"mean": float(np.mean([r[k] for r in per])), "std": float(np.std([r[k] for r in per]))}
                  for k in ("roc_auc", "gini", "ks", "pr_auc", "accuracy", "balanced_accuracy",
                            "precision", "recall", "specificity", "f1")}
    log(f"{uc} CV ensemble AUC {cv['ensemble']['roc_auc']['mean']:.4f} +/- {cv['ensemble']['roc_auc']['std']:.4f}")

    trees = int(np.mean(best_trees) * 1.1)
    final, final_pca = fit_bases(X_tr, y_tr, tuned, pcfg, blocks, xgb_trees=trees)
    P_te = base_probs(final, *model_inputs(X_te, final_pca, pcfg["trees"], pcfg["lr"]))
    ood = OODDetector().fit(X_tr)
    te_s = strat_sample(len(y_te), y_te, 5_000)
    flags = ood.assess(X_te.iloc[te_s])
    ood_info = {"components_variance": ood.explained_, "error_threshold": ood.threshold_,
                "test_flag_rate": float(np.mean([f["outOfDistribution"] for f in flags])),
                "test_low_coverage_rate": float(np.mean([f["lowInputCoverage"] for f in flags]))}
    log(f"{uc} OOD detector: PCA variance {ood.explained_:.3f}, test flag rate {ood_info['test_flag_rate']:.3f}")
    p_te = meta.predict_proba(logit(P_te)[:, meta_cols])[:, 1]
    test = {nm: metrics(y_te, P_te[:, j], youden_threshold(y_tr, oof[:, j])) for j, nm in enumerate(BASE_NAMES)}
    test["ensemble"] = metrics(y_te, p_te, thr)
    test["ensemble_max_accuracy_threshold"] = metrics(y_te, p_te, thr_acc)
    log(f"{uc} TEST ensemble AUC {test['ensemble']['roc_auc']:.4f} acc {test['ensemble']['accuracy']:.4f} "
        f"bal-acc {test['ensemble']['balanced_accuracy']:.4f}")

    info = {
        "use_case": uc, "mode": MODE, "version": VERSION,
        "rows_train": int(len(y_tr)), "rows_test": int(len(y_te)),
        "default_rate": float(y_all.mean()), "majority_baseline_accuracy": float(1 - y_te.mean()),
        "n_features": len(feats), "features": feats, "k_folds": K, "xgb_trees_final": trees,
        "tuning": tuned, "pca": pcfg, "ood": ood_info, "monotone_constraints": CONSTRAINTS,
        "imbalance": "XGBoost scale_pos_weight=neg/pos; HistGBM and logistic class_weight='balanced'; "
                     "threshold tuned on OOF (max Youden J); unweighted meta-learner recalibrates PD",
        "meta_coefficients": {n: (round(float(meta.coef_[0][meta_cols.index(i)]), 4) if i in meta_cols else 0.0)
                              for i, n in enumerate(BASE_NAMES)},
        "cv": cv, "test": test,
        "library_versions": {"python": sys.version.split()[0], "scikit-learn": sklearn.__version__,
                             "xgboost": xgboost.__version__, "pandas": pd.__version__, "numpy": np.__version__},
    }
    model = GalliosEnsemble(uc, feats, cats, final, meta, thr, {k: v for k, v in info.items() if k != "cv"},
                            pca=final_pca, pca_trees=pcfg["trees"], pca_lr=pcfg["lr"], ood=ood, meta_cols=meta_cols)

    if MODE == "serving":
        e = test["ensemble"]
        bundle = {
            "model": model, "features": feats, "model_type": "stacked_ensemble", "use_case": uc,
            "version": VERSION, "threshold": thr,
            "training_data": {"file": os.path.relpath(csv, os.path.join(DATA, "..", "..")).replace(os.sep, "/"),
                              "sha256": sha256(csv)},
            "metrics": {"cv_roc_auc": round(cv["ensemble"]["roc_auc"]["mean"], 4),
                        "test_roc_auc": round(e["roc_auc"], 4), "test_gini": round(e["gini"], 4),
                        "test_ks_stat": round(e["ks"], 4), "test_pr_auc": round(e["pr_auc"], 4),
                        "test_brier_score": round(e["brier"], 4), "test_accuracy": round(e["accuracy"], 4),
                        "test_balanced_accuracy": round(e["balanced_accuracy"], 4),
                        "test_recall": round(e["recall"], 4), "test_specificity": round(e["specificity"], 4),
                        "test_f1": round(e["f1"], 4), "threshold": round(thr, 4)},
            "library_versions": info["library_versions"],
        }
        joblib.dump(bundle, os.path.join(OUT, f"{uc}_model.joblib"), compress=3)
        with open(os.path.join(OUT, f"{uc}_model_metrics.json"), "w") as fh:
            json.dump(info, fh, indent=1, default=float)
        log(f"{uc}: serving bundle saved to {OUT}")
    else:
        out = os.path.join(OUT, uc)
        os.makedirs(out, exist_ok=True)
        joblib.dump(model, os.path.join(out, "ensemble.joblib"), compress=3)
        with open(os.path.join(out, "metrics.json"), "w") as fh:
            json.dump(info, fh, indent=1, default=float)
        figs = os.path.join(OUT, "figures")
        os.makedirs(figs, exist_ok=True)
        plot_curves(uc, y_te, P_te, p_te, os.path.join(figs, f"fig_roc_pr_{uc}"))
        plot_importance(uc, final["xgboost"], os.path.join(figs, f"fig_importance_{uc}"))
        log(f"{uc}: saved to {out}")
    return info


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    results = {uc: train_use_case(uc) for uc in USE_CASES}
    name = "all_metrics.json" if MODE == "research" else "serving_metrics.json"
    path = os.path.join(OUT if MODE == "research" else os.path.join(AI_CORE, "models_real_data"), name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if os.path.exists(path):
        old = json.load(open(path))
        old.update(results)
        results = {k: old[k] for k in ["bnpl", "car_loan", "home_loan", "sme_lending"] if k in old}
    with open(path, "w") as fh:
        json.dump(results, fh, indent=1, default=float)
    log(f"all done -> {path}")
