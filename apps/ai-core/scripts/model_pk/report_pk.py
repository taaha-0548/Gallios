"""Figures and tables for the Pakistani-only experiments and the federated ROC comparison (docs/ieee_report).

Usage (repository root):
    python -I apps/ai-core/scripts/model_pk/report_pk.py apps/ai-core/models_pk apps/ai-core/models_fl data/model_ready_pk docs/ieee_report
"""
from __future__ import annotations

import json
import os
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from sklearn.metrics import roc_auc_score, roc_curve  # noqa: E402

PK, FL, DATA, OUT = sys.argv[1:5]
FIG, TAB = os.path.join(OUT, "figures"), os.path.join(OUT, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)
TASKS = ["pk_credit_access", "pk_cod_nonpayment", "pk_order_failure"]
TN = {"pk_credit_access": "Credit access (HIES)", "pk_cod_nonpayment": "COD non-payment", "pk_order_failure": "Order failure"}
# figure panel titles say what label 1 means, so a panel can be read without the text
TL = {"pk_credit_access": "Credit access (HIES survey)\n1 = household owes a loan",
      "pk_cod_nonpayment": "COD non-payment (e-commerce)\n1 = cash-on-delivery order cancelled/returned",
      "pk_order_failure": "Order failure (e-commerce)\n1 = any order cancelled/refunded"}
TM = {"pk_credit_access": "Access", "pk_cod_nonpayment": "Cod", "pk_order_failure": "Order"}
MODELS = ["logistic", "random_forest", "xgboost", "stacking"]
MN = {"logistic": "LR", "random_forest": "RF", "xgboost": "XGBoost", "stacking": "Stacking"}
EXTRA = ["woe_lr", "lightgbm", "catboost", "hist_gbm", "extra_trees", "mlp"]
EN = {"woe_lr": "WoE-LR", "lightgbm": "LightGBM", "catboost": "CatBoost", "hist_gbm": "HistGBM", "extra_trees": "ExtraTrees", "mlp": "MLP"}
COL = {"logistic": "#2a6fdb", "random_forest": "#e07b39", "xgboost": "#2e9e6a", "stacking": "#1f2933"}
plt.rcParams.update({"font.size": 8, "axes.titlesize": 8.5, "axes.labelsize": 8, "font.family": "serif",
                     "axes.spines.top": False, "axes.spines.right": False, "axes.edgecolor": "#55606b",
                     "axes.grid": True, "grid.color": "#e4e7eb", "grid.linewidth": 0.6, "axes.axisbelow": True,
                     "legend.frameon": False, "savefig.bbox": "tight", "savefig.dpi": 200})
META = json.load(open(os.path.join(DATA, "feature_sets.json")))


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)


def have(t, fs):
    return os.path.exists(os.path.join(PK, f"metrics_{t}_{fs}.json"))


def fmt_p(p):
    return "$<$0.001" if p < 0.001 else f"{p:.3f}"


macros = []
# ------------------------------------------------------------------ test table (research vs PCA)
rows = []
for t in TASKS:
    for fs in ("research", "pca"):
        if not have(t, fs):
            continue
        m = json.load(open(os.path.join(PK, f"metrics_{t}_{fs}.json")))
        ex_path = os.path.join(PK, f"extra_{t}_{fs}.json")
        ex = json.load(open(ex_path))["models"] if os.path.exists(ex_path) else {}
        e = m["test"]["stacking"]
        best_extra = max(((EN[k], v["roc_auc"]) for k, v in ex.items() if k in EN), key=lambda x: x[1], default=("--", float("nan")))
        rows.append(f"{TN[t] if fs == 'research' else ''} & {fs.upper() if fs == 'pca' else 'Raw'} & {m['n_features']} & "
                    + " & ".join(f"{m['test'][n]['roc_auc']:.3f}" for n in MODELS)
                    + f" & [{e['auc_ci_low']:.3f}, {e['auc_ci_high']:.3f}] & {e['ks']:.3f} & {e['brier']:.3f} & {best_extra[0] + ' ' + format(best_extra[1], '.3f') if best_extra[0] != '--' else '--'} \\\\")
        for n in MODELS:
            macros.append(f"\\newcommand{{\\pk{TM[t]}{'Pca' if fs == 'pca' else 'Raw'}{MN[n]}}}{{{m['test'][n]['roc_auc']:.3f}}}")
        macros.append(f"\\newcommand{{\\pk{TM[t]}{'Pca' if fs == 'pca' else 'Raw'}Base}}{{{(1 - m['default_rate_test']) * 100:.1f}}}")
        macros.append(f"\\newcommand{{\\pk{TM[t]}{'Pca' if fs == 'pca' else 'Raw'}Acc}}{{{e.get('accuracy_at_max', float('nan')) * 100:.1f}}}")
    rows.append("\\midrule")
