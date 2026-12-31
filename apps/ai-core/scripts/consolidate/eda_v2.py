"""Exploratory data analysis of the cleaned v2 datasets -> figures, LaTeX tables and macros for the report.

Usage:
    python -I eda_v2.py <consolidated_dir> <raw_dir> <report_dir>

Reads data/consolidated/cleaned/*_clean.csv (plus metadata, cleaning log and inventory) and writes
<report_dir>/figures/*.pdf|png, <report_dir>/tables/*.tex, <report_dir>/macros.tex and <report_dir>/stats.json.
Descriptive only: no model is trained and no data is modified.

Statistics are always computed WITHIN a source (sources differ in currency, population and label definition).
"""
from __future__ import annotations

import glob
import json
import math
import os
import re
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from scipy import stats  # noqa: E402
from sklearn.metrics import roc_auc_score  # noqa: E402

BASE, RAW, REP = (os.path.abspath(p) for p in sys.argv[1:4])
FIG, TAB = os.path.join(REP, "figures"), os.path.join(REP, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)
USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]
UC_LABEL = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME lending"}
READ = dict(dtype=str, keep_default_na=False, na_values=[""], low_memory=False)

# ---- fixed identity colours (reference categorical palette, fixed slot order; colour follows the source) ----
SRC = {
    "home_credit": ("Home Credit", "#257de0"),
    "lt_vehicle_loan": ("L\\&T vehicle", "#f47230"),
    "lending_club_2007_2018": ("LendingClub", "#00b894"),
    "prosper_loans": ("Prosper", "#f2a600"),
    "sba_national": ("SBAnational", "#ee7fac"),
    "sba_foia_7a": ("SBA 7(a) FOIA", "#008a17"),
    "sba_foia_504": ("SBA 504 FOIA", "#6a4ce2"),
    "uci_south_german_credit": ("South German", "#ec4647"),
}
PLAIN = {k: v[0].replace("\\&", "&") for k, v in SRC.items()}
ORDER = list(SRC)


def srcs(d):
    """Sources of a use case in the fixed reference order (top to bottom)."""
    return [s for s in ORDER if s in d]


def is_code(col: str) -> bool:
    """Numeric-looking identifiers / codes (no ordinal meaning): excluded from AUC and correlation."""
    name = col.split("__")[-1]
    return bool(re.search(r"(ID$|_id$|^id$|Zip|FDIC|District|FY$|Year$|Code$|NAICS|pincode|Number$|^SK_ID)", name))


def legend_below(fig, axes, ncol=6):
    h, l = {}, []
    for ax in np.ravel(axes):
        for hh, ll in zip(*ax.get_legend_handles_labels()):
            h.setdefault(ll, hh)
    fig.legend(list(h.values()), list(h), loc="lower center", ncol=min(ncol, len(h)), frameon=False,
               bbox_to_anchor=(0.5, -0.2))
COLOR = {k: v[1] for k, v in SRC.items()}
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
SEQ = LinearSegmentedColormap.from_list("seq", ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"])
DIV = LinearSegmentedColormap.from_list("div", ["#1757ac", "#84b9f3", "#efefef", "#f39a9a", "#c42f30"])
COL_W, FULL_W = 3.5, 7.16

plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "Times", "DejaVu Serif"], "font.size": 8,
    "axes.titlesize": 8, "axes.labelsize": 8, "xtick.labelsize": 7, "ytick.labelsize": 7, "legend.fontsize": 7,
    "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2, "text.color": INK,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "axes.spines.top": False, "axes.spines.right": False, "lines.linewidth": 1.6, "savefig.bbox": "tight",
    "savefig.dpi": 300, "pdf.fonttype": 42,
})
S: dict = {}  # all numbers, written to stats.json and macros.tex


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)
    print(f"[fig] {name}", flush=True)


