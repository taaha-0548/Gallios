"""
EDA + LaTeX assets for the Gallios dataset report (IEEE format).

Writes into docs/dataset_report/:
  figures/*.pdf   vector figures
  tables/*.tex    LaTeX tables (booktabs / longtable)
  stats.json      every number quoted in the report text

Usage: python -I eda_report.py <raw_dir> <final_dir> <report_dir>
"""
import json
import os
import sys

import matplotlib
import numpy as np
import pandas as pd

matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.colors import LinearSegmentedColormap
from scipy.stats import ks_2samp
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import train_test_split
from xgboost import XGBClassifier

RAW, FINAL, REPORT = (os.path.abspath(p) for p in sys.argv[1:4])
sys.argv = [sys.argv[0], RAW, FINAL]  # build module reads argv on import
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_gallios_datasets as B  # noqa: E402
from column_spec import CATEGORY_LABEL, META, SPEC  # noqa: E402

FIG, TAB = os.path.join(REPORT, "figures"), os.path.join(REPORT, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)

# ---------------------------------------------------------------- style (validated palette)
SLOT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"]
CAT_COLOR = dict(zip("RTPFD", SLOT))
UC = ["bnpl", "car_loan", "home_loan", "sme_lending"]
UC_NAME = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME"}
UC_COLOR = dict(zip(UC, SLOT[:4]))
REF = "#666666"                  # neutral reference (HIES population)
TXT, TXT2, GRID = "#191919", "#666666", "#e6e6e6"
SEQ = LinearSegmentedColormap.from_list("seq", ["#cce3fd", "#84b9f3", "#338ced", "#1b64be", "#0e3d7e"])
DIV = LinearSegmentedColormap.from_list("div", ["#1757ac", "#84b9f3", "#efefef", "#f39a9a", "#c42f30"])
COL_W, FULL_W = 3.5, 7.16

plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "DejaVu Serif"], "font.size": 7.5,
    "axes.titlesize": 8, "axes.labelsize": 7.5, "xtick.labelsize": 6.5, "ytick.labelsize": 6.5,
    "legend.fontsize": 6.5, "axes.edgecolor": TXT2, "axes.labelcolor": TXT, "xtick.color": TXT2,
    "ytick.color": TXT2, "text.color": TXT, "axes.spines.top": False, "axes.spines.right": False,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.5, "axes.axisbelow": True,
    "legend.frameon": False, "pdf.fonttype": 42, "savefig.bbox": "tight", "savefig.pad_inches": 0.02,
})
STATS = {}


def save(fig, name):
    fig.savefig(os.path.join(FIG, name + ".pdf"))
    fig.savefig(os.path.join(FIG, name + ".png"), dpi=200)
    plt.close(fig)
    print("  fig", name)


def tex(s):
    s = str(s)
    for a, b in [("\\", "\\textbackslash{}"), ("&", "\\&"), ("%", "\\%"), ("_", "\\_"), ("#", "\\#")]:
        s = s.replace(a, b)
    return s


def colname(c):
    return "\\texttt{" + tex(c).replace("\\_", "\\_\\allowbreak{}") + "}"


def fmt(x, d=2):
    if pd.isna(x):
        return "--"
    ax = abs(x)
    if ax >= 1e6:
        return f"{x/1e6:,.2f}M"
    if ax >= 1000:
        return f"{x:,.0f}"
    if ax >= 100:
        return f"{x:,.1f}"
    return f"{x:,.{d}f}"


def write(name, body):
    with open(os.path.join(TAB, name + ".tex"), "w", encoding="utf-8") as f:
        f.write(body)
    print("  tab", name)


def feature_cols(df):
    return [c for c in df.columns if "__" in c and not c.endswith("provenance")]


# ---------------------------------------------------------------- load
print("[load] use-case datasets")
DATA = {uc: pd.read_csv(os.path.join(FINAL, f"gallios_{uc}_dataset.csv"), low_memory=False) for uc in UC}
for uc in UC:
    missing = set(feature_cols(DATA[uc])) - set(SPEC[uc])
    extra = set(SPEC[uc]) - set(feature_cols(DATA[uc]))
    assert not missing and not extra, (uc, missing, extra)
HH = B.donor_pk_households()
ENT = B.donor_pk_enterprises()
ECOM = B._pk_ecom()
CUST, VEND = B.donor_pk_ecommerce(ECOM)

# ---------------------------------------------------------------- calibration constants
hc_app = B.read_parquet_dir("application_train_dated")
hc_raw_mi = (hc_app["AMT_INCOME_TOTAL"] / 12).median()
lc = B.load_lending_club()
lc_home = lc[lc["purpose"].isin(["house", "home_improvement"])]
lc_raw_mi = (lc_home["annual_inc"] / 12).median()
hies_med = HH["monthly_income"].median()
STATS.update({
    "hies_households": int(len(HH)), "hies_enterprises": int(len(ENT)),
    "hies_median_monthly_income": round(hies_med),
    "hies_weighted_median_monthly_income": round(float(np.interp(0.5, B.pct(HH["monthly_income"], HH["weight"])[np.argsort(HH["monthly_income"].to_numpy())], np.sort(HH["monthly_income"].to_numpy())))),
    "k_hc": hies_med / hc_raw_mi, "k_lc": hies_med / lc_raw_mi,
    "hc_raw_median_monthly_income": round(hc_raw_mi), "lc_raw_median_monthly_income": round(lc_raw_mi, 1),
    "ecom_order_lines": int(len(ECOM)), "ecom_customers": int(len(CUST)), "ecom_vendors": int(len(VEND)),
    "lc_small_business_donors": int((lc["purpose"] == "small_business").sum()),
})

