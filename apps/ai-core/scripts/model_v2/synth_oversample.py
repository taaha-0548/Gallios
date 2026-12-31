"""
Synthetic training data for rare defaults (v4 experiment)
=========================================================
Question: does adding synthetic defaulters to the TRAINING data raise the AUC of the strongest learner on the real,
untouched test split? And how much real signal does a synthetic loan book carry?

Per use case (research feature set, full training split, tuned LightGBM, seed 42):
  none        real training data only (reference)
  smote_nc    SMOTE-NC: synthetic defaulters interpolated between neighbouring real defaulters (numeric columns) and
              voted from them (categorical columns), up to a 1:1 class balance. The real rows keep their missing
              values; only the synthetic rows come from median-imputed neighbours.
  copula      Gaussian copula fitted to the real training defaulters only: each column keeps its own empirical
              distribution and missing rate, the columns keep their rank correlations. Sampled up to 1:1.
  tstr        "Train on synthetic, test on real": one copula per class fitted on the training split, a synthetic
              training set of the same size and default rate, early stopping on synthetic data only, tested on the
              real test split. Measures how much of the real signal the synthetic data preserves.
Early stopping for none / smote_nc / copula uses a fixed 10% of the REAL training rows that is never resampled. The
test split is used once per model. DeLong compares each strategy with "none" on the same test loans. Synthetic rows
are never written to disk and never used for any reported model other than these.

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/synth_oversample.py data/model_ready apps/ai-core/models_v3/synth [use_case ...]
"""
import json
import os
import sys
import time

import numpy as np
import pandas as pd
from scipy.stats import norm, rankdata
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..")))
sys.path.insert(0, HERE)
from app.ml.stack import fit_categories, prepare  # noqa: E402
from metrics_v3 import delong, ece  # noqa: E402

SEED = 42
COPULA_FIT_MAX = 60_000          # rows used to estimate a copula (margins and correlations are stable well below this)


def log(m):
    print(time.strftime("%H:%M:%S"), m, flush=True)


# ---------------------------------------------------------------- frames <-> numeric matrices (categoricals as codes)
def to_matrix(X, cats):
    M = np.empty(X.shape, dtype=float)
    for j, c in enumerate(X.columns):
        if c in cats:
            codes = X[c].cat.codes.to_numpy().astype(float)
            codes[codes < 0] = np.nan
            M[:, j] = codes
        else:
            M[:, j] = X[c].to_numpy(dtype=float)
    return M


def to_frame(M, columns, cats):
    out = {}
    for j, c in enumerate(columns):
        if c in cats:
            codes = np.where(np.isnan(M[:, j]), -1, np.rint(M[:, j])).astype(int)
            out[c] = pd.Categorical.from_codes(np.clip(codes, -1, len(cats[c]) - 1), categories=cats[c])
        else:
            out[c] = M[:, j]
    return pd.DataFrame(out)


# ---------------------------------------------------------------- Gaussian copula
def copula_fit(M, rng):
    if len(M) > COPULA_FIT_MAX:
        M = M[rng.choice(len(M), COPULA_FIT_MAX, replace=False)]
    n, d = M.shape
    Z = np.zeros((n, d))
    margins, miss = [], np.isnan(M).mean(axis=0)
    for j in range(d):
        ok = ~np.isnan(M[:, j])
        v = M[ok, j]
        margins.append(np.sort(v))
        if len(v) > 1 and v.min() < v.max():
            Z[ok, j] = norm.ppf((rankdata(v) - 0.5) / len(v))       # normal scores; missing stay at 0 (the median)
    C = np.nan_to_num(np.corrcoef(Z, rowvar=False))
    np.fill_diagonal(C, 1.0)
    w, V = np.linalg.eigh(C)                                       # nearest positive-definite correlation
    C = (V * np.clip(w, 1e-6, None)) @ V.T
    s = np.sqrt(np.diag(C))
    C = C / np.outer(s, s)
    return {"L": np.linalg.cholesky(C + 1e-9 * np.eye(d)), "margins": margins, "miss": miss}


def copula_sample(model, n, rng):
    d = len(model["margins"])
    U = norm.cdf(rng.standard_normal((n, d)) @ model["L"].T)
    out = np.full((n, d), np.nan)
    for j, v in enumerate(model["margins"]):
        if len(v):
            out[:, j] = v[np.minimum((U[:, j] * len(v)).astype(int), len(v) - 1)]   # observed values only
        out[rng.random(n) < model["miss"][j], j] = np.nan
    return out