def tex_escape(s) -> str:
    s = str(s)
    for a, b in [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("$", r"\$"), ("#", r"\#"), ("_", r"\_"),
                 ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"), ("^", r"\textasciicircum{}")]:
        s = s.replace(a, b)
    return s


def fmt(x, d=2):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return "--"
    if isinstance(x, (int, np.integer)):
        return f"{x:,}"
    ax = abs(x)
    if ax >= 1e6:
        return f"{x / 1e6:,.2f}M"
    if ax >= 1e3:
        return f"{x:,.0f}"
    return f"{x:,.{d}f}"


def pval(p):
    if p is None or not math.isfinite(p):
        return "--"
    if p == 0 or p < 1e-300:
        return r"$<10^{-300}$"
    if p < 1e-3:
        e = int(math.floor(math.log10(p)))
        return rf"${p / 10 ** e:.1f}\times10^{{{e}}}$"
    return f"{p:.3f}"


def write_table(name, header, rows, colspec, caption, label, wide=False, size=r"\footnotesize", note=None):
    env = "table*" if wide else "table"
    L = [rf"\begin{{{env}}}[!htbp]", r"\centering", size, rf"\caption{{{caption}}}", rf"\label{{{label}}}",
         rf"\begin{{tabular}}{{{colspec}}}", r"\toprule", " & ".join(header) + r" \\", r"\midrule"]
    for r in rows:
        L.append(r"\midrule" if r == "MID" else " & ".join(str(c) for c in r) + r" \\")
    L += [r"\bottomrule", r"\end{tabular}"]
    if note:
        L.append(rf"\\[2pt]\parbox{{\linewidth}}{{\scriptsize {note}}}")
    L.append(rf"\end{{{env}}}")
    open(os.path.join(TAB, f"{name}.tex"), "w", encoding="utf8").write("\n".join(L) + "\n")
    print(f"[tab] {name}", flush=True)


def wilson(k, n, z=1.96):
    if n == 0:
        return (np.nan, np.nan, np.nan)
    p = k / n
    den = 1 + z * z / n
    c = (p + z * z / (2 * n)) / den
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / den
    return p, c - h, c + h


# ---------------------------------------------------------------------------------------------
# Load cleaned data, per use case and source, numeric columns as float
# ---------------------------------------------------------------------------------------------
NUM_CORE = ["loan_amount", "loan_term_months", "interest_rate_pct", "borrower_income", "goods_price",
            "vehicle_asset_value", "ltv_pct", "guaranteed_amount"]


def load(uc):
    path = os.path.join(BASE, "cleaned", f"{uc}_clean.csv")
    header = list(pd.read_csv(path, nrows=0).columns)
    core = [c for c in header if "__" not in c]
    per = {}
    for ch in pd.read_csv(path, chunksize=250_000, **READ):
        for sid, g in ch.groupby("source_id"):
            pre = {"home_credit": "hc__", "lt_vehicle_loan": "lt__", "lending_club_2007_2018": "lc__",
                   "prosper_loans": "prosper__", "sba_national": "sbanat__", "sba_foia_7a": "sbafoia__",
                   "sba_foia_504": "sbafoia__", "uci_south_german_credit": "sgc__"}[sid]
            cols = core + [c for c in header if c.startswith(pre)]
            per.setdefault(sid, []).append(g[cols])
    out = {}
    for sid, parts in per.items():
        df = pd.concat(parts, ignore_index=True)
        df = df.dropna(axis=1, how="all")
        for c in df.columns:
            if c in ("record_uid", "source_record_id", "origination_date", "naics_code") or df[c].isna().all():
                continue
            v = pd.to_numeric(df[c], errors="coerce")
            nn = df[c].notna().sum()
            if nn and v.notna().sum() / nn >= 0.98:
                df[c] = v.astype("float64")
        df["target_default"] = df["target_default"].astype(int)
        df["year"] = (pd.to_datetime(df["origination_date"], errors="coerce").dt.year
                      if "origination_date" in df else np.nan)
        out[sid] = df
    print(f"[load] {uc}: " + ", ".join(f"{k}={len(v):,}" for k, v in out.items()), flush=True)
    return out


CACHE = os.environ.get("EDA_CACHE")  # optional pickle cache of the loaded frames (speeds up re-runs)
if CACHE and os.path.exists(CACHE):
    DATA = pd.read_pickle(CACHE)
else:
    DATA = {uc: load(uc) for uc in USE_CASES}
    if CACHE:
        pd.to_pickle(DATA, CACHE)
META = {uc: json.load(open(os.path.join(BASE, "metadata", f"{uc}_metadata.json"), encoding="utf8")) for uc in USE_CASES}
CLEAN = json.load(open(os.path.join(BASE, "cleaned", "cleaning_log.json"), encoding="utf8"))
INV = pd.read_csv(os.path.join(BASE, "dataset_inventory.csv"))

# ---------------------------------------------------------------------------------------------
# Summary numbers
# ---------------------------------------------------------------------------------------------
S["inventory_sources"] = int(len(INV))
S["inventory_by_status"] = INV["status"].value_counts().to_dict()
S["consolidated_sources"] = int((INV["status"] == "consolidated").sum())
for uc in USE_CASES:
    d = DATA[uc]
    n = sum(len(v) for v in d.values())
    k = sum(int(v["target_default"].sum()) for v in d.values())
    S[uc] = {"rows_consolidated": META[uc]["record_count"], "rows_clean": n, "positives": k,
             "rate": k / n, "columns_consolidated": META[uc]["column_count"],
             "columns_clean": CLEAN["use_cases"][uc]["columns_out"], "sources": list(d)}
S["rows_total_clean"] = sum(S[uc]["rows_clean"] for uc in USE_CASES)
S["rows_total_consolidated"] = sum(S[uc]["rows_consolidated"] for uc in USE_CASES)
S["raw_rows_screened"] = int(sum(s["source_raw_rows"] for uc in USE_CASES for s in META[uc]["sources"]
                                 if s["source_id"] not in [x["source_id"] for u in USE_CASES[:USE_CASES.index(uc)]
                                                           for x in META[u]["sources"]]))

# ---------------------------------------------------------------------------------------------
# Tables: sources, exclusions, summary, unavailable
# ---------------------------------------------------------------------------------------------
cons = INV[INV["status"] == "consolidated"]
rows = []
for _, r in cons.iterrows():
    sid = r["source_id"]
    lic = re.split(r"(?<=[a-z)])\.\s|;\s", str(r["licence"]))[0]
    rows.append([tex_escape(PLAIN[sid]), tex_escape(r["country"]).replace("UNDISCLOSED", "undiscl."),
                 tex_escape(r["currency"]).replace("UNDISCLOSED", "undiscl."), tex_escape(r["period"]),
                 fmt(int(r["raw_record_count"])), fmt(int(r["records_consolidated"])), tex_escape(lic)])
write_table("tab_sources", ["Source", "Ctry", "Ccy", "Period", "Raw rows", "Included", "Licence (as stated)"], rows,
            "@{}lllp{4.2cm}rrp{5.0cm}@{}",
            "Record-level sources consolidated in release v2.0.0. Amounts stay in the original currency.",
            "tab:sources", wide=True)

STATUS_LABEL = {
    "superseded": "Superseded", "downloaded_not_consolidated": "Downloaded, no loan outcome / product mismatch",
    "downloaded_aggregate_only": "Downloaded, aggregate only", "documentation": "Documentation",
    "present_unused_origin_unrecorded": "In project, origin unrecorded",
    "not_downloaded_access_restricted": "Access refused (HTTP 403)", "not_downloaded_requires_login": "Login required",
    "not_downloaded_requires_registration": "Registration / licence required",
    "not_downloaded_external_portal": "External portal (account)", "not_downloaded_out_of_scope": "Out of scope",
    "not_public": "Not public", "requires_partnership_consent": "Partnership + consent required",
    "excluded_unverified_derivative": "Excluded: suspected derivative", "excluded_synthetic": "Excluded: synthetic",
    "excluded_unverified_provenance": "Excluded: unverifiable origin",
}
rows = []
for _, r in INV[INV["status"] != "consolidated"].iterrows():
    first = re.sub(r"\s*\[.*?\]", "", str(r["status_reason"])).strip()
    if len(first) > 190:
        first = first[:190].rsplit(" ", 1)[0].rstrip(",;:") + " ..."
    rows.append([tex_escape(r["source_name"]), tex_escape(r["country"]).replace(";", "; ") if isinstance(r["country"], str) else "--",
                 tex_escape(STATUS_LABEL.get(r["status"], r["status"])), tex_escape(first)])
write_table("tab_unavailable", ["Source", "Ctry", "Status", "Reason (abridged; full text in inventory)"], rows,
            "@{}p{3.6cm}>{\\raggedright\\arraybackslash}p{1.1cm}p{2.3cm}>{\\raggedright\\arraybackslash}p{9.6cm}@{}",
            "Sources evaluated but not consolidated, with the reason. Full text, URLs and provenance: "
            "\\texttt{dataset\\_inventory.csv}.", "tab:unavailable", wide=True, size=r"\scriptsize")

rows = []
for uc in USE_CASES:
    for s in META[uc]["sources"]:
        ex = s["source_rows_excluded"]
        grp = {"product": 0, "nonterminal": 0, "other": 0}
        for k, v in ex.items():
            if "purpose" in k or "ListingCategory" in k:
                grp["product"] += v
            elif "status" in k or "MIS_Status" in k:
                grp["nonterminal"] += v
            else:
                grp["other"] += v
        rows.append([UC_LABEL[uc], tex_escape(PLAIN[s["source_id"]]), tex_escape(s["product_fit"]),
                     fmt(s["source_raw_rows"]), fmt(grp["product"]), fmt(grp["nonterminal"]), fmt(grp["other"]),
                     fmt(s["records_included"])])
    rows.append("MID")
rows = rows[:-1]
write_table("tab_exclusions", ["Use case", "Source", "Fit", "Raw rows", "Other product", "No terminal outcome",
                               "Other", "Included"], rows, "@{}lllrrrrr@{}",
            "Record flow per source and use case. ``Raw rows'' and exclusions are for the whole source file (a source "
            "feeding several use cases is split by product). ``Other'': malformed rows, duplicates, rows superseded by "
            "a newer official file.", "tab:exclusions", wide=True)

rows = []
for uc in USE_CASES:
    s = S[uc]
    rows.append([UC_LABEL[uc], fmt(s["rows_clean"]), s["columns_clean"], len(s["sources"]), fmt(s["positives"]),
                 f"{100 * s['rate']:.2f}\\%", ", ".join(tex_escape(PLAIN[x]) for x in s["sources"])])
write_table("tab_summary", ["Use case", "Rows", "Cols", "Src", "Adverse", "Rate", "Sources"], rows,
            "@{}lrrrrrp{6.2cm}@{}", "Cleaned datasets: size, label prevalence and sources.", "tab:summary", wide=True)

# ---------------------------------------------------------------------------------------------
# Cleaning table and figure
# ---------------------------------------------------------------------------------------------
rules = list(CLEAN["rules"])
rows = []
tot_by_rule = {}
for r in rules:
    vals = [CLEAN["use_cases"][uc]["rule_counts_total"].get(r, 0) for uc in USE_CASES]
    tot_by_rule[r] = sum(vals)
    rows.append([r.split("_")[0], tex_escape(CLEAN["rules"][r])] + [fmt(int(v)) if v else "--" for v in vals])
write_table("tab_cleaning", ["Rule", "Action", "BNPL", "Car", "Home", "SME"], rows, "@{}lp{9.4cm}rrrr@{}",
            "Cleaning rules and the number of values (rows; columns for R16) affected per use case. Invalid values "
            "become missing and are flagged; nothing is imputed.", "tab:cleaning", wide=True, size=r"\scriptsize")
S["cleaning"] = {uc: CLEAN["use_cases"][uc]["rule_counts_total"] for uc in USE_CASES}
S["cleaning_rows_dropped"] = sum(CLEAN["use_cases"][uc]["rows_in"] - CLEAN["use_cases"][uc]["rows_out"]
                                 for uc in USE_CASES)

fig, ax = plt.subplots(figsize=(COL_W, 2.6))
items = [(r.split("_")[0], v) for r, v in tot_by_rule.items() if v and r != "R16_drop_empty_columns"]
items.sort(key=lambda t: t[1])
ax.barh([i[0] for i in items], [i[1] for i in items], color="#338ced", height=0.62)
ax.set_xscale("log")
ax.set_xlabel("Values affected (all use cases, log scale)")
for y, (_, v) in enumerate(items):
    ax.text(v * 1.15, y, f"{v:,}", va="center", fontsize=6.5, color=INK)
ax.set_xlim(right=max(i[1] for i in items) * 8)
ax.grid(axis="y", visible=False)
save(fig, "fig_cleaning")

# ---------------------------------------------------------------------------------------------
# Figure: composition and label prevalence with Wilson CIs
# ---------------------------------------------------------------------------------------------
fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 3.3), sharex=True)
for ax, uc in zip(axes.flat, USE_CASES):
    d = DATA[uc]
    names = srcs(d)[::-1]
    ns = [len(d[s]) for s in names]
    ax.barh([PLAIN[s] for s in names], ns, color=[COLOR[s] for s in names], height=0.6)
    ax.set_xscale("log")
    ax.set_title(UC_LABEL[uc])
    for y, n in enumerate(ns):
        ax.text(n * 1.2, y, f"{n:,}", va="center", fontsize=6.3)
    ax.set_xlim(5, 2e7)
    ax.grid(axis="y", visible=False)