# ---------------------------------------------------------------- per-use-case summaries
print("[stats] summaries")
summary = []
for uc in UC:
    df = DATA[uc]
    feats = feature_cols(df)
    cats = pd.Series({c: SPEC[uc][c][0] for c in feats})
    row = {"use_case": uc, "rows": len(df), "columns": df.shape[1], "features": len(feats),
           "default_rate": df["target_default"].mean(), "positives": int(df["target_default"].sum())}
    row.update({f"n_{k}": int((cats == k).sum()) for k in "RTPFD"})
    row["pk_share"] = row["n_P"] / len(feats)
    summary.append(row)
SUM = pd.DataFrame(summary).set_index("use_case")
STATS["summary"] = SUM.round(4).reset_index().to_dict("records")

# ---------------------------------------------------------------- figure: provenance composition
fig, ax = plt.subplots(figsize=(COL_W, 1.55))
left = np.zeros(len(UC))
for k in "RTPFD":
    vals = SUM.loc[UC, f"n_{k}"].to_numpy()
    ax.barh([UC_NAME[u] for u in UC], vals, left=left, color=CAT_COLOR[k], edgecolor="white",
            linewidth=1.0, height=0.62, label=CATEGORY_LABEL[k])
    for i, v in enumerate(vals):
        if v >= 3:
            ax.text(left[i] + v / 2, i, str(v), ha="center", va="center", fontsize=6, color="white" if k in "RD" else TXT)
    left += vals
ax.invert_yaxis()
ax.set_xlabel("Number of feature columns")
ax.grid(axis="y", visible=False)
ax.legend(ncol=3, loc="lower left", bbox_to_anchor=(-0.02, 1.0), handlelength=1, columnspacing=0.8)
save(fig, "fig_provenance_composition")

# ---------------------------------------------------------------- figure: class balance
fig, ax = plt.subplots(figsize=(COL_W, 1.5))
rates = SUM.loc[UC, "default_rate"] * 100
ax.bar([UC_NAME[u] for u in UC], rates, color=SLOT[0], width=0.55)
for i, u in enumerate(UC):
    ax.text(i, rates.iloc[i] + 0.4, f"{rates.iloc[i]:.1f}%\n(n={SUM.loc[u, 'rows']:,})", ha="center", va="bottom", fontsize=6)
ax.set_ylabel("Default rate (%)")
ax.set_ylim(0, rates.max() * 1.45)
ax.grid(axis="x", visible=False)
save(fig, "fig_class_balance")

# ---------------------------------------------------------------- figure: missingness by domain
DOMS = ["banking", "bureau", "telco", "wallet", "fbr", "utility", "investment", "ecommerce", "pk_context", "derived"]
miss = pd.DataFrame(index=DOMS, columns=UC, dtype=float)
for uc in UC:
    df = DATA[uc]
    for d in DOMS:
        cols = [c for c in feature_cols(df) if c.split("__")[0] == d]
        if cols:
            miss.loc[d, uc] = df[cols].isna().mean().mean() * 100
fig, ax = plt.subplots(figsize=(COL_W, 2.3))
im = ax.imshow(miss.to_numpy(float), cmap=SEQ, vmin=0, vmax=100, aspect="auto")
for i in range(len(DOMS)):
    for j in range(len(UC)):
        v = miss.iloc[i, j]
        ax.text(j, i, "n/a" if pd.isna(v) else f"{v:.1f}", ha="center", va="center", fontsize=6,
                color=TXT2 if pd.isna(v) else ("white" if v > 55 else TXT))
ax.set_xticks(range(len(UC)), [UC_NAME[u] for u in UC])
ax.set_yticks(range(len(DOMS)), DOMS)
ax.grid(False)
for s in ax.spines.values():
    s.set_visible(False)
cb = fig.colorbar(im, ax=ax, fraction=0.05, pad=0.02)
cb.set_label("Mean missing (%)")
cb.outline.set_visible(False)
save(fig, "fig_missingness")
STATS["missing_by_domain"] = miss.round(2).to_dict()

# ---------------------------------------------------------------- figure: income calibration (PKR)
fig, ax = plt.subplots(figsize=(COL_W, 1.8))
bins = np.linspace(3.0, 6.5, 60)
w = HH["weight"] / HH["weight"].sum()
ax.hist(np.log10(HH["monthly_income"]), bins=bins, weights=w, histtype="step", color=REF, lw=1.6, label="PBS HIES 2024-25 (weighted)")
for uc in ["bnpl", "home_loan"]:
    x = np.log10(DATA[uc]["banking__monthly_income"].dropna().clip(lower=1))
    ax.hist(x, bins=bins, weights=np.ones(len(x)) / len(x), histtype="step", color=UC_COLOR[uc], lw=1.6,
            label=f"{UC_NAME[uc]} (calibrated)")