# ---------------------------------------------------------------- SMOTE-NC (synthetic rows only)
def smote_rows(M_pos, M_neg_sample, cat_idx, n_new):
    from imblearn.over_sampling import SMOTENC
    X = np.vstack([M_pos, M_neg_sample])
    y = np.r_[np.ones(len(M_pos), int), np.zeros(len(M_neg_sample), int)]
    X = X.copy()
    for j in range(X.shape[1]):                                    # imputation for the neighbour search only
        col = X[:, j]
        fill = (np.nanmax(col) + 1 if j in cat_idx else np.nanmedian(col)) if np.isfinite(col).any() else 0.0
        col[np.isnan(col)] = fill
    sm = SMOTENC(categorical_features=cat_idx, sampling_strategy={1: len(M_pos) + n_new}, k_neighbors=5,
                 random_state=SEED) if cat_idx else None
    if sm is None:
        from imblearn.over_sampling import SMOTE
        sm = SMOTE(sampling_strategy={1: len(M_pos) + n_new}, k_neighbors=5, random_state=SEED)
    Xr, _ = sm.fit_resample(X, y)
    new = Xr[len(X):].astype(float)
    for j in cat_idx:                                              # the imputation code means "missing" again
        new[new[:, j] > np.nanmax(M_pos[:, j]) if np.isfinite(M_pos[:, j]).any() else slice(None), j] = np.nan
    return new


# ---------------------------------------------------------------- learner
def lgbm(X_fit, y_fit, X_val, y_val, X_te):
    import lightgbm as lgb
    m = lgb.LGBMClassifier(n_estimators=6000, learning_rate=0.03, num_leaves=48, min_child_samples=150,
                           colsample_bytree=0.6, subsample=0.8, subsample_freq=1, reg_lambda=5.0,
                           random_state=SEED, verbose=-1, n_jobs=4)
    m.fit(X_fit, y_fit, eval_set=[(X_val, y_val)], eval_metric="auc", callbacks=[lgb.early_stopping(200, verbose=False)])
    return m.predict_proba(X_te)[:, 1], int(m.best_iteration_ or m.n_estimators)


def distinguishable(real, synth, rng):
    """Fidelity check: AUC of a classifier telling real defaulters from synthetic ones on a 30% holdout
    (0.5 = indistinguishable, 1.0 = trivially separable). Uses the raw matrices, missing values included."""
    import lightgbm as lgb
    n = min(len(real), len(synth), 20_000)
    A = np.vstack([real[rng.choice(len(real), n, replace=False)], synth[rng.choice(len(synth), n, replace=False)]])
    lab = np.r_[np.zeros(n, int), np.ones(n, int)]
    hold = rng.random(2 * n) < 0.3
    m = lgb.LGBMClassifier(n_estimators=300, learning_rate=0.05, num_leaves=31, verbose=-1, n_jobs=4, random_state=SEED)
    m.fit(A[~hold], lab[~hold])
    return float(roc_auc_score(lab[hold], m.predict_proba(A[hold])[:, 1]))


def score(y, p, ref=None, **extra):
    r = {"roc_auc": float(roc_auc_score(y, p)), "pr_auc": float(average_precision_score(y, p)),
         "mean_pd": float(np.mean(p)), "test_default_rate": float(np.mean(y)),
         "brier": float(brier_score_loss(y, p)), "ece": float(ece(y, p)), **extra}
    if ref is not None:
        diff, pval = delong(y, p, ref)
        r.update({"delong_diff_vs_none": float(diff), "delong_p": float(pval)})
    return r