for ax in axes[1]:
    ax.set_xlabel("Records (log scale)")
fig.tight_layout()
save(fig, "fig_composition")

fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 3.3), sharex=True)
S["rates"] = {}
for ax, uc in zip(axes.flat, USE_CASES):
    d = DATA[uc]
    names = srcs(d)[::-1]
    for y, s in enumerate(names):
        k, n = int(d[s]["target_default"].sum()), len(d[s])
        p, lo, hi = wilson(k, n)
        S["rates"][f"{uc}:{s}"] = {"n": n, "k": k, "rate": p, "lo": lo, "hi": hi}
        ax.plot([lo * 100, hi * 100], [y, y], color=COLOR[s], lw=2.2, solid_capstyle="round")
        ax.plot(p * 100, y, "o", ms=5, color=COLOR[s], mew=0)
        ax.text(hi * 100 + 1.5, y, f"{p * 100:.1f}%", va="center", fontsize=6.3)
    ax.set_yticks(range(len(names)), [PLAIN[s] for s in names])
    ax.set_title(UC_LABEL[uc])
    ax.set_xlim(0, 75)
    ax.set_ylim(-0.6, len(names) - 0.4)
    ax.grid(axis="y", visible=False)
for ax in axes[1]:
    ax.set_xlabel("Adverse-outcome rate, % (95% Wilson CI)")
fig.tight_layout()
save(fig, "fig_default_rates")

# chi-square heterogeneity of label prevalence across sources within a use case
rows = []
S["chi2_sources"] = {}
for uc in USE_CASES:
    d = DATA[uc]
    if len(d) < 2:
        continue
    tab = np.array([[int(v["target_default"].sum()), int(len(v) - v["target_default"].sum())] for v in d.values()])
    chi2, p, dof, _ = stats.chi2_contingency(tab)
    v = math.sqrt(chi2 / (tab.sum() * (min(tab.shape) - 1)))
    S["chi2_sources"][uc] = {"chi2": chi2, "dof": dof, "p": p, "cramers_v": v}
    rows.append([UC_LABEL[uc], len(d), fmt(chi2, 1), dof, pval(p), f"{v:.3f}"])