ax.axvline(np.log10(hies_med), color=TXT2, lw=0.8, ls="--")
ax.text(np.log10(hies_med) + 0.04, ax.get_ylim()[1] * 0.92, f"median PKR {hies_med:,.0f}", fontsize=6, color=TXT2)
ax.set_xticks([3, 4, 5, 6], ["1k", "10k", "100k", "1M"])
ax.set_xlabel("Monthly income (PKR, log scale)")
ax.set_ylabel("Share of records")
ax.legend(loc="upper left")
save(fig, "fig_income_calibration")

# ---------------------------------------------------------------- figure: province distribution
provs = ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan"]
hh_prov = HH.assign(p=HH["province"].map(B.PROVINCE)).groupby("p")["weight"].sum()
shares = {"HIES (weighted)": (hh_prov / hh_prov.sum()).reindex(provs)}
for uc in UC:
    shares[UC_NAME[uc]] = DATA[uc]["pk_context__province"].value_counts(normalize=True).reindex(provs)
shares = pd.DataFrame(shares) * 100
fig, ax = plt.subplots(figsize=(COL_W, 1.8))
n = shares.shape[1]
wbar = 0.16
cols = [REF] + [UC_COLOR[u] for u in UC]
for j, c in enumerate(shares.columns):
    ax.bar(np.arange(len(provs)) + (j - (n - 1) / 2) * wbar, shares[c], width=wbar * 0.9, color=cols[j], label=c)
ax.set_xticks(range(len(provs)), ["Punjab", "Sindh", "KP", "Balochistan"])
ax.set_ylabel("Share of records (%)")
ax.grid(axis="x", visible=False)
ax.legend(ncol=3, loc="upper right")
save(fig, "fig_province")
STATS["province_shares"] = shares.round(2).to_dict()

# ---------------------------------------------------------------- figure: Pakistani utility bills
home = DATA["home_loan"]
fig, axs = plt.subplots(1, 2, figsize=(FULL_W, 1.9), gridspec_kw={"width_ratios": [1.3, 1]})
bill_cols = [("utility__electricity_bill_monthly", "Electricity"), ("utility__gas_bill_monthly", "Gas"),
             ("utility__water_bill_monthly", "Water")]
data = [home.loc[home[c] > 0, c] for c, _ in bill_cols]
bp = axs[0].boxplot(data, vert=False, widths=0.5, showfliers=False, patch_artist=True,
                    medianprops={"color": TXT, "lw": 1})
for p in bp["boxes"]:
    p.set_facecolor("#b6d5f8")
    p.set_edgecolor(SLOT[0])
axs[0].set_xscale("log")
axs[0].set_yticks([1, 2, 3], [f"{n}\n(n={len(d):,})" for (_, n), d in zip(bill_cols, data)])
for i, d in enumerate(data):
    axs[0].text(d.median(), i + 1.32, f"median {d.median():,.0f}", fontsize=6, ha="center", color=TXT2)
axs[0].set_xlabel("Monthly bill (PKR, log scale), home-loan applicants")
axs[0].set_title("(a) Household utility bills", loc="left")
g = HH.assign(p=HH["province"].map(B.PROVINCE), gas=HH["gas_bill_monthly"].gt(0))
gas = g.groupby("p").apply(lambda x: np.average(x["gas"], weights=x["weight"]), include_groups=False).reindex(provs) * 100
elec = g.assign(e=g["electricity_bill_monthly"].gt(0)).groupby("p").apply(
    lambda x: np.average(x["e"], weights=x["weight"]), include_groups=False).reindex(provs) * 100
xb = np.arange(len(provs))
axs[1].bar(xb - 0.18, elec, 0.34, color=SLOT[0], label="Pays electricity bill")
axs[1].bar(xb + 0.18, gas, 0.34, color=SLOT[1], label="Pays piped-gas bill")
for i in range(len(provs)):
    axs[1].text(xb[i] - 0.18, elec.iloc[i] + 1, f"{elec.iloc[i]:.0f}", ha="center", fontsize=5.5)
    axs[1].text(xb[i] + 0.18, gas.iloc[i] + 1, f"{gas.iloc[i]:.0f}", ha="center", fontsize=5.5)
axs[1].set_xticks(xb, ["Punjab", "Sindh", "KP", "Balochistan"])
axs[1].set_ylabel("Households (%)")
axs[1].set_ylim(0, 112)
axs[1].grid(axis="x", visible=False)
axs[1].legend(loc="upper right", ncol=2)
axs[1].set_title("(b) Utility connections by province (HIES, weighted)", loc="left")
fig.tight_layout()
save(fig, "fig_pk_utilities")
STATS["utility_medians"] = {n: float(d.median()) for (_, n), d in zip(bill_cols, data)}