def run(uc, data, out):
    meta = json.load(open(os.path.join(data, "feature_sets.json")))[uc]
    feats = meta["research_features"]
    catnames = [c for k, v in meta.items() if k.endswith("_categorical") for c in v]
    df = pd.read_csv(os.path.join(data, meta["file"]), usecols=feats + ["target_default", "split"],
                     dtype={c: str for c in catnames if c in feats}, low_memory=False)
    tr, te = (df["split"] == "train").to_numpy(), (df["split"] == "test").to_numpy()
    y = df["target_default"].astype(int).to_numpy()
    cats = fit_categories(df[tr], feats)
    X = prepare(df, feats, cats)
    del df
    rng = np.random.default_rng(SEED)
    idx_tr = np.flatnonzero(tr)
    val = np.zeros(len(idx_tr), bool)
    val[rng.choice(len(idx_tr), len(idx_tr) // 10, replace=False)] = True
    i_fit, i_val, i_te = idx_tr[~val], idx_tr[val], np.flatnonzero(te)
    X_fit, X_val, X_te = X.iloc[i_fit].reset_index(drop=True), X.iloc[i_val], X.iloc[i_te]
    y_fit, y_val, y_te = y[i_fit], y[i_val], y[i_te]
    M_fit = to_matrix(X_fit, cats)
    cat_idx = [j for j, c in enumerate(feats) if c in cats]
    pos, neg = M_fit[y_fit == 1], M_fit[y_fit == 0]
    n_new = len(neg) - len(pos)
    res = {"use_case": uc, "n_features": len(feats), "n_fit": int(len(y_fit)), "n_valid": int(len(y_val)),
           "n_test": int(len(y_te)), "default_rate_fit": float(y_fit.mean()), "synthetic_defaulters_added": int(n_new)}
    log(f"{uc}: fit {len(y_fit)} (defaulters {len(pos)}), adding {n_new} synthetic defaulters per method")

    p_none, it = lgbm(X_fit, y_fit, X_val, y_val, X_te)
    res["none"] = score(y_te, p_none, trees=it)
    log(f"  none      AUC {res['none']['roc_auc']:.4f}")

    def augmented(new_rows):
        Xa = pd.concat([X_fit, to_frame(new_rows, feats, cats)], ignore_index=True)
        return Xa, np.r_[y_fit, np.ones(len(new_rows), int)]

    neg_sample = neg[rng.choice(len(neg), min(len(neg), 5000), replace=False)]
    t0 = time.time()
    new = smote_rows(pos, neg_sample, cat_idx, n_new)
    disc = distinguishable(pos, new, rng)
    Xa, ya = augmented(new)
    p, it = lgbm(Xa, ya, X_val, y_val, X_te)
    res["smote_nc"] = score(y_te, p, p_none, trees=it, real_vs_synthetic_auc=disc,
                            generate_seconds=round(time.time() - t0, 1))
    log(f"  smote_nc  AUC {res['smote_nc']['roc_auc']:.4f}  real-vs-synthetic {disc:.3f}")
    del Xa, ya

    cop_pos = copula_fit(pos, rng)
    new = copula_sample(cop_pos, n_new, rng)
    disc = distinguishable(pos, new, rng)
    Xa, ya = augmented(new)
    p, it = lgbm(Xa, ya, X_val, y_val, X_te)
    res["copula"] = score(y_te, p, p_none, trees=it, real_vs_synthetic_auc=disc)
    log(f"  copula    AUC {res['copula']['roc_auc']:.4f}  real-vs-synthetic {disc:.3f}")
    del Xa, ya

    cop_neg = copula_fit(neg, rng)
    n_syn, n_pos = len(y_fit) + len(y_val), int(round((len(y_fit) + len(y_val)) * y_fit.mean()))
    S = np.vstack([copula_sample(cop_pos, n_pos, rng), copula_sample(cop_neg, n_syn - n_pos, rng)])
    ys = np.r_[np.ones(n_pos, int), np.zeros(n_syn - n_pos, int)]
    perm = rng.permutation(n_syn)
    S, ys = S[perm], ys[perm]
    k = n_syn // 10                                                # synthetic validation: no real row is seen
    Sf = to_frame(S, feats, cats)
    p, it = lgbm(Sf.iloc[k:], ys[k:], Sf.iloc[:k], ys[:k], X_te)
    res["tstr"] = score(y_te, p, p_none, trees=it)
    log(f"  tstr      AUC {res['tstr']['roc_auc']:.4f}")

    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, f"synth_{uc}.json"), "w") as f:
        json.dump(res, f, indent=2)


if __name__ == "__main__":
    data, out = sys.argv[1:3]
    for uc in sys.argv[3:] or ["home_loan", "sme_lending", "car_loan", "bnpl"]:
        t = time.time()
        run(uc, data, out)
        log(f"{uc} done in {time.time() - t:.0f} s")