write_table("tab_chi2", ["Use case", "Sources", r"$\chi^2$", "df", "$p$", r"Cram\'er's $V$"], rows, "@{}lrrrrr@{}",
            "Heterogeneity of the adverse-outcome rate across sources within each use case "
            r"($\chi^2$ test of independence, source $\times$ outcome).", "tab:chi2")

# ---------------------------------------------------------------------------------------------
# Missingness of core fields by source
# ---------------------------------------------------------------------------------------------
core_show = ["loan_amount", "loan_term_months", "interest_rate_pct", "borrower_income", "origination_date",
             "region_original", "goods_price", "vehicle_asset_value", "ltv_pct", "guaranteed_amount", "naics_code"]
labels, mat = [], []
for uc in USE_CASES:
    for s, df in DATA[uc].items():
        labels.append(f"{UC_LABEL[uc]}: {PLAIN[s]}")
        mat.append([(1 - df[c].notna().mean()) if c in df else np.nan for c in core_show])
mat = np.array(mat)
fig, ax = plt.subplots(figsize=(FULL_W, 4.0))
cmap = SEQ.copy()
cmap.set_bad("#f3f3f3")
im = ax.imshow(np.ma.masked_invalid(mat), cmap=cmap, vmin=0, vmax=1, aspect="auto")
ax.set_xticks(range(len(core_show)), [c.replace("_", " ") for c in core_show], rotation=35, ha="right")
ax.set_yticks(range(len(labels)), labels)
ax.grid(False)
for i in range(mat.shape[0]):
    for j in range(mat.shape[1]):
        v = mat[i, j]
        txt = ("not provided" if np.isnan(v) else "<1" if 0 < v < 0.005 else f"{v * 100:.0f}")
        ax.text(j, i, txt, ha="center", va="center", fontsize=5.6 if np.isnan(v) else 6.3,
                color=INK2 if np.isnan(v) else ("white" if v > 0.55 else INK))
cb = fig.colorbar(im, ax=ax, fraction=0.025, pad=0.01)
cb.set_label("Share missing (cell text: %)")
save(fig, "fig_missingness")

# ---------------------------------------------------------------------------------------------
# Descriptive statistics of core numerics (original currency), per source
# ---------------------------------------------------------------------------------------------
S["desc"] = {}
for uc in USE_CASES:
    rows = []
    for s, df in DATA[uc].items():
        ccy = META[uc]["sources"][[x["source_id"] for x in META[uc]["sources"]].index(s)]["currency"]
        for c in NUM_CORE:
            if c not in df or df[c].notna().sum() == 0:
                continue
            v = df[c].dropna()
            unit = ccy.replace("UNDISCLOSED", "undiscl.") if c in ("loan_amount", "borrower_income", "goods_price",
                                                                   "vehicle_asset_value", "guaranteed_amount") else ""
            q = v.quantile([0.25, 0.5, 0.75])
            S["desc"][f"{uc}:{s}:{c}"] = {"n": int(len(v)), "mean": float(v.mean()), "sd": float(v.std()),
                                          "p25": float(q[0.25]), "median": float(q[0.5]), "p75": float(q[0.75]),
                                          "min": float(v.min()), "max": float(v.max()),
                                          "skew": float(stats.skew(v)) if len(v) > 2 else None}
            d = S["desc"][f"{uc}:{s}:{c}"]
            rows.append([tex_escape(PLAIN[s]), tex_escape(c.replace("_", " ")) + (f" ({unit})" if unit else ""),
                         fmt(d["n"]), fmt(d["mean"]), fmt(d["sd"]), fmt(d["median"]),
                         f"{fmt(d['p25'])}--{fmt(d['p75'])}", fmt(d["min"]), fmt(d["max"]),
                         f"{d['skew']:.2f}" if d["skew"] is not None else "--"])
        rows.append("MID")
    write_table(f"tab_desc_{uc}", ["Source", "Variable", "$n$", "Mean", "SD", "Median", "IQR", "Min", "Max", "Skew"],
                rows[:-1], "@{}llrrrrrrrr@{}",
                f"Descriptive statistics of the harmonised numeric fields, {UC_LABEL[uc]} (cleaned; original currency; "
                "income period as stated by the source: LendingClub annual, Prosper monthly, Home Credit not stated).",
                f"tab:desc_{uc}", wide=True, size=r"\scriptsize")

# Loan amount distributions (log10, original currency)
fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 3.5))
for ax, uc in zip(axes.flat, USE_CASES):
    d = DATA[uc]
    names = srcs(d)[::-1]
    data = [np.log10(d[s]["loan_amount"].dropna()) for s in names]
    bp = ax.boxplot(data, vert=False, widths=0.55, patch_artist=True, showfliers=False,
                    medianprops=dict(color=INK, lw=1.2), whiskerprops=dict(color=INK2, lw=0.8),
                    capprops=dict(color=INK2, lw=0.8))
    for patch, s in zip(bp["boxes"], names):
        patch.set_facecolor(COLOR[s])
        patch.set_edgecolor("white")
    ccy = {x["source_id"]: x["currency"].replace("UNDISCLOSED", "undisclosed") for x in META[uc]["sources"]}
    ax.set_yticks(range(1, len(names) + 1), [f"{PLAIN[s]} ({ccy[s]})" for s in names])
    ax.set_title(UC_LABEL[uc])
    ax.grid(axis="y", visible=False)
for ax in axes[1]:
    ax.set_xlabel(r"log$_{10}$ loan amount, original currency")
fig.tight_layout()
fig.text(0.5, -0.03, "Boxes: IQR; whiskers: 1.5 IQR; outliers not drawn. Currencies differ by row - compare shapes "
         "within a source, not levels across sources.", ha="center", fontsize=6.5, color=INK2)
save(fig, "fig_amounts")