# ---------------------------------------------------------------- figure: digital finance in Pakistan
bn = DATA["bnpl"]
fig, axs = plt.subplots(1, 2, figsize=(FULL_W, 1.9))
dig = HH.assign(p=HH["province"].map(B.PROVINCE)).groupby("p").apply(lambda x: pd.Series({
    "Mobile-money account": np.average(x["has_mobile_money_account"], weights=x["weight"]),
    "Bank account": np.average(x["has_bank_account"], weights=x["weight"]),
    "Online shopper": np.average(x["online_shopper"], weights=x["weight"])}), include_groups=False).reindex(provs) * 100
for j, c in enumerate(dig.columns):
    axs[0].bar(xb + (j - 1) * 0.26, dig[c], 0.24, color=SLOT[j], label=c)
    for i in range(len(provs)):
        axs[0].text(xb[i] + (j - 1) * 0.26, dig[c].iloc[i] + 1, f"{dig[c].iloc[i]:.0f}", ha="center", fontsize=5.5)
axs[0].set_xticks(xb, ["Punjab", "Sindh", "KP", "Balochistan"])
axs[0].set_ylabel("Households (%)")
axs[0].set_ylim(0, 75)
axs[0].grid(axis="x", visible=False)
axs[0].legend(ncol=3, loc="upper center", bbox_to_anchor=(0.5, 1.0))
axs[0].set_title("(a) Account ownership (HIES 2024-25, weighted)", loc="left")
pm = ECOM.assign(m=np.select([ECOM["cod"] == 1, ECOM["wallet"] == 1, ECOM["card"] == 1],
                             ["Cash on delivery", "Mobile wallet", "Card / bank"], "Other"))
mix = pm["m"].value_counts(normalize=True).reindex(["Cash on delivery", "Mobile wallet", "Card / bank", "Other"]) * 100
axs[1].barh(mix.index, mix.values, color=SLOT[0], height=0.55)
for i, v in enumerate(mix.values):
    axs[1].text(v + 0.8, i, f"{v:.1f}%", va="center", fontsize=6)
axs[1].invert_yaxis()
axs[1].set_xlim(0, mix.max() * 1.2)
axs[1].set_xlabel(f"Share of order lines (n={len(ECOM):,})")
axs[1].grid(axis="y", visible=False)
axs[1].set_title("(b) Payment method, Pakistan e-commerce 2016-18", loc="left")
fig.tight_layout()
save(fig, "fig_pk_digital_finance")
STATS["digital_by_province"] = dig.round(2).to_dict()
STATS["payment_mix"] = mix.round(2).to_dict()

# ---------------------------------------------------------------- figure: Pakistani SME (HIES enterprises)
fig, axs = plt.subplots(1, 2, figsize=(FULL_W, 1.9), gridspec_kw={"width_ratios": [1.2, 1]})
sectors = ["trade", "services", "manufacturing", "transport", "food", "construction", "agri"]
sd = [ENT.loc[ENT["sector"] == s, "profit_margin"].dropna() for s in sectors]
bp = axs[0].boxplot(sd, widths=0.55, showfliers=False, patch_artist=True, medianprops={"color": TXT, "lw": 1})
for p in bp["boxes"]:
    p.set_facecolor("#b6d5f8")
    p.set_edgecolor(SLOT[0])
axs[0].set_xticks(range(1, len(sectors) + 1), [f"{s}\n(n={len(d)})" for s, d in zip(sectors, sd)], fontsize=5.5)
axs[0].axhline(0, color=TXT2, lw=0.6)
axs[0].set_ylabel("Profit margin")
axs[0].set_title("(a) Profit margin of Pakistani household enterprises", loc="left")
tx = ENT.groupby("sector").agg(tax=("taxes_fees_annual", lambda x: (x > 0).mean() * 100),
                               dig=("sells_on_digital_platform", lambda x: x.mean() * 100)).reindex(sectors)
xs = np.arange(len(sectors))
axs[1].bar(xs - 0.18, tx["tax"], 0.34, color=SLOT[0], label="Reports taxes / licence fees")
axs[1].bar(xs + 0.18, tx["dig"], 0.34, color=SLOT[1], label="Owner sells on digital platform")
for i in range(len(sectors)):
    axs[1].text(xs[i] - 0.18, tx["tax"].iloc[i] + 0.2, f"{tx['tax'].iloc[i]:.1f}", ha="center", fontsize=5)
    axs[1].text(xs[i] + 0.18, tx["dig"].iloc[i] + 0.2, f"{tx['dig'].iloc[i]:.1f}", ha="center", fontsize=5)
axs[1].set_xticks(xs, sectors, fontsize=5.5, rotation=30)
axs[1].set_ylabel("Enterprises (%)")
axs[1].set_ylim(0, max(8, tx.to_numpy().max() * 1.35))
axs[1].grid(axis="x", visible=False)
axs[1].legend(loc="upper right")
axs[1].set_title("(b) Formality and online selling", loc="left")
fig.tight_layout()
save(fig, "fig_pk_sme")
STATS["enterprise_margin_median"] = float(ENT["profit_margin"].median())
STATS["enterprise_tax_share"] = float((ENT["taxes_fees_annual"] > 0).mean())
STATS["enterprise_digital_share"] = float(ENT["sells_on_digital_platform"].mean())
STATS["enterprise_revenue_median"] = float(ENT["annual_revenue"].median())