if rows and rows[-1] == "\\midrule":
    rows.pop()
open(os.path.join(TAB, "tab_pk_test.tex"), "w").write("\n".join(rows) + "\n")

# survey-weighted AUC for HIES (population-representative evaluation)
t = "pk_credit_access"
if have(t, "research"):
    z = np.load(os.path.join(PK, f"pred_{t}_research.npz"), allow_pickle=True)
    d = pd.read_csv(os.path.join(DATA, META[t]["file"]), usecols=["target_default", "split", "survey_weight"])
    te = d[d.split == "test"]
    if len(te) == len(z["y"]) and np.array_equal(te.target_default.to_numpy(), z["y"].astype(int)):
        w = roc_auc_score(z["y"], z["stack"], sample_weight=te.survey_weight.to_numpy())
        macros.append(f"\\newcommand{{\\pkAccessWeightedAuc}}{{{w:.3f}}}")

# ------------------------------------------------------------------ PCA explained variance
PCA_T = [t for t in TASKS if len((META[t].get("pca") or {}).get("explained_variance_ratio", []))]
fig, axes = plt.subplots(1, len(PCA_T), figsize=(7.16 * len(PCA_T) / 3, 1.9), squeeze=False)
axes = axes[0]
for k, t in enumerate(PCA_T):
    p = META[t].get("pca") or {}
    ev = np.array(p.get("explained_variance_ratio", []))
    ax = axes[k]
    ax.bar(np.arange(1, len(ev) + 1), ev, color="#2a6fdb", width=0.7)
    ax2 = ax.twinx()
    ax2.plot(np.arange(1, len(ev) + 1), np.cumsum(ev), color="#1f2933", lw=1.2, marker="o", ms=2)
    ax2.set_ylim(0, 1.02)
    ax2.grid(False)
    ax2.spines["top"].set_visible(False)
    ax2.tick_params(labelsize=6)
    ax.set_title(f"{TN[t]}: {len(ev)} of {p.get('n_numeric_inputs')} inputs")
    ax.set_xlabel("component", fontsize=6.5)
    ax.tick_params(labelsize=6)
    if k == 0:
        ax.set_ylabel("explained variance", fontsize=6.5)
    if k == len(PCA_T) - 1:
        ax2.set_ylabel("cumulative", fontsize=6.5)
    macros.append(f"\\newcommand{{\\pk{TM[t]}PcaComp}}{{{len(ev)}}}")
    macros.append(f"\\newcommand{{\\pk{TM[t]}PcaInputs}}{{{p.get('n_numeric_inputs')}}}")
fig.tight_layout()
save(fig, "fig_pk_pca")

# ------------------------------------------------------------------ ROC curves for the PK tasks
# only tasks whose models exist get a panel (no empty axes while a task is still training)
ROC_T = [t for t in TASKS if have(t, "research")]
fig, axes = plt.subplots(1, max(len(ROC_T), 1), figsize=(7.16 * max(len(ROC_T), 1) / 3, 2.4), squeeze=False)
axes = axes[0]
for k, t in enumerate(ROC_T):
    ax = axes[k]
    ax.plot([0, 1], [0, 1], color="#c4c9cf", lw=0.8, ls=":")
    z = np.load(os.path.join(PK, f"pred_{t}_research.npz"), allow_pickle=True)
    P = {n: z["P"][:, j] for j, n in enumerate(z["names"])} | {"stacking": z["stack"]}
    for n in MODELS:
        fpr, tpr, _ = roc_curve(z["y"], P[n])
        ax.plot(fpr, tpr, color=COL[n], lw=1.6 if n == "stacking" else 1.0, ls="--" if n == "stacking" else "-",
                label=f"{MN[n]} {roc_auc_score(z['y'], P[n]):.3f}")
    if have(t, "pca"):
        zp = np.load(os.path.join(PK, f"pred_{t}_pca.npz"), allow_pickle=True)
        fpr, tpr, _ = roc_curve(zp["y"], zp["stack"])
        ax.plot(fpr, tpr, color="#7b4fd0", lw=1.0, ls="-.", label=f"Stack (PCA) {roc_auc_score(zp['y'], zp['stack']):.3f}")
    ax.set_title(TL[t], fontsize=7)
    ax.set_xlabel("false positive rate")
    if k == 0:
        ax.set_ylabel("true positive rate")
    ax.legend(fontsize=5.6, loc="lower right")
fig.tight_layout()
save(fig, "fig_pk_roc")