# ---------------------------------------------------------------------------------------------
# Vintage volume and adverse rate (two separate charts: no dual axis)
# ---------------------------------------------------------------------------------------------
dated = [(uc, s) for uc in USE_CASES for s in DATA[uc] if DATA[uc][s]["year"].notna().any()]
for kind in ("volume", "rate"):
    fig, axes = plt.subplots(1, 3, figsize=(FULL_W, 2.0))
    for ax, uc in zip(axes, ["car_loan", "home_loan", "sme_lending"]):
        for s in DATA[uc]:
            df = DATA[uc][s]
            if not df["year"].notna().any():
                continue
            g = df.groupby("year")["target_default"].agg(["size", "mean"])
            if kind == "rate":
                g = g[g["size"] >= 100]
                y = g["mean"] * 100
            else:
                y = g["size"]
            if len(g) < 2:
                continue
            ax.plot(g.index, y, color=COLOR[s], marker="o", ms=2.5, label=PLAIN[s])
        ax.set_title(UC_LABEL[uc])
        ax.xaxis.set_major_locator(matplotlib.ticker.MaxNLocator(integer=True, nbins=5))
        if kind == "volume":
            ax.set_yscale("log")
    legend_below(fig, axes)
    axes[0].set_ylabel("Loans with terminal outcome (log)" if kind == "volume" else "Adverse rate, % (cohorts n>=100)")
    axes[1].set_xlabel("Origination / approval year")
    save(fig, f"fig_vintage_{kind}")

# SBA cohort completeness, recomputed from the raw FOIA files
fig, ax = plt.subplots(figsize=(COL_W, 2.1))
S["sba_cohorts"] = {}
for sid, pattern in (("sba_foia_7a", "FOIA_7a_*.csv"), ("sba_foia_504", "FOIA_504_*.csv")):
    import glob
    frames = [pd.read_csv(f, usecols=["ApprovalFY", "LoanStatus"], dtype=str) for f in
              sorted(glob.glob(os.path.join(RAW, sid, pattern)))]
    d = pd.concat(frames)
    st = d["LoanStatus"].str.strip()
    d = d[~st.isin(["CANCLD", "COMMIT", "NOT FUNDED"])]
    st = d["LoanStatus"].str.strip()
    d = d.assign(term=st.isin(["P I F", "PIF", "CHGOFF"]), fy=pd.to_numeric(d["ApprovalFY"]))
    g = d.groupby("fy")["term"].mean() * 100
    S["sba_cohorts"][sid] = {int(k): float(v) for k, v in g.items()}
    ax.plot(g.index, g.values, color=COLOR[sid], marker="o", ms=2.5, label=PLAIN[sid])
ax.set_ylabel("Disbursed loans with an\nobserved outcome (%)")
ax.set_xlabel("Approval fiscal year")
ax.set_ylim(0, 102)
ax.legend(frameon=False, loc="lower left")
save(fig, "fig_sba_censoring")

# ---------------------------------------------------------------------------------------------
# Adverse rate by interest-rate decile (within source)
# ---------------------------------------------------------------------------------------------
fig, axes = plt.subplots(1, 3, figsize=(FULL_W, 1.9), sharey=True)
S["rate_deciles"] = {}
for ax, uc in zip(axes, ["car_loan", "home_loan", "sme_lending"]):
    for s, df in DATA[uc].items():
        if "interest_rate_pct" not in df:
            continue
        v = df[["interest_rate_pct", "target_default"]].dropna()
        if len(v) < 1000:
            continue
        q = pd.qcut(v["interest_rate_pct"].rank(method="first"), 10, labels=False) + 1
        g = v.groupby(q)["target_default"].mean() * 100
        S["rate_deciles"][f"{uc}:{s}"] = g.round(2).tolist()
        ax.plot(g.index, g.values, color=COLOR[s], marker="o", ms=2.5, label=PLAIN[s])
    ax.set_title(UC_LABEL[uc])
    ax.set_xticks(range(1, 11))
legend_below(fig, axes)
axes[0].set_ylabel("Adverse rate (%)")
axes[1].set_xlabel("Interest-rate decile within source (1 = lowest)")
save(fig, "fig_rate_deciles")

# ---------------------------------------------------------------------------------------------
# Source-specific drivers (2x2)
# ---------------------------------------------------------------------------------------------
fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 4.2))
lt = DATA["car_loan"]["lt_vehicle_loan"]
band = lt["lt__PERFORM_CNS.SCORE.DESCRIPTION"].fillna("")
band = np.where(band.str.startswith("No Bureau"), "No history",
                np.where(band.str.startswith("Not Scored"), "Not scored", band.str[0]))
g = lt.assign(b=band).groupby("b")["target_default"].agg(["mean", "size"])
order = [c for c in list("ABCDEFGHIJKLM") + ["Not scored", "No history"] if c in g.index]
g = g.loc[order]
ax = axes[0, 0]
ax.bar(range(len(g)), g["mean"] * 100, color=COLOR["lt_vehicle_loan"], width=0.7)
ax.set_xticks(range(len(g)), [o if len(o) == 1 else {"Not scored": "NS", "No history": "NH"}[o] for o in order],
              fontsize=6.5)
ax.set_xlabel("Bureau band (NS = not scored, NH = no bureau history)")
ax.set_title("(a) L&T: first-EMI default by bureau risk band (A = lowest risk)")
ax.set_ylabel("Adverse rate (%)")
ax.grid(axis="x", visible=False)
S["lt_bureau_band"] = (g["mean"] * 100).round(2).to_dict()

ax = axes[0, 1]
b = pd.cut(lt["ltv_pct"], [0, 50, 60, 70, 75, 80, 85, 90, 100])
g = lt.groupby(b, observed=True)["target_default"].agg(["mean", "size"])
ax.bar(range(len(g)), g["mean"] * 100, color=COLOR["lt_vehicle_loan"], width=0.7)
ax.set_xticks(range(len(g)), [f"{int(i.left)}-{int(i.right)}" for i in g.index], fontsize=6)
ax.set_title("(b) L&T: first-EMI default by loan-to-value (%)")
ax.grid(axis="x", visible=False)
S["lt_ltv_bins"] = {str(k): round(v * 100, 2) for k, v in g["mean"].items()}

ax = axes[1, 0]
hc = DATA["bnpl"]["home_credit"]
for col, ls in (("hc__EXT_SOURCE_2", "-"), ("hc__EXT_SOURCE_3", "--")):
    v = hc[[col, "target_default"]].dropna()
    q = pd.qcut(v[col].rank(method="first"), 10, labels=False) + 1
    g = v.groupby(q)["target_default"].mean() * 100
    ax.plot(g.index, g.values, color=COLOR["home_credit"], ls=ls, marker="o", ms=2.5,
            label=col.replace("hc__", ""))
    S[f"hc_{col}_deciles"] = g.round(2).tolist()