# ---------------------------------------------------------------- univariate AUC (signal by provenance)
print("[stats] univariate AUC")
UNI = {}
for uc in UC:
    df = DATA[uc].sample(min(len(DATA[uc]), 200000), random_state=0)
    a, b = train_test_split(df, test_size=0.5, random_state=0, stratify=df["target_default"])
    rows = []
    for c in feature_cols(df):
        if pd.api.types.is_numeric_dtype(df[c]):
            x = b[c].fillna(a[c].median())
        else:
            enc = a.groupby(a[c].fillna("NA"))["target_default"].mean()
            x = b[c].fillna("NA").map(enc).fillna(a["target_default"].mean())
        if x.nunique() < 2:
            auc = 0.5
        else:
            auc = roc_auc_score(b["target_default"], x)
        rows.append((c, max(auc, 1 - auc), SPEC[uc][c][0]))
    UNI[uc] = pd.DataFrame(rows, columns=["feature", "auc", "cat"]).sort_values("auc", ascending=False)
STATS["univariate_auc_by_category"] = {uc: UNI[uc].groupby("cat")["auc"].max().round(3).to_dict() for uc in UC}

fig, axs = plt.subplots(2, 2, figsize=(FULL_W, 4.4))
for ax, uc in zip(axs.ravel(), UC):
    t = UNI[uc].head(12).iloc[::-1]
    ax.barh([f.replace("__", ".") for f in t["feature"]], t["auc"] - 0.5, left=0.5,
            color=[CAT_COLOR[k] for k in t["cat"]], height=0.65)
    for i, v in enumerate(t["auc"]):
        ax.text(v + 0.003, i, f"{v:.3f}", va="center", fontsize=5.5)
    ax.set_xlim(0.5, t["auc"].max() + 0.06)
    ax.tick_params(axis="y", labelsize=5.5)
    ax.grid(axis="y", visible=False)
    ax.set_title(f"{UC_NAME[uc]}: top-12 features", loc="left")
    ax.set_xlabel("Univariate AUC")
handles = [plt.Rectangle((0, 0), 1, 1, color=CAT_COLOR[k]) for k in "RTPFD"]
fig.legend(handles, [CATEGORY_LABEL[k] for k in "RTPFD"], ncol=5, loc="upper center", bbox_to_anchor=(0.5, 1.02))
fig.tight_layout(rect=(0, 0, 1, 0.97))
save(fig, "fig_univariate_auc")

# ---------------------------------------------------------------- default rate by key driver
fig, axs = plt.subplots(1, 4, figsize=(FULL_W, 1.7), sharey=False)
drivers = [("bnpl", "bureau__external_score_2", "External score 2 (decile)", "q"),
           ("car_loan", "banking__loan_to_value", "Loan-to-value", [0, .6, .7, .75, .8, .85, .9, 1.01]),
           ("home_loan", "bureau__debt_to_income_ratio", "Debt-to-income (quintile)", "q5"),
           ("sme_lending", "fbr__sector_group", "Sector group", "cat")]
for ax, (uc, col, lab, mode) in zip(axs, drivers):
    df = DATA[uc][[col, "target_default"]].dropna()
    if mode == "q":
        g = df.groupby(pd.qcut(df[col], 10, labels=range(1, 11)), observed=True)["target_default"].mean()
    elif mode == "q5":
        g = df.groupby(pd.qcut(df[col], 5, labels=range(1, 6)), observed=True)["target_default"].mean()
    elif mode == "cat":
        g = df.groupby(col)["target_default"].mean().sort_values()
    else:
        g = df.groupby(pd.cut(df[col], mode), observed=True)["target_default"].mean()
        g.index = [f"{i.left:.2f}-{min(i.right, 1):.2f}" for i in g.index]
    ax.bar(range(len(g)), g.values * 100, color=UC_COLOR[uc], width=0.7)
    ax.axhline(DATA[uc]["target_default"].mean() * 100, color=TXT2, ls="--", lw=0.7)
    ax.set_xticks(range(len(g)), [str(i) for i in g.index], rotation=60 if mode not in ("q", "q5") else 0, fontsize=5)
    ax.set_xlabel(lab, fontsize=6.5)
    ax.set_title(UC_NAME[uc], loc="left")
    ax.grid(axis="x", visible=False)
axs[0].set_ylabel("Default rate (%)")
fig.tight_layout()
save(fig, "fig_default_by_driver")