# ------------------------------------------------------------------ all learners (research), PK
rows = []
for t in TASKS:
    if not have(t, "research"):
        continue
    m = json.load(open(os.path.join(PK, f"metrics_{t}_research.json")))
    ex_path = os.path.join(PK, f"extra_{t}_research.json")
    ex = json.load(open(ex_path))["models"] if os.path.exists(ex_path) else {}
    items = [(MN[n], m["test"][n]["roc_auc"], None) for n in MODELS] + [(EN[n], ex[n]["roc_auc"], ex[n]["delong_vs_stacking"]) for n in EXTRA if n in ex]
    best = max(i[1] for i in items)
    for i, (name, auc, d) in enumerate(items):
        a = f"\\textbf{{{auc:.3f}}}" if auc == best else f"{auc:.3f}"
        dd = "--" if d is None else f"{d['auc_diff']:+.3f} ({fmt_p(d['p_value'])})"
        rows.append(f"{TN[t] if i == 0 else ''} & {name} & {a} & {dd} \\\\")
    rows.append("\\midrule")
if rows and rows[-1] == "\\midrule":
    rows.pop()
open(os.path.join(TAB, "tab_pk_all_models.tex"), "w").write("\n".join(rows) + "\n")

# ------------------------------------------------------------------ PK imbalance (XGBoost)
rows = []
for t in TASKS:
    f = os.path.join(PK, f"imbalance_{t}.json")
    if not os.path.exists(f):
        continue
    r = json.load(open(f))["results"]["xgboost"]
    rows.append(f"{TN[t]} & " + " & ".join(f"{r[s]['roc_auc']:.3f} / {r[s]['ece']:.3f}" for s in ["none", "threshold", "class_weight", "undersample", "smote"]) + " \\\\")
open(os.path.join(TAB, "tab_pk_imbalance.tex"), "w").write("\n".join(rows) + "\n")

# ------------------------------------------------------------------ federated ROC comparison (all tasks)
FT = ["bnpl", "car_loan", "home_loan", "sme_lending", "pk_credit_access", "pk_cod_nonpayment", "pk_order_failure"]
FN = {"bnpl": "BNPL (Home Credit)\n3 lenders: region rating", "car_loan": "Car loan (L&T)\n8 lenders: branch state",
      "home_loan": "Home loan (LendingClub)\n4 lenders: US region", "sme_lending": "SME (SBA)\n4 lenders: US region",
      "pk_credit_access": "PK credit access (HIES)\n4 lenders: province", "pk_cod_nonpayment": "PK COD non-payment\n6 lenders: merchant category",
      "pk_order_failure": "PK order failure\n6 lenders: merchant category"}
# plain-language legend: what each curve is, so a panel can be read without the text
FCOL = {"centralised_gbdt": ("#2a6fdb", "-", 1.6, "Pooled data (no privacy)"), "fed_gbdt": ("#2e9e6a", "--", 1.4, "Federated trees"),
        "local_gbdt": ("#e07b39", "-", 1.0, "Each lender alone"), "fedavg_lr": ("#7b4fd0", "-", 1.0, "Federated LR"),
        "dp_fedavg_lr_z1": ("#9aa3ad", ":", 1.0, "Federated LR + noise")}
avail = [t for t in FT if os.path.exists(os.path.join(FL, f"pred_fl_{t}.npz"))]
if avail:
    ncol = 4
    nrow = int(np.ceil(len(avail) / ncol))
    fig, axes = plt.subplots(nrow, ncol, figsize=(7.16, 1.95 * nrow + 0.2), squeeze=False)
    for k, t in enumerate(avail):
        ax = axes[k // ncol][k % ncol]
        z = np.load(os.path.join(FL, f"pred_fl_{t}.npz"), allow_pickle=True)
        ax.plot([0, 1], [0, 1], color="#c4c9cf", lw=0.8, ls=":")
        for key, (c, ls, lw, lab) in FCOL.items():
            if key not in z.files:
                continue
            p = z[key]
            ok = ~np.isnan(p)
            fpr, tpr, _ = roc_curve(z["y"][ok], p[ok])
            ax.plot(fpr, tpr, color=c, ls=ls, lw=lw, label=f"{lab} {roc_auc_score(z['y'][ok], p[ok]):.3f}")
        ax.set_title(FN[t], fontsize=6.2)
        ax.legend(fontsize=4.7, loc="lower right", title="test AUC", title_fontsize=4.7)
        ax.tick_params(labelsize=6)
        if k % ncol == 0:
            ax.set_ylabel("TPR", fontsize=7)
        if k // ncol == nrow - 1:
            ax.set_xlabel("FPR", fontsize=7)
    for k in range(len(avail), nrow * ncol):
        axes[k // ncol][k % ncol].axis("off")
    fig.tight_layout()
    save(fig, "fig_fl_roc")

open(os.path.join(TAB, "pk_res_macros.tex"), "w").write("\n".join(macros) + "\n")
print("pk + fl figures written:", len(avail), "fl tasks")
