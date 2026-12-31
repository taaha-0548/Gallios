"""Tables, macros and figures for the federated-learning section of docs/model_report_v3.

Usage: python -I scripts/federated/report_fl.py models_fl ../../docs/model_report_v3
"""
import json
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402

RES, OUT = sys.argv[1], sys.argv[2]
TAB, FIG = os.path.join(OUT, "tables"), os.path.join(OUT, "figures")
os.makedirs(TAB, exist_ok=True)
os.makedirs(FIG, exist_ok=True)
ORDER = ["bnpl", "car_loan", "home_loan", "sme_lending", "pk_credit_access", "pk_cod_nonpayment", "pk_order_failure"]
NAME = {"bnpl": "BNPL", "car_loan": "Car", "home_loan": "Home", "sme_lending": "SME", "pk_credit_access": "PK credit access",
        "pk_cod_nonpayment": "PK COD non-payment", "pk_order_failure": "PK order failure"}
MAC = {"bnpl": "Bnpl", "car_loan": "Car", "home_loan": "Home", "sme_lending": "Sme", "pk_credit_access": "PkAccess",
       "pk_cod_nonpayment": "PkCod", "pk_order_failure": "PkOrder"}
R = {t: json.load(open(os.path.join(RES, f"fl_{t}.json"))) for t in ORDER if os.path.exists(os.path.join(RES, f"fl_{t}.json"))}
INK, MUTED = "#1f2328", "#6e7781"
COL = {"centralised": "#0969da", "federated": "#1a7f37", "local": "#bc4c00"}


def a(r, k):
    m = r["models"].get(k)
    return f"{m['roc_auc']:.3f}" if m else "--"


rows = []
for t, r in R.items():
    d = r["models"]["fed_gbdt"].get("vs_centralised_gbdt_delong", {})
    rows.append(f"{NAME[t]} & {len(r['clients'])} & {a(r, 'galliosstack_centralised')} & {a(r, 'centralised_gbdt')} & "
                f"{a(r, 'fed_gbdt')} & {a(r, 'local_gbdt')} & {a(r, 'centralised_lr')} & {a(r, 'fedavg_lr')} & {a(r, 'fedprox_lr')} \\\\")
open(os.path.join(TAB, "tab_fl.tex"), "w").write(
    "\\begin{table*}[t]\\centering\\caption{Federated vs centralised vs institution-only models: test ROC-AUC on the same held-out split. "
    "Stack = centralised GalliosStack; GBDT = histogram GBDT (identical code, pooled vs federated under secure aggregation); "
    "Local = each test row scored by its own institution's model trained alone. Loan books: deployable feature set; Pakistani tasks: full feature set. --: the stack was evaluated on a different test row set (rows without a state), so it is not compared.}\\label{tab:fl}\n"
    "\\begin{tabular}{lrrrrrrrr}\\toprule Task & Clients & Stack & GBDT (central) & GBDT (fed.) & Local & LR (central) & FedAvg LR & FedProx LR\\\\\\midrule\n"
    + "\n".join(rows) + "\n\\bottomrule\\end{tabular}\\end{table*}\n")

rows = []
for t, r in R.items():
    g = r["federation_gain_auc"]
    lc = r["lossless_check"]
    worst = min(g["per_client"].items(), key=lambda kv: kv[1]) if g["per_client"] else ("--", 0)
    best = max(g["per_client"].items(), key=lambda kv: kv[1]) if g["per_client"] else ("--", 0)
    rows.append(f"{NAME[t]} & {lc['max_abs_pd_diff_fed_vs_centralised']:.1e} & {g['clients_better_off']}/{g['clients']} & "
                f"{g['mean']:+.3f} & {best[1]:+.3f} & {worst[1]:+.3f} & {r['rounds']['fed_gbdt']['trees']} \\\\")
open(os.path.join(TAB, "tab_fl_gain.tex"), "w").write(
    "\\begin{table}[t]\\centering\\caption{Losslessness and per-institution gain from federation (federated GBDT AUC minus the "
    "institution's own model AUC, on that institution's test rows).}\\label{tab:flgain}\n\\scriptsize\\setlength{\\tabcolsep}{3pt}\n"
    "\\begin{tabular}{lrrrrrr}\\toprule Task & max$|\\Delta$PD$|$ & Better off & Mean & Best & Worst & Trees\\\\\\midrule\n"
    + "\n".join(rows) + "\n\\bottomrule\\end{tabular}\\end{table}\n")

zs = ["0.5", "1", "2", "5"]
rows = []
for t, r in R.items():
    cells = []
    for z in zs:
        k = f"dp_fedavg_lr_z{z}"
        if k in r["models"]:
            cells.append(f"{r['models'][k]['roc_auc']:.3f} ({r['rounds'][k]['epsilon_client_level_delta1e-5']:.0f})")
        else:
            cells.append("--")
    rows.append(f"{NAME[t]} & {a(r, 'fedavg_lr')} & " + " & ".join(cells) + " \\\\")
open(os.path.join(TAB, "tab_fl_dp.tex"), "w").write(
    "\\begin{table}[t]\\centering\\caption{Client-level DP-FedAvg logistic regression: test AUC ($\\varepsilon$ at $\\delta=10^{-5}$, "
    "40 rounds, clip $C=0.3$) for noise multiplier $z$.}\\label{tab:fldp}\n\\scriptsize\\setlength{\\tabcolsep}{3pt}\n"
    "\\begin{tabular}{lrrrrr}\\toprule Task & No DP & $z=0.5$ & $z=1$ & $z=2$ & $z=5$\\\\\\midrule\n"
    + "\n".join(rows) + "\n\\bottomrule\\end{tabular}\\end{table}\n")