# ---------------------------------------------------------------- correlation heatmaps
fig, axs = plt.subplots(2, 2, figsize=(FULL_W, 6.9))
fig.subplots_adjust(hspace=0.62, wspace=0.62, right=0.88)
REDUND = []
for ax, uc in zip(axs.ravel(), UC):
    df = DATA[uc]
    allnum = [f for f in feature_cols(df) if pd.api.types.is_numeric_dtype(df[f])]
    rc = df[allnum].sample(min(len(df), 50000), random_state=1).corr(method="spearman")
    for i, a_ in enumerate(allnum):
        for b_ in allnum[i + 1:]:
            if abs(rc.loc[a_, b_]) >= 0.98:
                REDUND.append((uc, a_, b_, rc.loc[a_, b_]))
    num = [f for f in UNI[uc]["feature"] if pd.api.types.is_numeric_dtype(df[f])][:9]
    s = df[num + ["target_default"]].sample(min(len(df), 100000), random_state=0)
    corr = s.corr(method="spearman")
    labels = [c.split("__")[-1][:22] for c in num] + ["TARGET"]
    ax.imshow(corr.to_numpy(), cmap=DIV, vmin=-1, vmax=1)
    for i in range(len(labels)):
        for j in range(len(labels)):
            v = corr.iloc[i, j]
            ax.text(j, i, f"{v:.2f}", ha="center", va="center", fontsize=4.6, color="white" if abs(v) > 0.6 else TXT)
    ax.set_xticks(range(len(labels)), labels, rotation=90, fontsize=5)
    ax.set_yticks(range(len(labels)), labels, fontsize=5)
    ax.grid(False)
    for sp in ax.spines.values():
        sp.set_visible(False)
    ax.set_title(f"{UC_NAME[uc]} (Spearman)", loc="left")
sm = plt.cm.ScalarMappable(cmap=DIV, norm=plt.Normalize(-1, 1))
cax = fig.add_axes([0.91, 0.3, 0.012, 0.4])
cb = fig.colorbar(sm, cax=cax)
cb.outline.set_visible(False)
save(fig, "fig_correlation")

# ---------------------------------------------------------------- leakage: SBA Term
print("[stats] leakage check")
sba = pd.read_csv(B.P("sba_national", "SBAnational.csv"), usecols=["Term", "MIS_Status"], low_memory=False)
sba = sba[sba["MIS_Status"].isin(["CHGOFF", "P I F"])]
y = (sba["MIS_Status"] == "CHGOFF").astype(int)
term_auc = roc_auc_score(y, -sba["Term"])
STATS.update({"term_auc": term_auc, "term_median_chgoff": float(sba.loc[y == 1, "Term"].median()),
              "term_median_pif": float(sba.loc[y == 0, "Term"].median()),
              "term0_default_rate": float(y[sba["Term"] == 0].mean())})
fig, ax = plt.subplots(figsize=(COL_W, 1.7))
bins = np.arange(0, 361, 12)
ax.hist(sba.loc[y == 0, "Term"], bins=bins, density=True, histtype="step", lw=1.6, color=SLOT[0], label="Paid in full")
ax.hist(sba.loc[y == 1, "Term"], bins=bins, density=True, histtype="step", lw=1.6, color=SLOT[1], label="Charged off")
ax.set_xlabel("Recorded loan term (months)")
ax.set_ylabel("Density")
ax.legend(title=f"univariate AUC = {term_auc:.3f}", title_fontsize=6)
save(fig, "fig_leakage_term")

# ---------------------------------------------------------------- matching fidelity
fig, axs = plt.subplots(1, 2, figsize=(FULL_W, 1.8))


def wecdf(x, w=None):
    x = np.asarray(x, float)
    w = np.ones_like(x) if w is None else np.asarray(w, float)
    m = np.isfinite(x)
    o = np.argsort(x[m])
    return x[m][o], np.cumsum(w[m][o]) / w[m].sum()


hb = HH.assign(r=B.safe_div(HH[["electricity_bill_monthly", "gas_bill_monthly", "water_bill_monthly"]].fillna(0).sum(axis=1), HH["monthly_income"]))
for (x, w, c, lab) in [(hb["r"], HH["weight"], REF, "HIES donor households (weighted)"),
                     (home["utility__total_bills_to_income"], None, UC_COLOR["home_loan"], "Home-loan dataset")]:
    xs_, ys_ = wecdf(np.clip(x, 0, 0.5), w)
    axs[0].plot(xs_, ys_, color=c, lw=1.4, label=lab)
ks1 = ks_2samp(hb["r"].dropna(), home["utility__total_bills_to_income"].dropna()).statistic
axs[0].set_xlabel("Utility bills / household income")
axs[0].set_ylabel("Cumulative share")
axs[0].legend(loc="lower right", title=f"KS = {ks1:.3f}", title_fontsize=6)
axs[0].set_title("(a) Utility burden: donor vs dataset", loc="left")
for (x, c, lab) in [(CUST["monthly_value"], REF, "PK e-commerce customers"),
                  (bn["wallet__online_spend_monthly_pkr_2016_18"], UC_COLOR["bnpl"], "BNPL dataset")]:
    xs_, ys_ = wecdf(np.log10(np.clip(x, 10, None)))
    axs[1].plot(xs_, ys_, color=c, lw=1.4, label=lab)
