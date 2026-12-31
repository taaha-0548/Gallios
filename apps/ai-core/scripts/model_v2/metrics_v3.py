"""Evaluation metrics shared by the v3 experiment scripts (train_models_v2.py, imbalance_study.py)."""
from __future__ import annotations

import numpy as np
from scipy import stats
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, roc_curve


# ------------------------------------------------------------------------------------------ metrics
def delong(y, p1, p2=None):
    """Fast DeLong (Sun & Xu 2014): AUC, its variance and, with p2, the test of AUC1 = AUC2."""
    y = np.asarray(y)
    pos, neg = y == 1, y == 0
    preds = [p1] if p2 is None else [p1, p2]
    m, n = int(pos.sum()), int(neg.sum())  # Python ints: numpy's int32 sums overflowed m*(m+1) and m*n on large test sets
    V10, V01, aucs = [], [], []
    for p in preds:
        p = np.asarray(p)
        x, yy = p[pos], p[neg]
        rz = stats.rankdata(np.concatenate([x, yy]))
        rx, ry = stats.rankdata(x), stats.rankdata(yy)
        auc = (rz[:m].sum() - m * (m + 1) / 2) / (m * n)
        V10.append((rz[:m] - rx) / n)
        V01.append(1 - (rz[m:] - ry) / m)
        aucs.append(auc)
    S10, S01 = np.cov(np.vstack(V10)), np.cov(np.vstack(V01))
    S = np.atleast_2d(S10) / m + np.atleast_2d(S01) / n
    if p2 is None:
        return aucs[0], float(S[0, 0])
    var = S[0, 0] + S[1, 1] - 2 * S[0, 1]
    z = (aucs[0] - aucs[1]) / np.sqrt(var) if var > 0 else 0.0
    return aucs[0] - aucs[1], float(2 * stats.norm.sf(abs(z)))


def ece(y, p, bins=10):
    q = np.quantile(p, np.linspace(0, 1, bins + 1))
    idx = np.clip(np.searchsorted(q[1:-1], p, side="right"), 0, bins - 1)
    return float(sum(abs(y[idx == b].mean() - p[idx == b].mean()) * (idx == b).mean() for b in range(bins) if (idx == b).any()))


def acc_threshold(y, p):
    """Threshold maximising accuracy on the training OOF predictions (reported for completeness: under class
    imbalance it sits near the majority-class rule, so balanced accuracy and AUC are the primary measures)."""
    order = np.argsort(-p)
    ys, ps = y[order], p[order]
    tp = np.cumsum(ys)
    fp = np.cumsum(1 - ys)
    acc = (tp + (len(y) - y.sum() - fp)) / len(y)
    best = int(np.argmax(acc))
    return float(ps[best]) if acc[best] > 1 - y.mean() else 1.0 + 1e-9


def youden(y, p):
    fpr, tpr, thr = roc_curve(y, p)
    return float(thr[np.argmax(tpr - fpr)])


def metrics(y, p, t):
    y, p = np.asarray(y), np.asarray(p)
    auc, var = delong(y, p)
    se = np.sqrt(var)
    pred = p >= t
    tp, fp = int((pred & (y == 1)).sum()), int((pred & (y == 0)).sum())
    fn, tn = int((~pred & (y == 1)).sum()), int((~pred & (y == 0)).sum())
    fpr, tpr, _ = roc_curve(y, p)
    rec, spec = tp / max(tp + fn, 1), tn / max(tn + fp, 1)
    prec = tp / max(tp + fp, 1)
    return {"roc_auc": float(auc), "auc_ci_low": float(auc - 1.96 * se), "auc_ci_high": float(auc + 1.96 * se),
            "gini": float(2 * auc - 1), "ks": float(np.max(tpr - fpr)), "pr_auc": float(average_precision_score(y, p)),
            "brier": float(brier_score_loss(y, p)), "log_loss": float(log_loss(y, np.clip(p, 1e-6, 1 - 1e-6))),
            "ece": ece(y, p), "threshold": float(t), "accuracy": (tp + tn) / len(y), "balanced_accuracy": (rec + spec) / 2,
            "precision": prec, "recall": rec, "specificity": spec, "f1": 2 * prec * rec / max(prec + rec, 1e-12),
            "tp": tp, "fp": fp, "fn": fn, "tn": tn}