mac = []
for t, r in R.items():
    m = MAC[t]
    mac += [f"\\newcommand{{\\flFed{m}}}{{{a(r, 'fed_gbdt')}}}", f"\\newcommand{{\\flCen{m}}}{{{a(r, 'centralised_gbdt')}}}",
            f"\\newcommand{{\\flLocal{m}}}{{{a(r, 'local_gbdt')}}}", f"\\newcommand{{\\flStack{m}}}{{{a(r, 'galliosstack_centralised')}}}",
            f"\\newcommand{{\\flClients{m}}}{{{len(r['clients'])}}}",
            f"\\newcommand{{\\flGain{m}}}{{{r['federation_gain_auc']['mean']:+.3f}}}"]
open(os.path.join(TAB, "fl_macros.tex"), "w").write("\n".join(mac) + "\n")

# which data each federated run uses: the data set, how it is split into lenders, lender sizes and default rates
DATA = {"bnpl": "Home Credit", "car_loan": "L\\&T", "home_loan": "LendingClub", "sme_lending": "SBA 7(a)",
        "pk_credit_access": "HIES", "pk_cod_nonpayment": "e-comm., COD", "pk_order_failure": "e-comm., all"}
SHORT = {**NAME, "pk_credit_access": "PK access", "pk_cod_nonpayment": "PK COD", "pk_order_failure": "PK order"}
rows = []
for t, r in R.items():
    cl = r.get("clients") or []
    n = [c["n_train"] for c in cl]
    dr = [c["default_rate"] for c in cl]
    SPLIT = {"bnpl": "region rating", "car_loan": "branch state", "home_loan": "US census region",
             "sme_lending": "US census region", "pk_credit_access": "province", "pk_cod_nonpayment": "merchant category",
             "pk_order_failure": "merchant category"}
    part = SPLIT.get(t, str(r.get("partition", "")))
    rows.append(f"{SHORT.get(t, t)} & {DATA.get(t, '')} & {part} & {len(cl)} & "
                f"{min(n):,}--{max(n):,} & {100 * min(dr):.1f}--{100 * max(dr):.1f}\\\\")
open(os.path.join(TAB, "tab_fl_data.tex"), "w").write("\n".join(rows) + "\n")

# figure: AUC by method and task (dot plot, one row per task)
fig, ax = plt.subplots(figsize=(7.2, 0.42 * len(R) + 1.0))
for i, (t, r) in enumerate(R.items()):
    y = len(R) - 1 - i
    vals = {"centralised": r["models"]["centralised_gbdt"]["roc_auc"], "federated": r["models"]["fed_gbdt"]["roc_auc"],
            "local": r["models"]["local_gbdt"]["roc_auc"]}
    ax.plot([min(vals.values()), max(vals.values())], [y, y], color="#d0d7de", lw=2, zorder=1)
    lab = {"centralised": "Centralised GBDT", "federated": "Federated GBDT (ring)", "local": "Institution alone"}
    for k, v in vals.items():
        if k == "federated":  # drawn as a ring: it coincides with the centralised point (lossless)
            ax.scatter(v, y, s=150, facecolor="none", edgecolor=COL[k], linewidth=2, zorder=4, label=lab[k] if i == 0 else None)
        else:
            ax.scatter(v, y, s=50, color=COL[k], zorder=3, edgecolor="white", linewidth=1, label=lab[k] if i == 0 else None)
ax.set_yticks(range(len(R)))
ax.set_yticklabels([NAME[t] for t in reversed(list(R))], color=INK)
ax.set_xlabel("Test ROC-AUC", color=INK)
for s in ("top", "right", "left"):
    ax.spines[s].set_visible(False)
ax.grid(axis="x", color="#eaeef2")
ax.legend(frameon=False, fontsize=8, ncol=3, loc="lower center", bbox_to_anchor=(0.5, 1.0))
fig.tight_layout()
fig.savefig(os.path.join(FIG, "fig_fl_auc.pdf"))
fig.savefig(os.path.join(FIG, "fig_fl_auc.png"), dpi=200)

# figure: privacy-utility (AUC vs epsilon, one line per task)
fig, ax = plt.subplots(figsize=(3.5, 2.9))
pal = ["#0969da", "#bc4c00", "#1a7f37", "#8250df", "#cf222e", "#4d2d00", "#57606a"]
for (t, r), c in zip(R.items(), pal):
    pts = sorted((r["rounds"][f"dp_fedavg_lr_z{z}"]["epsilon_client_level_delta1e-5"], r["models"][f"dp_fedavg_lr_z{z}"]["roc_auc"])
                 for z in zs if f"dp_fedavg_lr_z{z}" in r["models"])
    if pts:
        ax.plot([p[0] for p in pts], [p[1] for p in pts], marker="o", ms=4, lw=1.5, color=c, label=NAME[t])
ax.set_xscale("log")
ax.set_xlabel(r"Client-level $\varepsilon$ ($\delta=10^{-5}$)", color=INK)
ax.set_ylabel("Test ROC-AUC", color=INK)
for s in ("top", "right"):
    ax.spines[s].set_visible(False)
ax.legend(frameon=False, fontsize=6, ncol=2, loc="lower center", bbox_to_anchor=(0.5, 1.0))  # above the axes: never covers a line
fig.tight_layout()
fig.savefig(os.path.join(FIG, "fig_fl_dp.pdf"))
fig.savefig(os.path.join(FIG, "fig_fl_dp.png"), dpi=200)
print("wrote", len(R), "tasks")