ks2 = ks_2samp(CUST["monthly_value"], bn["wallet__online_spend_monthly_pkr_2016_18"].dropna()).statistic
axs[1].set_xticks([2, 3, 4, 5], ["100", "1k", "10k", "100k"])
axs[1].set_xlabel("Monthly online spend (PKR 2016--18, log)")
axs[1].legend(loc="lower right", title=f"KS = {ks2:.3f}", title_fontsize=6)
axs[1].set_title("(b) Online spend: donor vs dataset", loc="left")
fig.tight_layout()
save(fig, "fig_matching_fidelity")
STATS.update({"ks_utility": ks1, "ks_online_spend": ks2})

# ---------------------------------------------------------------- model sanity check by provenance subset
print("[stats] XGBoost checks")
MODEL = {}
for uc in UC:
    df = DATA[uc].sample(min(len(DATA[uc]), 200000), random_state=0)
    feats = feature_cols(df)
    sets = {"all": feats,
            "same-borrower (R,T,D)": [f for f in feats if SPEC[uc][f][0] in "RTD"],
            "matched only (P,F)": [f for f in feats if SPEC[uc][f][0] in "PF"]}
    MODEL[uc] = {}
    for name, cols in sets.items():
        if not cols:
            MODEL[uc][name] = None
            continue
        X = df[cols].copy()
        for c in X.select_dtypes(exclude="number"):
            X[c] = X[c].astype("category")
        a, b, ya, yb = train_test_split(X, df["target_default"], test_size=0.25, random_state=0, stratify=df["target_default"])
        m = XGBClassifier(n_estimators=300, max_depth=5, learning_rate=0.08, subsample=0.8, colsample_bytree=0.8,
                          enable_categorical=True, tree_method="hist", random_state=0).fit(a, ya)
        MODEL[uc][name] = roc_auc_score(yb, m.predict_proba(b)[:, 1])
    print("   ", uc, {k: round(v, 3) if v else v for k, v in MODEL[uc].items()})
STATS["model_auc"] = MODEL

# ================================================================= TABLES
print("[tables]")
# summary
rows = []
for uc in UC:
    s = SUM.loc[uc]
    m = MODEL[uc]
    rows.append(f"{UC_NAME[uc]} & {int(s.rows):,} & {int(s.features)} & {s.default_rate*100:.2f} & "
                f"{int(s.n_R)} & {int(s.n_T)} & {int(s.n_P)} & {int(s.n_F)} & {int(s.n_D)} & "
                f"{m['all']:.3f} & {m['same-borrower (R,T,D)']:.3f} & "
                f"{'--' if m['matched only (P,F)'] is None else format(m['matched only (P,F)'], '.3f')} \\\\")
write("tab_summary", "\\begin{table*}[!t]\n\\centering\n\\caption{Final use-case datasets: size, label balance, "
      "column provenance and hold-out XGBoost AUC by feature subset}\n\\label{tab:summary}\n\\footnotesize\n"
      "\\begin{tabular}{lrrr rrrrr rrr}\n\\toprule\n"
      " & & & & \\multicolumn{5}{c}{Feature columns by provenance} & \\multicolumn{3}{c}{Hold-out AUC} \\\\\n"
      "\\cmidrule(lr){5-9}\\cmidrule(lr){10-12}\n"
      "Use case & Rows & Features & Default (\\%) & R & T & P & F & D & All & Same-borrower & Matched only \\\\\n\\midrule\n"
      + "\n".join(rows) + "\n\\bottomrule\n\\end{tabular}\n\\par\\vspace{2pt}\\parbox{0.95\\textwidth}{\\scriptsize "
      "R = real, as recorded; T = real, transformed; P = matched record from Pakistani donor; F = matched record "
      "from foreign donor; D = derived. AUC: XGBoost (300 trees, depth 5) on a stratified 25\\% hold-out of up "
      "to 200{,}000 sampled rows.}\n\\end{table*}\n")

def breakable(s):
    """Let long source-field names wrap inside narrow table cells."""
    ab = "\\allowbreak{}"
    return s.replace(".", "." + ab).replace("\\_", "\\_" + ab).replace("/", "/" + ab)