ax.set_xticks(range(1, 11))
ax.set_xlabel("Decile of external score (1 = lowest)")
ax.set_ylabel("Adverse rate (%)")
ax.set_title("(c) Home Credit: payment difficulty by external score")
ax.legend(frameon=False, fontsize=6.5)

ax = axes[1, 1]
sba = DATA["sme_lending"]["sba_foia_7a"]
sec = sba["naics_code"].astype(str).str[:2]
NAICS = {"11": "Agriculture", "21": "Mining", "22": "Utilities", "23": "Construction", "31": "Manufacturing",
         "32": "Manufacturing", "33": "Manufacturing", "42": "Wholesale", "44": "Retail", "45": "Retail",
         "48": "Transport", "49": "Transport", "51": "Information", "52": "Finance", "53": "Real estate",
         "54": "Prof. services", "56": "Admin./support", "61": "Education", "62": "Health care",
         "71": "Arts/recreation", "72": "Accommodation/food", "81": "Other services"}
CODES = {}
for k, v in NAICS.items():
    CODES.setdefault(v, []).append(k)
secname = sec.map(lambda c: f"{NAICS[c]} ({'-'.join(CODES[NAICS[c]])})" if c in NAICS else None)
g = sba.assign(sec=secname).dropna(subset=["sec"]).groupby("sec")["target_default"].agg(["mean", "size"])
g = g[g["size"] >= 5000].sort_values("mean")
ax.barh(range(len(g)), g["mean"] * 100, color=COLOR["sba_foia_7a"], height=0.65)
ax.set_yticks(range(len(g)), list(g.index), fontsize=6)
ax.set_xlabel("Charge-off rate (%)")
ax.set_title("(d) SBA 7(a) FOIA: charge-off by NAICS sector (n>=5,000)")
ax.grid(axis="y", visible=False)
S["sba_naics"] = (g["mean"] * 100).round(2).to_dict()
fig.tight_layout()
save(fig, "fig_drivers")

# ---------------------------------------------------------------------------------------------
# Leakage evidence: SBA term
# ---------------------------------------------------------------------------------------------
fig, ax = plt.subplots(figsize=(COL_W, 2.0))
S["term_leakage"] = {}
width = 0.38
bins = [-1, 0, 60, 120, 180, 240, 1000]
labels = ["0 (set\nmissing)", "1-60", "61-120", "121-180", "181-240", ">240"]
for i, sid in enumerate(["sba_national", "sba_foia_7a"]):
    df = DATA["sme_lending"][sid]
    term = df["loan_term_months"].where(df["dq_term_nonpositive"] == 0, 0)
    g = df.assign(t=pd.cut(term, bins, labels=labels)).groupby("t", observed=False)["target_default"].agg(["mean", "size"])
    S["term_leakage"][sid] = {str(k): {"rate": float(r["mean"]) if r["size"] else None, "n": int(r["size"])}
                              for k, r in g.iterrows()}
    ax.bar(np.arange(len(g)) + (i - 0.5) * width, g["mean"].fillna(0) * 100, width=width - 0.04,
           color=COLOR[sid], label=PLAIN[sid])
ax.set_xticks(range(len(labels)), labels, fontsize=6.3)
ax.set_xlabel("Recorded term (months)")
ax.set_ylabel("Charge-off rate (%)")
ax.legend(frameon=False)
ax.grid(axis="x", visible=False)
save(fig, "fig_term_leakage")

# ---------------------------------------------------------------------------------------------
# Univariate association: AUC of every numeric field, within source; Mann-Whitney tests
# ---------------------------------------------------------------------------------------------
SKIP = {"target_default", "year", "is_pakistan", "record_uid", "source_record_id"} | {f for f in
        ["dq_income_nonpositive", "dq_term_nonpositive", "dq_rate_nonpositive", "dq_hc_days_employed_sentinel",
         "dq_lt_no_bureau_score", "dq_possible_duplicate"]}
S["auc"] = {}
for uc in USE_CASES:
    for s, df in DATA[uc].items():
        y = df["target_default"]
        if y.nunique() < 2 or len(df) < 200:
            continue
        res = []
        for c in df.columns:
            if c in SKIP or is_code(c) or not pd.api.types.is_float_dtype(df[c]):
                continue
            m = df[c].notna()
            if m.sum() < max(200, 0.05 * len(df)) or df.loc[m, c].nunique() < 2 or y[m].nunique() < 2:
                continue
            a = roc_auc_score(y[m], df.loc[m, c])
            res.append((c, a, float(m.mean())))
        S["auc"][f"{uc}:{s}"] = sorted(res, key=lambda t: -abs(t[1] - 0.5))

panels = [("bnpl", "home_credit"), ("car_loan", "lt_vehicle_loan"), ("home_loan", "lending_club_2007_2018"),
          ("sme_lending", "sba_foia_7a")]
fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 4.6))
for ax, (uc, s) in zip(axes.flat, panels):
    top = S["auc"][f"{uc}:{s}"][:10][::-1]
    vals = [a - 0.5 for _, a, _ in top]
    ax.barh(range(len(top)), vals, color=COLOR[s], height=0.62)
    ax.axvline(0, color=INK2, lw=0.8)
    ax.set_yticks(range(len(top)), [re.sub(r"^\w+__", "", c)[:28] for c, _, _ in top], fontsize=6)
    ax.set_title(f"{PLAIN[s]} ({UC_LABEL[uc]})")
    ax.set_xlim(-0.3, 0.3)
    ax.grid(axis="y", visible=False)
    for y_, (c, a, cov) in enumerate(top):
        inside = abs(a - 0.5) > 0.2
        xpos = (a - 0.5) + (0.01 if a >= 0.5 else -0.01) * (-1 if inside else 1)
        ha = ("right" if a >= 0.5 else "left") if inside else ("left" if a >= 0.5 else "right")
        ax.text(xpos, y_, f"{a:.3f}", va="center", ha=ha, fontsize=5.8, color="white" if inside else INK)
for ax in axes[1]:
    ax.set_xlabel("AUC - 0.5 (positive: higher value, more adverse)")
fig.tight_layout()
save(fig, "fig_univariate_auc")

rows = []
S["mwu"] = {}
for uc in USE_CASES:
    for s, df in DATA[uc].items():
        y = df["target_default"]
        for c in ("loan_amount", "loan_term_months", "interest_rate_pct", "borrower_income", "ltv_pct"):
            if c not in df or df[c].notna().sum() < 50:
                continue
            m = df[c].notna()
            a, b = df.loc[m & (y == 1), c], df.loc[m & (y == 0), c]
            if len(a) < 10 or len(b) < 10:
                continue
            u, p = stats.mannwhitneyu(a, b, alternative="two-sided", method="asymptotic")
            r = 2 * u / (len(a) * len(b)) - 1
            S["mwu"][f"{uc}:{s}:{c}"] = {"U": float(u), "p": float(p), "r_rb": float(r), "n1": int(len(a)),
                                         "n0": int(len(b)), "median1": float(a.median()), "median0": float(b.median())}
            rows.append([UC_LABEL[uc], tex_escape(PLAIN[s]), tex_escape(c.replace("_", " ")), fmt(int(len(a))),
                         fmt(int(len(b))), fmt(float(a.median())), fmt(float(b.median())), f"{r:+.3f}", pval(p)])
write_table("tab_mwu", ["Use case", "Source", "Variable", "$n_1$", "$n_0$", "Median$_1$", "Median$_0$",
                        "$r_{rb}$", "$p$"], rows, "@{}lllrrrrrr@{}",
            "Adverse (1) vs repaid (0) loans within each source: two-sided Mann--Whitney $U$ tests with rank-biserial "
            "correlation $r_{rb}=2U/(n_1n_0)-1$ (equal to $2\\,\\mathrm{AUC}-1$). With large $n$, read effect sizes, "
            "not $p$-values.", "tab:mwu", wide=True, size=r"\scriptsize")

# Spearman correlation heatmaps of key numerics per main source
fig, axes = plt.subplots(2, 2, figsize=(FULL_W, 6.0))
S["spearman"] = {}
for ax, (uc, s) in zip(axes.flat, panels):
    df = DATA[uc][s]
    top = [c for c, _, _ in S["auc"][f"{uc}:{s}"][:7]]
    cols = list(dict.fromkeys([c for c in ["loan_amount", "interest_rate_pct", "loan_term_months"] if c in df
                               and df[c].notna().mean() > 0.5] + top))[:8]
    cm = df[cols].corr(method="spearman")
    S["spearman"][f"{uc}:{s}"] = cm.round(3).to_dict()
    ax.imshow(cm.values, cmap=DIV, vmin=-1, vmax=1)
    short = [re.sub(r"^\w+__", "", c)[:20] for c in cols]
    ax.set_xticks(range(len(cols)), short, rotation=40, ha="right", fontsize=6)
    ax.set_yticks(range(len(cols)), short, fontsize=6)
    ax.grid(False)
    ax.set_title(f"{PLAIN[s]} ({UC_LABEL[uc]})", fontsize=8)
    for i in range(len(cols)):
        for j in range(len(cols)):
            v = cm.values[i, j]
            ax.text(j, i, f"{v:.2f}", ha="center", va="center", fontsize=5.8,
                    color="white" if abs(v) > 0.6 else INK)
fig.tight_layout()
sm = matplotlib.cm.ScalarMappable(cmap=DIV, norm=matplotlib.colors.Normalize(-1, 1))
fig.colorbar(sm, ax=axes, fraction=0.02, pad=0.02, label=r"Spearman $\rho$")
save(fig, "fig_correlation")

# ---------------------------------------------------------------------------------------------
# Pakistani context: SBP consumer financing outstanding by type (aggregate, PKR)
# ---------------------------------------------------------------------------------------------
x = pd.read_excel(os.path.join(RAW, "sbp_aggregate_statistics", "CreditLoans-arch.xls"),
                  sheet_name="Archive ISIC 4", header=None)
x = x.astype(object).where(x.notna(), "")
hdr_row = int(x.index[x.iloc[:, 1].astype(str).str.strip() == "Description"][0])
start = int(x.index[x.iloc[:, 1].astype(str).str.contains("B. Consumer Financing")][0])
types = {}
for i in range(start + 1, start + 6):
    types[re.sub(r"^\d\)\s*", "", str(x.iloc[i, 1]).strip())] = x.iloc[i, 2:]
dates = []
for v in x.iloc[hdr_row, 2:]:
    d = pd.to_datetime(v, errors="coerce") if not isinstance(v, str) else pd.to_datetime(v, format="%b-%y", errors="coerce")
    dates.append(d)
pk = pd.DataFrame({k: pd.to_numeric(pd.Series(list(v)), errors="coerce").values for k, v in types.items()},
                  index=pd.DatetimeIndex(dates)).dropna(how="all")
pk = pk[pk.index.notna()] / 1000  # million PKR -> billion PKR
S["pk_consumer"] = {"first": str(pk.index.min().date()), "last": str(pk.index.max().date()),
                    "latest_bn": pk.iloc[-1].round(1).to_dict(), "first_bn": pk.iloc[0].round(1).to_dict(),
                    "total_latest_bn": float(pk.iloc[-1].sum())}
fig, ax = plt.subplots(figsize=(COL_W, 2.3))
pk_colors = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]
names = {"For house building": "House building", "For transport i.e. purchase of car etc": "Auto (transport)",
         "Credit cards": "Credit cards", "Consumers durable": "Consumer durables", "Personal loans": "Personal loans"}
last_y = []
for (k, col), c in zip(pk.items(), pk_colors):
    ax.plot(pk.index, col, color=c, lw=1.6)
    ax.plot(pk.index[-1:], col.iloc[-1:], "o", ms=3.5, mfc="white", mec=c, mew=1.2)
    last_y.append((col.iloc[-1], names.get(k, k), c))
last_y.sort()
placed = []
for v, n, c in last_y:  # de-overlap end labels
    y = v if not placed or v - placed[-1] > 30 else placed[-1] + 30
    placed.append(y)
    ax.text(pk.index[-1] + pd.Timedelta(days=75), y, n, fontsize=6.3, va="center", color=INK)
ax.set_ylabel("Outstanding, PKR billion")
ax.set_xlim(right=pk.index[-1] + pd.Timedelta(days=620))
ax.set_title("SBP: consumer financing by type (aggregate)")
ax.text(0.01, 0.97, f"Open marker: {pk.index[-1]:%b %Y}, provisional", transform=ax.transAxes, fontsize=6.3,
        color=INK2, va="top")