# inventory + descriptive stats per use case (appendix longtables)
for uc in UC:
    df = DATA[uc]
    body = []
    for c in list(META) + feature_cols(df):
        cat, src, fld, tr = META[c] if c in META else SPEC[uc][c]
        nn = df[c].notna().mean() * 100
        body.append(f"{colname(c)} & {cat} & {src} & {breakable(fld)} & {tr} & {nn:.1f} \\\\")
    write(f"tab_inventory_{uc}",
          "{\\scriptsize\n\\begin{longtable}{p{4.3cm} c p{2.0cm} p{3.6cm} p{4.2cm} r}\n"
          f"\\caption{{Column inventory -- {UC_NAME[uc]} dataset (\\texttt{{gallios\\_{tex(uc)}\\_dataset.csv}})}}"
          f"\\label{{tab:inv_{uc}}}\\\\\n\\toprule\nColumn & Cat. & Source & Source field(s) & Transformation & Filled \\% \\\\\n\\midrule\n\\endfirsthead\n"
          "\\toprule\nColumn & Cat. & Source & Source field(s) & Transformation & Filled \\% \\\\\n\\midrule\n\\endhead\n"
          + "\n".join(body) + "\n\\bottomrule\n\\end{longtable}\n}\n")
    num = [c for c in feature_cols(df) if pd.api.types.is_numeric_dtype(df[c])]
    d = df[num].describe(percentiles=[0.05, 0.5, 0.95]).T
    body = [f"{colname(c)} & {SPEC[uc][c][0]} & {fmt(d.loc[c,'mean'])} & {fmt(d.loc[c,'std'])} & {fmt(d.loc[c,'5%'])} & "
            f"{fmt(d.loc[c,'50%'])} & {fmt(d.loc[c,'95%'])} & {(1-d.loc[c,'count']/len(df))*100:.1f} \\\\" for c in num]
    write(f"tab_desc_{uc}",
          "{\\scriptsize\n\\begin{longtable}{p{5.6cm} c r r r r r r}\n"
          f"\\caption{{Descriptive statistics of numeric columns -- {UC_NAME[uc]} (money in PKR)}}\\label{{tab:desc_{uc}}}\\\\\n"
          "\\toprule\nColumn & Cat. & Mean & SD & P5 & Median & P95 & Missing \\% \\\\\n\\midrule\n\\endfirsthead\n"
          "\\toprule\nColumn & Cat. & Mean & SD & P5 & Median & P95 & Missing \\% \\\\\n\\midrule\n\\endhead\n"
          + "\n".join(body) + "\n\\bottomrule\n\\end{longtable}\n}\n")
    cats = df.select_dtypes(exclude="number").columns.drop([c for c in df.columns if c.endswith("provenance") or c in META], errors="ignore")
    body = []
    for c in cats:
        vc = df[c].value_counts(dropna=False)
        top = ", ".join(f"{tex(k)} ({v/len(df)*100:.1f}\\%)" for k, v in vc.head(4).items())
        body.append(f"{colname(c)} & {SPEC[uc][c][0]} & {df[c].nunique()} & {top} \\\\")
    if body:
        write(f"tab_cat_{uc}",
              "{\\scriptsize\n\\begin{longtable}{p{4.6cm} c r p{9.6cm}}\n"
              f"\\caption{{Categorical columns -- {UC_NAME[uc]}}}\\label{{tab:cat_{uc}}}\\\\\n"
              "\\toprule\nColumn & Cat. & Levels & Most frequent levels (share) \\\\\n\\midrule\n\\endfirsthead\n"
              "\\toprule\nColumn & Cat. & Levels & Most frequent levels (share) \\\\\n\\midrule\n\\endhead\n"
              + "\n".join(body) + "\n\\bottomrule\n\\end{longtable}\n}\n")

# univariate top features table (compact)
rows = []
for uc in UC:
    for _, r in UNI[uc].head(5).iterrows():
        rows.append(f"{UC_NAME[uc]} & {colname(r['feature'])} & {r['cat']} & {r['auc']:.3f} \\\\")
    best_p = UNI[uc][UNI[uc]["cat"].isin(["P", "F"])].head(1)
    if len(best_p):
        r = best_p.iloc[0]
        rows.append(f"\\quad best matched & {colname(r['feature'])} & {r['cat']} & {r['auc']:.3f} \\\\")
    rows.append("\\midrule")
write("tab_univariate", "\\begin{table}[!t]\n\\centering\n\\caption{Strongest single predictors (univariate AUC, "
      "out-of-sample) and the best matched column per use case}\n\\label{tab:univariate}\n\\scriptsize\n"
      "\\begin{tabular}{l p{4.0cm} c r}\n\\toprule\nUse case & Column & Cat. & AUC \\\\\n\\midrule\n"
      + "\n".join(rows[:-1]) + "\n\\bottomrule\n\\end{tabular}\n\\end{table}\n")

rows = []
for uc, a_, b_, r_ in REDUND:
    if a_.startswith("derived__") or b_.startswith("derived__"):
        why = "copy"
    elif (SPEC[uc][a_][0] in "PF") != (SPEC[uc][b_][0] in "PF"):
        why = "matching key"
    else:
        why = "same source quantity"
    rows.append(f"{UC_NAME[uc]} & {colname(a_)} & {colname(b_)} & {r_:.3f} & {why} \\\\")
HDR = "\\toprule\nUse case & Column A & Column B & $\\rho_S$ & Reason \\\\\n\\midrule\n"
write("tab_redundancy",
      "{\\scriptsize\n\\begin{longtable}{l p{4.6cm} p{4.6cm} r p{2.6cm}}\n"
      "\\caption{Near-duplicate numeric column pairs ($|\\rho_S|\\geq0.98$, Spearman, 50{,}000-row sample). "
      "Keep one column of each pair when training.}\\label{tab:redundancy}\\\\\n"
      + HDR + "\\endfirsthead\n" + HDR + "\\endhead\n" + "\n".join(rows)
      + "\n\\bottomrule\n\\end{longtable}\n}\n")
STATS["redundant_pairs"] = len(REDUND)
with open(os.path.join(REPORT, "stats.json"), "w") as f:
    json.dump(STATS, f, indent=1, default=float)
print("done")