save(fig, "fig_pk_consumer_finance")
rows = [[tex_escape(names.get(k, k)), fmt(float(pk[k].iloc[0]), 1), fmt(float(pk[k].iloc[-1]), 1),
         f"{100 * pk[k].iloc[-1] / pk.iloc[-1].sum():.1f}\\%"] for k in pk.columns]
rows.append([r"\textbf{Total}", fmt(float(pk.iloc[0].sum()), 1), fmt(float(pk.iloc[-1].sum()), 1), "100\\%"])
write_table("tab_pk_consumer", ["Type", f"{pk.index[0]:%b %Y}", f"{pk.index[-1]:%b %Y}", "Share"], rows,
            "@{}lrrr@{}", "Pakistani consumer financing outstanding by type, PKR billion (SBP, \\emph{Credit/Loans "
            "Classified by Borrowers}, aggregate; the last month is flagged provisional in the source). Context only: not "
            "record-level and not part of any dataset file.",
            "tab:pk")

# ---------------------------------------------------------------------------------------------
# Macros and stats
# ---------------------------------------------------------------------------------------------
def macro(name, val):
    return rf"\newcommand{{\{name}}}{{{val}}}"


M = [macro("invSources", S["inventory_sources"]), macro("consSources", S["consolidated_sources"]),
     macro("rowsTotal", f"{S['rows_total_clean']:,}"), macro("rowsTotalCons", f"{S['rows_total_consolidated']:,}"),
     macro("rowsDropped", f"{S['cleaning_rows_dropped']:,}"), macro("rawScreened", f"{S['raw_rows_screened']:,}")]
for uc, tag in zip(USE_CASES, ["Bnpl", "Car", "Home", "Sme"]):
    M += [macro(f"rows{tag}", f"{S[uc]['rows_clean']:,}"), macro(f"rate{tag}", f"{100 * S[uc]['rate']:.2f}"),
          macro(f"pos{tag}", f"{S[uc]['positives']:,}"), macro(f"cols{tag}", S[uc]["columns_clean"])]
for k, v in S["inventory_by_status"].items():
    M.append(macro("st" + "".join(w.capitalize() for w in k.split("_")), v))
t = S["term_leakage"]
ZERO = labels[0]
M += [macro("termZeroNat", "%.1f" % (100 * t["sba_national"][ZERO]["rate"])),
      macro("termZeroFoia", "%.1f" % (100 * t["sba_foia_7a"][ZERO]["rate"])),
      macro("pkLast", pd.Timestamp(S["pk_consumer"]["last"]).strftime("%B %Y")),
      macro("pkFirst", pd.Timestamp(S["pk_consumer"]["first"]).strftime("%B %Y")),
      macro("pkTotal", f"{S['pk_consumer']['total_latest_bn']:,.0f}"),
      macro("sbaCohortTwentyFour", f"{S['sba_cohorts']['sba_foia_7a'].get(2024, float('nan')):.1f}"),
      macro("sbaCohortTwentyTen", f"{S['sba_cohorts']['sba_foia_7a'].get(2010, float('nan')):.1f}"),
      macro("hcSentinel", f"{CLEAN['use_cases']['bnpl']['rule_counts_total'].get('R07_hc_days_employed_sentinel', 0):,}"),
      macro("ltNoScore", f"{CLEAN['use_cases']['car_loan']['rule_counts_total'].get('R09_lt_bureau_not_scored', 0):,}")]
for key, tag in [("bnpl:home_credit", "Hc"), ("car_loan:lt_vehicle_loan", "Lt"), ("home_loan:lending_club_2007_2018", "LcHome"),
                 ("sme_lending:sba_foia_7a", "Sba")]:
    c, a, _ = S["auc"][key][0]
    M += [macro(f"topFeat{tag}", tex_escape(re.sub(r"^\w+__", "", c))), macro(f"topAuc{tag}", f"{a:.3f}")]
open(os.path.join(REP, "macros.tex"), "w", encoding="utf8").write("\n".join(M) + "\n")
json.dump(S, open(os.path.join(REP, "stats.json"), "w", encoding="utf8"), indent=1, default=str)
print("[done] eda", flush=True)


# ---------------------------------------------------------------------------------------------
# Provenance table (one row per source used: files, bytes, retrieval, SHA-256 of the main file)
# ---------------------------------------------------------------------------------------------
PROV = os.path.join(os.path.dirname(RAW), "provenance")
VAL = json.load(open(os.path.join(BASE, "validation_report.json"), encoding="utf8"))
rows = []
for sid in ORDER + ["sbp_aggregate_statistics", "source_data_dictionaries"]:
    p = os.path.join(PROV, f"{sid}.json")
    j = json.load(open(p, encoding="utf8"))
    files = j.get("files", [])
    nbytes = sum(int(f.get("bytes") or 0) for f in files)
    main = max(files, key=lambda f: int(f.get("bytes") or 0))
    ts = sorted(str(f.get("retrieved_at_utc") or f.get("file_mtime_utc") or "")[:10] for f in files)
    ts = [t for t in ts if t]
    host = re.sub(r"^https?://([^/]+)/.*$", r"\1", str(main.get("url") or j.get("mirror_url") or j.get("landing_page")
                                                       or j.get("original_url") or ""))
    name = PLAIN[sid] if sid in PLAIN else {"sbp_aggregate_statistics": "SBP aggregates",
                                            "source_data_dictionaries": "Data dictionaries"}[sid]
    rows.append([tex_escape(name), tex_escape(host), len(files), f"{nbytes / 2**20:,.1f}",
                 (ts[0] if ts and ts[0] == ts[-1] else f"{ts[0]}--{ts[-1]}" if ts else "--"),
                 r"\texttt{" + str(main.get("sha256", ""))[:16] + "}"])
write_table("tab_provenance", ["Source", "Host of main file", "Files", "MiB", "Retrieved / file date (UTC)",
                               "SHA-256 of largest file (prefix)"], rows, "@{}llrrll@{}",
            "Provenance of the raw files used (full URLs, per-file hashes and HTTP metadata in "
            "\\texttt{data/external/provenance/}). Files present before this work carry their file date; their "
            "download time was not recorded.", "tab:provenance", wide=True, size=r"\scriptsize")
open(os.path.join(REP, "macros.tex"), "a", encoding="utf8").write(
    "\n".join([macro("valChecks", VAL["checks"]), macro("valPassed", VAL["passed"]), macro("valFailed", VAL["failed"]),
               macro("provFiles", sum(1 for _ in glob.glob(os.path.join(PROV, "*.json"))))]) + "\n")
print("[done] provenance", flush=True)
