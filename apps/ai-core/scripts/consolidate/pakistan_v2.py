"""Pakistani data package: clean, tidy and analyse every Pakistani source that is publicly accessible.

Usage (repository root):
    python -I apps/ai-core/scripts/consolidate/pakistan_v2.py data/external/raw data/external/provenance data/pakistan docs/dataset_report_v2

None of these sources has loan-level repayment outcomes (see the dataset inventory); they are kept separate from
the consolidated loan datasets and are never mixed with them. Raw files are read only. Every parsed table is
checked against its own published totals and against other SBP tables before it is written.
"""
import json
import math
import os
import re
import sys

import fitz  # PyMuPDF
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

RAW, PROV, OUT, REPORT = sys.argv[1:5]
FIG, TAB = os.path.join(REPORT, "figures"), os.path.join(REPORT, "tables")
HIES = os.path.join(RAW, "pbs_hies_2024_25", "Stata data")
SBP = os.path.join(RAW, "sbp_aggregate_statistics")
SEG = os.path.join(RAW, "sbp_segment_statistics")
ECOM = os.path.join(RAW, "pk_ecommerce", "Pakistan Biggest Ecommerce Analysis-Ready Dataset.csv")
os.makedirs(OUT, exist_ok=True)
os.makedirs(os.path.join(OUT, "metadata"), exist_ok=True)
S = {}      # numbers for pk_stats.json / pk_macros.tex
DICT = []   # data dictionary rows
FILES = []  # file manifest

INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
CAT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#6a4ce2", "#ec4647", "#ee7fac", "#008a17"]
plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "Times", "DejaVu Serif"], "font.size": 8,
    "axes.titlesize": 8, "axes.labelsize": 8, "xtick.labelsize": 7, "ytick.labelsize": 7, "legend.fontsize": 7,
    "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2, "text.color": INK,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "axes.spines.top": False, "axes.spines.right": False, "lines.linewidth": 1.6, "savefig.bbox": "tight",
    "savefig.dpi": 300, "pdf.fonttype": 42})


# ----------------------------------------------------------------------------------- helpers
def num(tok):
    t = tok.strip().replace(",", "")
    if t in ("-", "–"):
        return 0.0
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()%")
    try:
        v = float(t)
    except ValueError:
        return None
    return -v if neg else v


def is_num(tok):
    return num(tok) is not None


def write(df, name, unit, desc, source_ids, columns, notes=()):
    """Write a CSV atomically, re-read it, and record metadata and dictionary rows."""
    path = os.path.join(OUT, name)
    df.to_csv(path + ".part", index=False)
    os.replace(path + ".part", path)
    back = pd.read_csv(path, dtype=str, keep_default_na=False, na_values=[""], low_memory=False)
    assert len(back) == len(df) and list(back.columns) == list(df.columns), f"re-read mismatch {name}"
    missing = [c for c in df.columns if c not in columns]
    assert not missing, f"{name}: undocumented columns {missing}"
    meta = {"file": f"data/pakistan/{name}", "rows": len(df), "columns": len(df.columns), "unit_of_observation": unit,
            "description": desc, "source_ids": source_ids, "is_pakistan": True,
            "contains_loan_repayment_outcome": False, "notes": list(notes),
            "fields": [{"name": c, "description": columns[c], "non_null": int(df[c].notna().sum())} for c in df.columns]}
    json.dump(meta, open(os.path.join(OUT, "metadata", name.replace(".csv", ".json")), "w", encoding="utf8"), indent=1)
    for c in df.columns:
        s = df[c]
        numeric = pd.api.types.is_numeric_dtype(s) and not pd.api.types.is_bool_dtype(s)
        DICT.append({"file": name, "field": c, "description": columns[c],
                     "type": "boolean" if pd.api.types.is_bool_dtype(s) else ("number" if numeric else "text"),
                     "non_null": int(s.notna().sum()), "fill_pct": round(100 * s.notna().mean(), 2) if len(s) else 0,
                     "min": (s.min() if numeric and s.notna().any() else ""), "max": (s.max() if numeric and s.notna().any() else "")})
    FILES.append({"file": name, "rows": len(df), "columns": len(df.columns), "unit": unit, "sources": ";".join(source_ids),
                  "mb": round(os.path.getsize(path) / 2**20, 2)})
    print(f"[file] {name}: {len(df):,} rows x {len(df.columns)}", flush=True)


def wilson(k, n, z=1.96):
    if n <= 0:
        return (math.nan, math.nan)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (c - h, c + h)


def wshare(flag, w):
    """Weighted share with a Wilson interval on Kish's effective sample size (clustering not modelled)."""
    w = np.asarray(w, float)
    f = np.asarray(flag, float)
    p = (f * w).sum() / w.sum()
    neff = w.sum() ** 2 / (w ** 2).sum()
    lo, hi = wilson(p * neff, neff)
    return 100 * p, 100 * lo, 100 * hi


def tex(s):
    s = str(s)
    for a, b in [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("$", r"\$"), ("#", r"\#"), ("_", r"\_"),
                 ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"), ("^", r"\textasciicircum{}")]:
        s = s.replace(a, b)
    return s


def table(name, header, rows, colspec, caption, label, wide=False, size=r"\footnotesize", note=None):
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


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)
    print(f"[fig] {name}", flush=True)


def f1(x):
    return f"{x:.1f}"


# =================================================================================== A. PBS HIES 2024-25
def hies():
    rd = lambda f, cat=False: pd.read_stata(os.path.join(HIES, f), convert_categoricals=cat)
    info = rd("section_info.dta", cat=True)
    w = rd("weight.dta")
    b = rd("sec_9b.dta")
    inc = rd("sec_1b_emp_income.dta")

    hh = info[["hhcode", "prcode", "province", "region", "enum_year", "enum_month", "enum_day"]].copy()
    hh["hhcode"] = hh.hhcode.astype("int64")
    ros = rd("plist_roster.dta")
    ros["hhcode"] = ros.hhcode.astype("int64")
    hh["quater"] = hh.hhcode.map(ros.drop_duplicates("hhcode").set_index("hhcode").quater)
    assert hh.hhcode.is_unique
    hh["province"] = hh.province.astype(str).str.replace("kp", "Khyber Pakhtunkhwa").str.title().str.replace("Khyber Pakhtunkhwa", "Khyber Pakhtunkhwa")
    hh["region"] = hh.region.astype(str).str.lower()
    hh["interview_date"] = pd.to_datetime(dict(year=hh.enum_year, month=hh.enum_month, day=hh.enum_day), errors="coerce").dt.date.astype(str)
    hh = hh.drop(columns=["enum_year", "enum_month", "enum_day"]).rename(columns={"quater": "survey_quarter"})
    hh = hh.merge(w, on="prcode", how="left", validate="many_to_one")
    assert hh.weight.notna().all()

    mem = ros[ros.s1aq10 == 1]
    head = ros[ros.s1aq02 == 1].drop_duplicates("hhcode").set_index("hhcode")
    hh["household_size"] = hh.hhcode.map(mem.groupby("hhcode").size()).fillna(0).astype(int)
    hh["head_sex"] = hh.hhcode.map(head.s1aq03.map({1: "male", 2: "female"}))
    hh["head_age"] = hh.hhcode.map(head.s1aq51)

    inc["hhcode"] = inc.hhcode.astype("int64")
    main = np.where(inc.s1bq05 == 1, inc.s1bq06.fillna(0) * inc.s1bq07.fillna(0),
                    np.where(inc.s1bq05 == 2, inc.s1bq08.fillna(0), 0.0))
    inc["main"] = main
    inc["other"] = inc[["s1bq10", "s1bq11", "s1bq12"]].fillna(0).sum(axis=1)
    inc["pension"] = inc.s1bq13.fillna(0)
    g = inc.groupby("hhcode")[["main", "other", "pension"]].sum()
    hh["earnings_main_job_annual_pkr"] = hh.hhcode.map(g["main"])
    hh["earnings_other_work_annual_pkr"] = hh.hhcode.map(g["other"])
    hh["pension_benefits_annual_pkr"] = hh.hhcode.map(g["pension"])
    hh["cash_earnings_annual_pkr"] = hh[["earnings_main_job_annual_pkr", "earnings_other_work_annual_pkr", "pension_benefits_annual_pkr"]].sum(axis=1, min_count=1)

    CODES = {951: "savings_net_present_pkr", 952: "savings_net_last_year_pkr", 953: "profit_on_savings_last_year_pkr",
             954: "savings_withdrawn_for_consumption_pkr", 955: "gold_jewellery_value_pkr", 956: "gold_jewellery_sold_pkr",
             957: "gold_jewellery_purchased_pkr", 958: "securities_value_pkr", 959: "securities_sold_pkr",
             960: "securities_dividends_pkr", 961: "securities_purchased_pkr", 962: "provident_fund_received_pkr",
             963: "loans_outstanding_pkr", 964: "loans_borrowed_last_year_pkr", 965: "loans_repaid_last_year_pkr",
             966: "loan_profit_paid_last_year_pkr", 967: "loan_purpose_code", 968: "money_lent_last_year_pkr",
             969: "lending_received_back_pkr", 970: "profit_received_on_lending_pkr", 971: "group_insurance_received_pkr"}
    b["hhcode"] = b.hhcode.astype("int64")
    dup = int(b.duplicated(["hhcode", "code"]).sum())
    S["hies_9b_duplicate_rows"] = dup
    S["hies_9b_invalid_code_rows_dropped"] = int((~b.code.isin(list(CODES))).sum())  # one row with code 0 and value 0
    b = b[b.code.isin(list(CODES)) | (b.c02.fillna(0) != 0)]
    unknown = sorted(set(b.code) - set(CODES))
    assert not unknown, f"unexpected sec 9B codes {unknown}"
    wide = b.pivot_table(index="hhcode", columns="code", values="c02", aggfunc="sum").rename(columns=CODES)
    for c in CODES.values():
        hh[c] = hh.hhcode.map(wide[c]) if c in wide else np.nan
    hh["section_9b_reported"] = hh.hhcode.isin(wide.index)
    hh["loan_purpose"] = hh.loan_purpose_code.map({1: "household_expenditure", 2: "other"})
    hh = hh.drop(columns=["loan_purpose_code"])
    hh["has_outstanding_loan"] = hh.loans_outstanding_pkr.fillna(0) > 0
    hh["borrowed_last_year"] = hh.loans_borrowed_last_year_pkr.fillna(0) > 0
    ok = (hh.cash_earnings_annual_pkr > 0) & hh.has_outstanding_loan
    hh["debt_to_annual_earnings"] = np.where(ok, hh.loans_outstanding_pkr / hh.cash_earnings_annual_pkr, np.nan)
    hh["hhcode"] = hh.hhcode.astype(str)
    hh["prcode"] = hh.prcode.astype(str)
    order = ["hhcode", "prcode", "province", "region", "survey_quarter", "interview_date", "weight", "household_size",
             "head_sex", "head_age", "cash_earnings_annual_pkr", "earnings_main_job_annual_pkr",
             "earnings_other_work_annual_pkr", "pension_benefits_annual_pkr", "section_9b_reported"] + \
            [c for c in CODES.values() if c != "loan_purpose_code"] + ["loan_purpose", "has_outstanding_loan",
                                                                         "borrowed_last_year", "debt_to_annual_earnings"]
    hh = hh[order]
    cols = {
        "hhcode": "PBS household code (PSU code + household number). Not a personal identifier.",
        "prcode": "Primary sampling unit code.", "province": "Province (Stata value label).",
        "region": "urban or rural (Stata value label).", "survey_quarter": "Survey quarter of the interview (1-4).",
        "interview_date": "Interview date (enum_year/month/day).",
        "weight": "Household sampling weight of the PSU (weight.dta); sums to about 40.1 million households.",
        "household_size": "Roster members flagged as household members (s1aq10 = 1).",
        "head_sex": "Sex of the household head (relation to head = 1).", "head_age": "Age of the household head in years.",
        "cash_earnings_annual_pkr": "Sum of the three earnings fields below over all members of Section 1-M Part B (PKR per year). Excludes agricultural and non-agricultural enterprise profits, rent, transfers and remittances.",
        "earnings_main_job_annual_pkr": "Main job: last month x months worked (Q6 x Q7) for monthly reporters (Q5 = 1), last-year cash earnings (Q8) for annual reporters (Q5 = 2), else 0.",
        "earnings_other_work_annual_pkr": "Second occupation (Q10) + other jobs (Q11) + in-kind wages sold (Q12), PKR per year.",
        "pension_benefits_annual_pkr": "Pension and other benefits (Q13), PKR per year.",
        "section_9b_reported": "True if the household has rows in Section 9-M Part B (30,108 of 30,123 households; zeros are recorded explicitly). Amounts are blank for the others.",
        "loan_purpose": "Q967: purpose of the loan, household_expenditure (1) or other (2).",
        "has_outstanding_loan": "Derived: loans_outstanding_pkr > 0 (blank, i.e. section not reported, counted as no loan).",
        "borrowed_last_year": "Derived: loans_borrowed_last_year_pkr > 0 (blank treated as no borrowing).",
        "debt_to_annual_earnings": "Derived: loans_outstanding_pkr / cash_earnings_annual_pkr for indebted households with positive earnings.",
    }
    QTEXT = {951: "total net savings of the household at present", 952: "net savings during the last year",
             953: "profit received from savings/deposits during the last year", 954: "savings withdrawn for consumption during the last year",
             955: "value of gold, silver, precious metals and jewellery", 956: "value of gold etc. sold during the last year",
             957: "value of gold etc. purchased during the last year", 958: "present value of stocks, shares, bonds and other securities",
             959: "amount received by selling securities during the last year", 960: "dividends/profit from securities during the last year",
             961: "value of securities purchased during the last year", 962: "money received from a provident fund during the last year",
             963: "loans currently owed by the household", 964: "loan borrowed during the last year",
             965: "amount repaid during the last year", 966: "profit (interest) paid on loans during the last year",
             968: "amount loaned out during the last year", 969: "amount received back (including profit) during the last year",
             970: "profit received on money lent during the last year", 971: "money received from group insurance/benevolent fund during the last year"}
    for code, name in CODES.items():
        if code in QTEXT:
            cols[name] = f"Section 9-M Part B, code {code}: {QTEXT[code]} (PKR)."
    write(hh, "pk_hies_household_finance.csv", "household",
          "PBS HIES 2024-25 households with their financial assets, liabilities, loans and cash earnings.",
          ["pbs_hies_2024_25"], cols,
          ["Survey data: use the weight column for population estimates.",
           "Loans are household-level totals; the survey records no lender, no instalment schedule and no default or arrears.",
           "Province and region labels are the value labels stored in the Stata files."])

    # ------------------------------------------------------------------ HIES statistics
    d = hh.copy()
    S["hies_households"] = len(d)
    S["hies_weighted_households_m"] = round(d.weight.sum() / 1e6, 2)
    p, lo, hi = wshare(d.has_outstanding_loan, d.weight)
    S["hies_debt_share"] = round(p, 1); S["hies_debt_ci"] = [round(lo, 1), round(hi, 1)]
    p2, _, _ = wshare(d.borrowed_last_year, d.weight)
    S["hies_borrowed_share"] = round(p2, 1)
    deb = d[d.has_outstanding_loan]
    wq = lambda x, ww, q: float(np.interp(q, np.cumsum(ww[np.argsort(x)]) / ww.sum(), np.sort(x)))
    S["hies_median_debt_pkr"] = round(wq(deb.loans_outstanding_pkr.to_numpy(), deb.weight.to_numpy(), 0.5))
    dti = deb[deb.debt_to_annual_earnings.notna()]
    S["hies_median_dti"] = round(wq(dti.debt_to_annual_earnings.to_numpy(), dti.weight.to_numpy(), 0.5), 2)
    pur = deb[deb.loan_purpose.notna()]
    S["hies_purpose_hh_exp_share"] = round(100 * pur.weight[pur.loan_purpose == "household_expenditure"].sum() / pur.weight.sum(), 1)
    S["hies_purpose_n"] = len(pur)
    rows = []
    groups = [("Pakistan", d)] + [(f"\\quad {r.title()}", d[d.region == r]) for r in ["urban", "rural"]] + \
             [(f"\\quad {p}", d[d.province == p]) for p in ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan"]]
    for name, g in groups:
        a = wshare(g.has_outstanding_loan, g.weight)
        bb = wshare(g.borrowed_last_year, g.weight)
        gd = g[g.has_outstanding_loan]
        med = wq(gd.loans_outstanding_pkr.to_numpy(), gd.weight.to_numpy(), 0.5) if len(gd) else math.nan
        gt = gd[gd.debt_to_annual_earnings.notna()]
        mdti = wq(gt.debt_to_annual_earnings.to_numpy(), gt.weight.to_numpy(), 0.5) if len(gt) else math.nan
        rows.append([name, f"{len(g):,}", f"{a[0]:.1f} ({a[1]:.1f}--{a[2]:.1f})", f"{bb[0]:.1f}", f"{len(gd):,}", f"{med:,.0f}", f"{mdti:.2f}"])
        S.setdefault("hies_groups", {})[name.replace("\\quad ", "")] = {"n": len(g), "debt_share": round(a[0], 2), "ci": [round(a[1], 2), round(a[2], 2)],
                                                                       "borrowed_share": round(bb[0], 2), "median_debt": med, "median_dti": mdti}
    table("tab_pk_hies", ["Group", "Households", "With debt \\% (95\\% CI)", "Borrowed in year \\%", "Indebted", "Median debt (PKR)", "Median debt/earnings"],
          rows, "@{}lrrrrrr@{}",
          "Household debt in Pakistan, PBS HIES 2024--25 (weighted). Debt is the amount currently owed (code 963); "
          "medians are among indebted households; debt/earnings uses annual cash earnings from Section~1-M Part~B.",
          "tab:pk_hies", wide=True,
          note="Intervals use Kish's effective sample size and do not model the clustered design, so they are too narrow. "
               "Earnings exclude enterprise profits, rent and transfers, so debt/earnings overstates the burden for self-employed households.")
    # earnings quintiles
    e = d[d.cash_earnings_annual_pkr > 0].copy()
    order_ = np.argsort(e.cash_earnings_annual_pkr.to_numpy())
    cw = np.cumsum(e.weight.to_numpy()[order_]) / e.weight.sum()
    q = np.empty(len(e), int); q[order_] = np.minimum((cw * 5).astype(int), 4)
    e["q"] = q + 1
    S["hies_quintile_debt_share"] = {int(k): round(wshare(g.has_outstanding_loan, g.weight)[0], 1) for k, g in e.groupby("q")}
    S["hies_zero_earnings_debt_share"] = round(wshare(d[~(d.cash_earnings_annual_pkr > 0)].has_outstanding_loan, d[~(d.cash_earnings_annual_pkr > 0)].weight)[0], 1)

    fig, axes = plt.subplots(1, 3, figsize=(7.16, 2.3), gridspec_kw=dict(width_ratios=[1.5, 1.1, 0.8]))
    ax = axes[0]
    provs = ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan"]
    for j, (reg, col) in enumerate([("urban", CAT[0]), ("rural", CAT[1])]):
        vals = [wshare(d[(d.province == p) & (d.region == reg)].has_outstanding_loan, d[(d.province == p) & (d.region == reg)].weight) for p in provs]
        x = np.arange(len(provs)) + (j - 0.5) * 0.36
        ax.bar(x, [v[0] for v in vals], 0.34, color=col, label=reg.title(), edgecolor="white", linewidth=1)
        ax.errorbar(x, [v[0] for v in vals], yerr=[[v[0] - v[1] for v in vals], [v[2] - v[0] for v in vals]], fmt="none", ecolor=INK2, lw=0.8, capsize=1.5)
    ax.set_xticks(range(len(provs)), ["Punjab", "Sindh", "KP", "Balochistan"])
    ax.set_ylabel("Households with outstanding loan (%)")
    ax.set_title("(a) By province and region", loc="left")
    ax.legend(frameon=False, loc="upper left")
    ax = axes[1]
    ks = sorted(S["hies_quintile_debt_share"])
    ax.bar(ks, [S["hies_quintile_debt_share"][k] for k in ks], 0.6, color=CAT[0], edgecolor="white")
    ax.set_xticks(ks, [f"Q{k}" for k in ks])
    ax.set_xlabel("Annual cash-earnings quintile")
    ax.set_title("(b) By earnings quintile", loc="left")
    ax = axes[2]
    hp = S["hies_purpose_hh_exp_share"]
    ax.bar([0, 1], [hp, 100 - hp], 0.6, color=[CAT[0], "#9a9a9a"], edgecolor="white")
    for i, v in enumerate([hp, 100 - hp]):
        ax.text(i, v + 1.5, f"{v:.0f}%", ha="center", fontsize=7)
    ax.set_xticks([0, 1], ["Household\nexpenses", "Other"])
    ax.set_ylim(0, 105)
    ax.set_ylabel("Share of indebted households (%)")
    ax.set_title("(c) Loan purpose", loc="left")
    fig.tight_layout()
    save(fig, "fig_pk_hies_debt")


# =================================================================================== B. SBP segment NPLs
QC_PERIODS = ["2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"]  # read from the rendered page header
MFB_PERIODS = ["2025-12-31", "2026-03-31", "2026-06-30"]
TOP19 = ["Corporate Sector", "SMEs Sector", "Agriculture Sector", "Consumer sector", "Commodity financing", "Staff Loans", "Others", "Total"]
HEADER = {"Advances", "NPLs", "Infection", "Ratio", "Infection Ratio", "Amount in PKR million, ratio in percent"}


def rows_from_text(text, width):
    toks = [t.strip() for t in text.splitlines() if t.strip()]
    out, i = [], 0
    while i < len(toks):
        t = toks[i]
        if not is_num(t) and t not in HEADER:
            vals, j = [], i + 1
            while j < len(toks) and is_num(toks[j]) and len(vals) < width:
                vals.append(num(toks[j])); j += 1
            if len(vals) == width:
                out.append((re.sub(r"\s+", " ", t), vals)); i = j; continue
        i += 1
    return out


def sbp_segments():
    doc = fitz.open(os.path.join(SEG, "QC-_Jun-26.pdf"))
    rows = rows_from_text(doc[16].get_text(), 15)
    t19 = rows[: [k for k, (l, _) in enumerate(rows) if l == "Total"][0] + 1]
    t110 = rows[len(t19): len(t19) + [k for k, (l, _) in enumerate(rows[len(t19):]) if l == "Total"][0] + 1]
    recs = []
    for tab, part, top_names in [("1.9 segment-wise", t19, TOP19), ("1.10 sector-wise", t110, None)]:
        parent, seen_staff = None, False
        for label, v in part:
            seen_staff = seen_staff or label == "Staff Loans"
            lvl = 0 if (top_names is None or (label in top_names and (label != "Others" or seen_staff))) else 1
            if lvl == 0:
                parent = label
            for k, per in enumerate(QC_PERIODS):
                adv, npl, ir = v[3 * k: 3 * k + 3]
                recs.append({"institutions": "banks", "table": f"SBP Quarterly Compendium Jun-26, Table {tab}",
                             "segment": parent if lvl else label, "subsegment": label if lvl else "",
                             "period_end": per, "advances_pkr_mn": adv, "npl_pkr_mn": npl, "infection_ratio_pct": ir})
    seg = pd.DataFrame(recs)
    # internal consistency: top-level segments sum to the total; children sum to their parent
    t = seg[seg.table.str.contains("1.9")]
    for per in QC_PERIODS:
        top = t[(t.period_end == per) & (t.subsegment == "") & (t.segment != "Total")]
        tot = t[(t.period_end == per) & (t.segment == "Total")].iloc[0]
        assert abs(top.advances_pkr_mn.sum() - tot.advances_pkr_mn) <= 3 and abs(top.npl_pkr_mn.sum() - tot.npl_pkr_mn) <= 3, per
        for p in ["Corporate Sector", "SMEs Sector", "Consumer sector", "Commodity financing"]:
            ch = t[(t.period_end == per) & (t.segment == p) & (t.subsegment != "")]
            par = t[(t.period_end == per) & (t.segment == p) & (t.subsegment == "")].iloc[0]
            assert abs(ch.advances_pkr_mn.sum() - par.advances_pkr_mn) <= 3, (p, per)
    s110 = seg[seg.table.str.contains("1.10")]
    for per in QC_PERIODS:
        a = s110[(s110.period_end == per) & (s110.segment != "Total")].advances_pkr_mn.sum()
        assert abs(a - s110[(s110.period_end == per) & (s110.segment == "Total")].advances_pkr_mn.iloc[0]) <= 5, per
    # cross-check with the separately published bank-group NPL table (Jun-26 column)
    banks = sbp_bank_npl()
    assert banks[(banks.bank_group == "All Banks") & (banks.period_end == "2026-06-30")].npl_pkr_mn.iloc[0] == \
        t[(t.period_end == "2026-06-30") & (t.segment == "Total")].npl_pkr_mn.iloc[0]
    # microfinance banks, Table 4.6 (page 36); period order checked against Table 4.5 gross advances
    mtext = doc[35].get_text()
    adv45 = rows_from_text(mtext.split("Category-wise")[0], 6)
    gross = dict(zip(["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31", "2026-03-31", "2026-06-30"],
                     [r for l, r in adv45 if l.startswith("Advances (Gross)")][0]))
    m46 = rows_from_text(mtext.split("* break-up available")[1], 9)
    for label, v in m46:
        for k, per in enumerate(MFB_PERIODS):
            adv, npl, ir = v[3 * k: 3 * k + 3]
            seg.loc[len(seg)] = {"institutions": "microfinance banks", "table": "SBP Quarterly Compendium Jun-26, Table 4.6 sector-wise (MFBs)",
                                 "segment": label, "subsegment": "", "period_end": per, "advances_pkr_mn": adv,
                                 "npl_pkr_mn": npl, "infection_ratio_pct": ir}
    mt = seg[(seg.institutions == "microfinance banks") & (seg.segment == "Total")]
    for per in MFB_PERIODS:
        assert mt[mt.period_end == per].advances_pkr_mn.iloc[0] == gross[per], per
    USE = {("Consumer sector", "ii. Auto loans"): "car_loan", ("Consumer sector", "iv. Mortgage loans"): "home_loan",
           ("SMEs Sector", ""): "sme_lending", ("Consumer sector", "i. Credit cards"): "bnpl (proxy)",
           ("Consumer sector", "iii. Consumer durable"): "bnpl (proxy)", ("Consumer sector", "v. Other personal loans"): "bnpl (proxy)"}
    seg["infection_ratio_recomputed_pct"] = (100 * seg.npl_pkr_mn / seg.advances_pkr_mn).round(2)
    seg["ratio_consistent"] = (seg.infection_ratio_recomputed_pct - seg.infection_ratio_pct).abs() < 0.1
    bad = seg[~seg.ratio_consistent]
    S["sbp_ratio_inconsistent"] = [f"{r.table.split(', ')[1]} | {r.segment} {r.subsegment} | {r.period_end}: published {r.infection_ratio_pct}, recomputed {r.infection_ratio_recomputed_pct}" for r in bad.itertuples()]
    print("[check] published ratio differs from amounts:", S["sbp_ratio_inconsistent"], flush=True)
    assert len(bad) <= 0.03 * len(seg), "too many inconsistent ratios: column misalignment?"
    seg["gallios_use_case"] = [USE.get((a, b), "") if i == "banks" and "1.9" in tb else "" for i, tb, a, b in
                               zip(seg.institutions, seg.table, seg.segment, seg.subsegment)]
    cols = {"institutions": "banks (scheduled banks) or microfinance banks.", "table": "Source table.",
            "segment": "Segment or sector as labelled by SBP.", "subsegment": "Sub-segment (blank for the segment row).",
            "period_end": "End of quarter (ISO date).", "advances_pkr_mn": "Gross advances outstanding, PKR million.",
            "npl_pkr_mn": "Non-performing loans outstanding, PKR million.",
            "infection_ratio_pct": "NPLs / gross advances x 100, as published.",
            "infection_ratio_recomputed_pct": "100 x npl_pkr_mn / advances_pkr_mn, recomputed from the published amounts.",
            "ratio_consistent": "True if the published and recomputed ratios agree within 0.1 percentage points.",
            "gallios_use_case": "Gallios product the segment corresponds to (blank if none)."}
    write(seg, "pk_sbp_segment_npl_quarterly.csv", "segment x quarter",
          "Advances, non-performing loans and infection ratios of Pakistani banks and microfinance banks by segment and sector.",
          ["sbp_segment_statistics"], cols,
          ["Infection ratio is a stock ratio (NPLs outstanding / advances outstanding) at quarter end, not a cohort default rate.",
           "Published ratios are kept; rows whose ratio does not match the published amounts are marked ratio_consistent = False. Segments sum to the published totals and the Jun-26 total equals the SBP bank-group NPL release."])

    # SME Finance Review (1 page, 3 periods: Jun-25, Mar-26, Jun-26 as printed)
    stext = fitz.open(os.path.join(SEG, "sme_qFR_June_2026.pdf"))[0].get_text()
    srows = rows_from_text(stext, 3)
    tabs, cur, recs = ["Profile", "Facility", "Sector", "Banking cluster", "Islamic SME financing"], 0, []
    for n_row, (label, v) in enumerate(srows):
        if n_row == 5:
            cur = 1  # the profile table has five rows and no total
        for k, per in enumerate(["2025-06-30", "2026-03-31", "2026-06-30"]):
            unit = "percent" if ("%" in label or "Ratio" in label) else ("borrowers" if "Borrowers" in label else "PKR billion")
            recs.append({"table": tabs[cur], "item": label, "period_end": per, "value": v[k], "unit": unit})
        if label == "Total":
            cur += 1
    sme = pd.DataFrame(recs)
    for tb in ["Facility", "Sector", "Banking cluster"]:
        x = sme[sme.table == tb]
        for per in x.period_end.unique():
            y = x[x.period_end == per]
            assert abs(y[y.item != "Total"].value.sum() - y[y.item == "Total"].value.iloc[0]) < 0.6, (tb, per)
    prof = sme[sme.table == "Profile"].set_index(["item", "period_end"]).value
    for per in ["2025-06-30", "2026-03-31", "2026-06-30"]:
        assert prof[("Outstanding SME Financing", per)] == sme[(sme.table == "Facility") & (sme.item == "Total") & (sme.period_end == per)].value.iloc[0]
    write(sme, "pk_sbp_sme_finance.csv", "item x quarter",
          "SBP SME Finance Review (June 2026): SME financing outstanding, NPL ratio, number of SME borrowers and composition.",
          ["sbp_segment_statistics"],
          {"table": "Table of the review.", "item": "Item as labelled by SBP.", "period_end": "End of quarter (ISO date).",
           "value": "Value as published.", "unit": "PKR billion, percent or number of borrowers."},
          ["Based on banks' monthly reports before the revision of the SME definition (note on the review); the SME NPL ratio here differs from Table 1.9 of the Quarterly Compendium."])
    return seg, sme


def sbp_bank_npl():
    if "_banks" in S:
        return S["_banks"]
    text = fitz.open(os.path.join(SBP, "NPLs_Sep-26.pdf"))[0].get_text()
    groups = ["All Banks & DFIs", "All Banks", "All Commercial Banks", "Public Sector Banks", "Local Private Banks",
              "Foreign Banks", "Specialized Banks", "Digital Banks", "DFIs"]
    rows = rows_from_text(text, 6)[: len(groups)]
    assert [r[0] for r in rows] == groups, [r[0] for r in rows]
    recs = []
    for g, v in rows:
        for k, per in enumerate(["2026-06-30", "2026-09-30"]):
            recs.append({"bank_group": g, "period_end": per, "npl_pkr_mn": v[3 * k], "net_npl_pkr_mn": v[3 * k + 1],
                         "net_npl_to_net_loans_pct": v[3 * k + 2]})
    b = pd.DataFrame(recs).set_index(["bank_group", "period_end"])
    for per in ["2026-06-30", "2026-09-30"]:
        n = lambda g: b.loc[(g, per), "npl_pkr_mn"]
        assert abs(n("All Banks & DFIs") - n("All Banks") - n("DFIs")) <= 2
        assert abs(n("All Commercial Banks") - n("Public Sector Banks") - n("Local Private Banks") - n("Foreign Banks")) <= 2
        assert abs(n("All Banks") - n("All Commercial Banks") - n("Specialized Banks") - n("Digital Banks")) <= 2
    S["_banks"] = b.reset_index()
    return S["_banks"]


# =================================================================================== C. SBP credit by borrower (monthly)
def sbp_credit():
    x = pd.read_excel(os.path.join(SBP, "CreditLoans-arch.xls"), sheet_name="Archive ISIC 4", header=None)
    hdr, flag = x.iloc[5], x.iloc[4]
    cols = list(range(2, x.shape[1]))
    per = []
    for c in cols:
        h = hdr[c]
        per.append(pd.Timestamp(h) if not isinstance(h, str) else pd.to_datetime(h.strip(), format="%b-%y"))
    lab = x[1].astype(str).str.strip()
    at = lambda s: lab[lab == s].index[0]
    want = [(at("1.  PRIVATE SECTOR (BUSINESS)"), "Private sector (business)", ""),
            (at("2. TRUST FUNDS AND NON PROFIT ORGANIZATIONS"), "Trust funds and non-profit organizations", ""),
            (at("3. PERSONAL"), "Personal", ""), (at("4.  OTHER"), "Other", "")]
    i_be, i_cf = at("A. Bank  Employees"), at("B. Consumer Financing")
    want += [(i_be, "Personal", "Bank employees"), (i_cf, "Personal", "Consumer financing")]
    for i in range(i_be + 1, i_cf):
        want.append((i, "Personal", "Bank employees: " + re.sub(r"^\d\)\s*", "", lab[i])))
    i = i_cf + 1
    while re.match(r"^\d\)", lab[i]):
        want.append((i, "Personal", "Consumer financing: " + re.sub(r"^\d\)\s*", "", lab[i]))); i += 1
    assert lab[i].startswith("C)"), lab[i]
    want.append((i, "Personal", "Other personal"))
    for i in range(at("1.  PRIVATE SECTOR (BUSINESS)") + 1, at("2. TRUST FUNDS AND NON PROFIT ORGANIZATIONS")):
        if re.match(r"^[A-Q]\. ", lab[i]):
            want.append((i, "Private sector (business)", lab[i][3:].strip()))
    recs = []
    for i, cat, sub in want:
        for c, p in zip(cols, per):
            v = x.iloc[i, c]
            recs.append({"month": p.strftime("%Y-%m"), "category": cat, "subcategory": sub,
                         "outstanding_pkr_mn": float(v) if pd.notna(v) else np.nan,
                         "revision_flag": {"P": "provisional", "R": "revised"}.get(str(flag[c]).strip(), "")})
    cr = pd.DataFrame(recs)
    for m in cr.month.unique():
        y = cr[cr.month == m]
        biz = y[(y.category == "Private sector (business)") & (y.subcategory == "")].outstanding_pkr_mn.iloc[0]
        assert abs(y[(y.category == "Private sector (business)") & (y.subcategory != "")].outstanding_pkr_mn.sum() - biz) < 1, m
        cf = y[y.subcategory == "Consumer financing"].outstanding_pkr_mn.iloc[0]
        assert abs(y[y.subcategory.str.startswith("Consumer financing: ")].outstanding_pkr_mn.sum() - cf) < 1, m
        be = y[y.subcategory == "Bank employees"].outstanding_pkr_mn.iloc[0]
        assert abs(y[y.subcategory.str.startswith("Bank employees: ")].outstanding_pkr_mn.sum() - be) < 1, m
        pe = y[(y.category == "Personal") & (y.subcategory == "")].outstanding_pkr_mn.iloc[0]
        assert abs(y[y.subcategory.isin(["Bank employees", "Consumer financing", "Other personal"])].outstanding_pkr_mn.sum() - pe) < 1, m
    write(cr, "pk_sbp_credit_by_borrower_monthly.csv", "category x month",
          "Outstanding scheduled-bank loans to the private sector by borrower type (ISIC 4 sections for business; personal loans incl. consumer financing by type).",
          ["sbp_aggregate_statistics"],
          {"month": "Month (YYYY-MM), end-of-month position.", "category": "Borrower category.",
           "subcategory": "ISIC 4 section (business); Bank employees / Consumer financing / Other personal and their purposes or types (personal); blank for the category total.",
           "outstanding_pkr_mn": "Outstanding loans, PKR million.", "revision_flag": "provisional or revised as marked by SBP; blank otherwise."},
          ["Business sections sum to the business total; consumer-financing types, bank-employee purposes and the three personal parts sum to their totals in every month (checked)."])
    return cr


# =================================================================================== D. Pakistani e-commerce orders
PAY_GROUP = {"cod": "cash_on_delivery", "cashatdoorstep": "cash_on_delivery",
             "jazzwallet": "mobile_wallet", "Easypay_MA": "mobile_wallet", "mcblite": "mobile_wallet",
             "easypay_voucher": "over_the_counter_voucher", "jazzvoucher": "over_the_counter_voucher",
             "Payaxis": "card_or_online_gateway", "Easypay": "card_or_online_gateway", "bankalfalah": "card_or_online_gateway",
             "apg": "card_or_online_gateway", "ublcreditcard": "card_or_online_gateway", "mygateway": "card_or_online_gateway",
             "internetbanking": "card_or_online_gateway", "productcredit": "store_credit", "customercredit": "store_credit",
             "financesettlement": "other", "marketingexpense": "other"}
STATUS_GROUP = {"complete": "completed", "received": "completed", "closed": "completed",
                "canceled": "cancelled", "order_refunded": "refunded", "refund": "refunded"}


def ecommerce():
    raw = pd.read_csv(ECOM, dtype=str, keep_default_na=False, na_values=[""], low_memory=False)
    S["ecom_raw_rows"] = len(raw)
    d = raw.rename(columns=lambda c: c.strip())
    d = d.apply(lambda s: s.str.strip())
    d = d.replace({"\\N": np.nan, "#REF!": np.nan, "": np.nan})
    out = pd.DataFrame({
        "item_id": d["item_id"], "order_id": d["increment_id"], "customer_id": d["Customer ID"],
        "order_date": pd.to_datetime(d["created_at"], format="%m/%d/%Y", errors="coerce").dt.date.astype(str),
        "status_original": d["status"], "status_group": d["status"].map(STATUS_GROUP).fillna("other_or_pending"),
        "payment_method": d["payment_method"], "payment_group": d["payment_method"].map(PAY_GROUP).fillna("other"),
        "category": d["category_name_1"], "price_pkr": pd.to_numeric(d["price"], errors="coerce"),
        "qty_ordered": pd.to_numeric(d["qty_ordered"], errors="coerce"),
        "grand_total_pkr": pd.to_numeric(d["grand_total"], errors="coerce"),
        "discount_amount_pkr": pd.to_numeric(d["discount_amount"], errors="coerce"),
        "customer_since": d["Customer Since"], "fiscal_year": d["FY"]})
    out["order_date"] = out.order_date.replace("NaT", np.nan)
    S["ecom_bad_dates"] = int(out.order_date.isna().sum())
    S["ecom_unmapped_payment"] = sorted(set(d["payment_method"].dropna()) - set(PAY_GROUP))
    dup = out.duplicated(subset=[c for c in out.columns if c != "item_id"], keep="first")
    out["dq_possible_duplicate"] = dup
    S["ecom_possible_duplicates"] = int(dup.sum())
    out = out[out.item_id.notna()]
    write(out, "pk_ecommerce_orders_clean.csv", "order line",
          "Order lines of a Pakistani e-commerce marketplace (2016-2018) with payment method and order outcome; cleaned.",
          ["pk_ecommerce"],
          {"item_id": "Order-line ID.", "order_id": "Order number (increment_id); one order can have several lines.",
           "customer_id": "Pseudonymous customer number as published.", "order_date": "Order date (ISO), from created_at.",
           "status_original": "Order status as published.",
           "status_group": "completed (complete, received, closed), cancelled (canceled), refunded (order_refunded, refund), other_or_pending.",
           "payment_method": "Payment method as published.",
           "payment_group": "cash_on_delivery, mobile_wallet (JazzCash wallet, Easypaisa mobile account, MCB Lite), over_the_counter_voucher, card_or_online_gateway, store_credit, other.",
           "category": "Top-level product category.", "price_pkr": "Unit price, PKR.", "qty_ordered": "Quantity.",
           "grand_total_pkr": "Line total, PKR.", "discount_amount_pkr": "Discount, PKR.",
           "customer_since": "Month of the customer's first order (YYYY-M) as published.", "fiscal_year": "Pakistani fiscal year (FY17-FY19).",
           "dq_possible_duplicate": "True if identical to an earlier line in every field except item_id (kept)."},
          ["Order cancellation and refund are not credit default; no credit was extended.",
           "Source is a cleaned Hugging Face derivative of the Kaggle dataset; mirror licence CC BY-NC 4.0 (non-commercial)."])
    o = out.copy()
    o["completed"] = o.status_group == "completed"
    o["cancelled"] = o.status_group == "cancelled"
    o["refunded"] = o.status_group == "refunded"
    o["cod"] = o.payment_group == "cash_on_delivery"
    o["wallet"] = o.payment_group.isin(["mobile_wallet", "over_the_counter_voucher"])
    cu = o.groupby("customer_id").agg(
        first_order_date=("order_date", "min"), last_order_date=("order_date", "max"),
        n_orders=("order_id", "nunique"), n_lines=("item_id", "size"), gross_value_pkr=("grand_total_pkr", "sum"),
        completed_share=("completed", "mean"), cancelled_share=("cancelled", "mean"), refunded_share=("refunded", "mean"),
        cod_share=("cod", "mean"), wallet_or_voucher_share=("wallet", "mean"),
        n_categories=("category", "nunique")).reset_index()
    for c in ["completed_share", "cancelled_share", "refunded_share", "cod_share", "wallet_or_voucher_share"]:
        cu[c] = cu[c].round(4)
    write(cu, "pk_ecommerce_customers.csv", "customer",
          "Customer-level behaviour features derived from the cleaned order lines (all shares are over order lines).",
          ["pk_ecommerce"],
          {"customer_id": "Pseudonymous customer number.", "first_order_date": "Earliest order date.", "last_order_date": "Latest order date.",
           "n_orders": "Distinct orders.", "n_lines": "Order lines.", "gross_value_pkr": "Sum of line totals, PKR (all statuses).",
           "completed_share": "Share of lines completed.", "cancelled_share": "Share of lines cancelled.",
           "refunded_share": "Share of lines refunded.", "cod_share": "Share of lines paid cash on delivery.",
           "wallet_or_voucher_share": "Share of lines paid by mobile wallet or over-the-counter voucher.",
           "n_categories": "Distinct product categories bought."},
          ["Behavioural features only; there is no credit outcome."])
    S["ecom_rows"] = len(out); S["ecom_customers"] = len(cu)
    S["ecom_period"] = [out.order_date.min(), out.order_date.max()]
    g = o.groupby("payment_group").agg(n=("item_id", "size"), canc=("cancelled", "sum"), ref=("refunded", "sum"), comp=("completed", "sum"))
    g = g.sort_values("n", ascending=False)
    S["ecom_by_payment"] = {k: {"n": int(r.n), "cancel_pct": round(100 * r.canc / r.n, 1), "refund_pct": round(100 * r.ref / r.n, 1),
                                "complete_pct": round(100 * r.comp / r.n, 1)} for k, r in g.iterrows()}
    S["ecom_cod_share"] = round(100 * o.cod.mean(), 1)
    S["ecom_cancel_overall"] = round(100 * o.cancelled.mean(), 1)
    rows = [[tex(k.replace("_", " ")), f"{int(r.n):,}", f"{100 * r.n / len(o):.1f}", f"{100 * r.comp / r.n:.1f}",
             f"{100 * r.canc / r.n:.1f}", f"{100 * r.ref / r.n:.1f}"] for k, r in g.iterrows()]
    table("tab_pk_ecom", ["Payment group", "Lines", "Share \\%", "Completed \\%", "Cancelled \\%", "Refunded \\%"], rows, "@{}lrrrrr@{}",
          "Pakistani e-commerce order lines by payment group (2016--2018). Cancellation and refund are order outcomes, not credit default.",
          "tab:pk_ecom", wide=True)
    fig, axes = plt.subplots(1, 2, figsize=(7.16, 2.3))
    names = [k.replace("_", " ") for k in g.index]
    ax = axes[0]
    ax.barh(range(len(g))[::-1], 100 * g.n / len(o), color=CAT[0], height=0.6, edgecolor="white")
    ax.set_yticks(range(len(g))[::-1], names)
    ax.set_xlabel("Share of order lines (%)")
    ax.set_title("(a) Payment method", loc="left")
    ax = axes[1]
    y = np.arange(len(g))[::-1]
    for j, (col, lab, colr) in enumerate([("canc", "Cancelled", CAT[1]), ("ref", "Refunded", CAT[4])]):
        p = 100 * g[col] / g.n
        ci = [wilson(k, n) for k, n in zip(g[col], g.n)]
        yy = y + (0.5 - j) * 0.36
        ax.barh(yy, p, 0.34, color=colr, label=lab, edgecolor="white")
        ax.errorbar(p, yy, xerr=[p - [100 * c[0] for c in ci], [100 * c[1] for c in ci] - p], fmt="none", ecolor=INK2, lw=0.7, capsize=1.2)
    ax.set_yticks(y, names)
    ax.set_xlabel("Share of order lines (%), 95% Wilson CI")
    ax.set_title("(b) Order outcome by payment method", loc="left")
    ax.legend(frameon=False, loc="lower right")
    fig.tight_layout()
    save(fig, "fig_pk_ecommerce")


# =================================================================================== E. figures/tables for SBP
def sbp_outputs(seg, sme, cr):
    t = seg[seg.table.str.contains("1.9")]
    m = seg[seg.institutions == "microfinance banks"]
    j26 = t[t.period_end == "2026-06-30"]
    j25 = t[t.period_end == "2025-06-30"]
    lines = [("Corporate Sector", "", "Corporate"), ("SMEs Sector", "", "SME"), ("Agriculture Sector", "", "Agriculture"),
             ("Consumer sector", "", "Consumer (all)"), ("Consumer sector", "i. Credit cards", "\\quad Credit cards"),
             ("Consumer sector", "ii. Auto loans", "\\quad Auto loans"), ("Consumer sector", "iii. Consumer durable", "\\quad Consumer durables"),
             ("Consumer sector", "iv. Mortgage loans", "\\quad Mortgage loans"), ("Consumer sector", "v. Other personal loans", "\\quad Other personal loans"),
             ("Total", "", "All bank advances")]
    rows = []
    for a, b, name in lines:
        r6 = j26[(j26.segment == a) & (j26.subsegment == b)].iloc[0]
        r5 = j25[(j25.segment == a) & (j25.subsegment == b)].iloc[0]
        uc = r6.gallios_use_case.replace("_", "\\_") if r6.gallios_use_case else "--"
        rows.append([name, uc, f"{r6.advances_pkr_mn / 1e3:,.1f}", f"{r6.npl_pkr_mn / 1e3:,.1f}", f"{r5.infection_ratio_pct:.1f}", f"{r6.infection_ratio_pct:.1f}"])
        S.setdefault("sbp_ir", {})[name.replace("\\quad ", "")] = {"jun25": r5.infection_ratio_pct, "jun26": r6.infection_ratio_pct,
                                                                  "adv_bn": round(r6.advances_pkr_mn / 1e3, 1), "npl_bn": round(r6.npl_pkr_mn / 1e3, 1)}
    mt = m[(m.segment == "Total") & (m.period_end == "2026-06-30")].iloc[0]
    rows.append("MID")
    rows.append(["Microfinance banks (all)", "--", f"{mt.advances_pkr_mn / 1e3:,.1f}", f"{mt.npl_pkr_mn / 1e3:,.1f}", "--", f"{mt.infection_ratio_pct:.1f}"])
    S["sbp_ir"]["Microfinance banks"] = {"jun26": mt.infection_ratio_pct}
    table("tab_pk_segments", ["Segment", "Use case", "Advances (PKR bn)", "NPLs (PKR bn)", "IR Jun-25 \\%", "IR Jun-26 \\%"], rows,
          "@{}llrrrr@{}",
          "Pakistani banks' advances, non-performing loans and infection ratio (IR = NPLs / advances) by segment, June 2026 "
          "(SBP Quarterly Compendium, Tables 1.9 and 4.6). Use case: the Gallios product each segment corresponds to.",
          "tab:pk_segments", wide=True, size=r"\footnotesize",
          note="IR is a stock ratio at quarter end, not a cohort default rate, so it is not directly comparable with the adverse-outcome rates of the consolidated datasets.")
    sm = sme[sme.table == "Profile"]
    get = lambda item, per: sm[(sm["item"].str.startswith(item)) & (sm.period_end == per)].value.iloc[0]
    S["sme_review"] = {per: {"outstanding_bn": get("Outstanding SME Financing", per), "npl_pct": get("SME NPLs Ratio", per),
                             "borrowers": int(get("No. of SME Borrowers", per)), "share_pct": get("SME Finance as", per)}
                       for per in ["2025-06-30", "2026-03-31", "2026-06-30"]}

    fig, axes = plt.subplots(1, 2, figsize=(7.16, 2.4), sharey=False)
    xs = pd.to_datetime(QC_PERIODS)
    lab = [p.strftime("%b-%y") for p in xs]
    series = [[("Corporate Sector", "", "Corporate"), ("SMEs Sector", "", "SME"), ("Agriculture Sector", "", "Agriculture"), ("Total", "", "All advances")],
              [("Consumer sector", "i. Credit cards", "Credit cards"), ("Consumer sector", "ii. Auto loans", "Auto loans"),
               ("Consumer sector", "iii. Consumer durable", "Consumer durables"), ("Consumer sector", "iv. Mortgage loans", "Mortgage loans"),
               ("Consumer sector", "v. Other personal loans", "Other personal loans")]]
    for ax, ser, title in zip(axes, series, ["(a) Business segments, banks", "(b) Consumer products, banks"]):
        for k, (a, b, name) in enumerate(ser):
            y = [t[(t.period_end == p) & (t.segment == a) & (t.subsegment == b)].infection_ratio_pct.iloc[0] for p in QC_PERIODS]
            ax.plot(range(5), y, marker="o", ms=3.5, color=CAT[k] if name != "All advances" else "#4d4d4d",
                    ls="--" if name == "All advances" else "-", label=name)
        if ax is axes[0]:
            y = [m[(m.segment == "Total") & (m.period_end == p)].infection_ratio_pct.iloc[0] for p in MFB_PERIODS]
            ax.plot([2, 3, 4], y, marker="s", ms=3.5, color=CAT[4], label="Microfinance banks")
        ax.set_xticks(range(5), lab)
        ax.set_ylabel("Infection ratio (%)")
        ax.set_ylim(0, None)
        ax.set_title(title, loc="left")
        ax.legend(frameon=False, fontsize=6.5, ncol=2, loc="upper right")
    axes[0].set_ylim(0, 21)
    axes[1].set_ylim(0, 10.5)
    fig.tight_layout()
    save(fig, "fig_pk_npl_segments")

    # private credit by borrower (monthly), PKR billion
    fig, ax = plt.subplots(figsize=(3.5, 2.3))
    ser = [("Private sector (business)", "", "Business"), ("Personal", "Consumer financing", "Consumer financing"),
           ("Personal", "Bank employees", "Bank employees")]
    for k, (a, b, name) in enumerate(ser):
        y = cr[(cr.category == a) & (cr.subcategory == b)].sort_values("month")
        ax.plot(pd.to_datetime(y.month), y.outstanding_pkr_mn / 1e3, color=CAT[k], label=name, lw=1.4)
    ax.set_yscale("log")
    ax.set_ylabel("Outstanding (PKR bn, log scale)")
    ax.legend(frameon=False, loc="upper left", bbox_to_anchor=(0.0, 0.8), fontsize=6.5)
    fig.tight_layout()
    save(fig, "fig_pk_credit_mix")
    last = cr.month.max()
    first = cr.month.min()
    v = lambda a, b, mth: cr[(cr.category == a) & (cr.subcategory == b) & (cr.month == mth)].outstanding_pkr_mn.iloc[0] / 1e3
    S["credit_mix"] = {"first": first, "last": last, "business_first": round(v("Private sector (business)", "", first), 1),
                       "business_last": round(v("Private sector (business)", "", last), 1),
                       "consumer_first": round(v("Personal", "Consumer financing", first), 1),
                       "consumer_last": round(v("Personal", "Consumer financing", last), 1)}


# =================================================================================== F. inventory, README, report pieces
def finish():
    inv = pd.read_csv(os.path.join(os.path.dirname(OUT), "consolidated", "dataset_inventory.csv"), dtype=str, keep_default_na=False)
    pk = inv[inv.source_id.str.startswith(("pk_", "pbs_", "sbp_", "wb_enterprise", "wb_findex", "kurosaki"))].copy()
    seg_prov = json.load(open(os.path.join(PROV, "sbp_segment_statistics.json"), encoding="utf8"))
    extra = {c: "" for c in pk.columns}
    extra.update({"source_id": "sbp_segment_statistics", "source_name": "SBP Quarterly Compendium (Jun-26) and SME Finance Review (Jun-26)",
                  "publisher": "State Bank of Pakistan", "original_url": "; ".join(f["url"] for f in seg_prov["files"]),
                  "country": "PAK", "is_pakistan": "True", "market_group": "pakistan", "currency": "PKR",
                  "period": "Quarters Jun-25 to Jun-26", "data_nature": "official aggregate statistics",
                  "status": "downloaded_aggregate_only",
                  "status_reason": "Segment-wise advances, NPLs and infection ratios (banks and MFBs) and SME finance indicators; aggregate, no loan-level outcomes.",
                  "licence": seg_prov["licence_as_stated"], "local_raw_path": "data/external/raw/sbp_segment_statistics",
                  "provenance_file": "data/external/provenance/sbp_segment_statistics.json",
                  "retrieved_at_utc": " .. ".join(sorted({f["retrieved_at_utc"] for f in seg_prov["files"]}))})
    pk = pd.concat([pk, pd.DataFrame([extra])], ignore_index=True)
    used = {"pbs_hies_2024_25": "pk_hies_household_finance.csv", "pk_ecommerce": "pk_ecommerce_orders_clean.csv; pk_ecommerce_customers.csv",
            "sbp_aggregate_statistics": "pk_sbp_credit_by_borrower_monthly.csv; NPL table used for validation",
            "sbp_segment_statistics": "pk_sbp_segment_npl_quarterly.csv; pk_sbp_sme_finance.csv"}
    pk["pakistan_package_files"] = pk.source_id.map(used).fillna("")
    pk.to_csv(os.path.join(OUT, "pakistan_inventory.csv"), index=False)
    pd.DataFrame(DICT).to_csv(os.path.join(OUT, "data_dictionary.csv"), index=False)
    pd.DataFrame(FILES).to_csv(os.path.join(OUT, "file_manifest.csv"), index=False)
    S["pk_sources"] = len(pk)
    S["pk_sources_used"] = int((pk.pakistan_package_files != "").sum())

    # report table: Pakistani files
    desc = {"pk_hies_household_finance.csv": ("PBS HIES 2024--25", "household"),
            "pk_sbp_segment_npl_quarterly.csv": ("SBP Quarterly Compendium", "segment $\\times$ quarter"),
            "pk_sbp_sme_finance.csv": ("SBP SME Finance Review", "item $\\times$ quarter"),
            "pk_sbp_credit_by_borrower_monthly.csv": ("SBP credit by borrower", "category $\\times$ month"),
            "pk_ecommerce_orders_clean.csv": ("PK e-commerce (Kaggle)", "order line"),
            "pk_ecommerce_customers.csv": ("PK e-commerce (derived)", "customer")}
    rows = [[f"\\texttt{{{tex(f['file'])}}}", desc[f["file"]][0], desc[f["file"]][1], f"{f['rows']:,}", f"{f['columns']}"] for f in FILES]
    table("tab_pk_files", ["File (\\texttt{data/pakistan/})", "Source", "Unit", "Rows", "Cols"], rows, "@{}lllrr@{}",
          "Cleaned Pakistani data released in \\texttt{data/pakistan/}. None contains a loan repayment outcome.",
          "tab:pk_files", wide=True)

    md = ["# Pakistani data package (release v2.0.0)", "",
          "Every Pakistani source that is publicly accessible, cleaned into tidy files. **None of these files has loan-level "
          "repayment outcomes**, so they are kept separate from the consolidated loan datasets in `data/consolidated/` and are "
          "never mixed with them. Uses: Pakistani population context, benchmarks (default/infection ratios by product), "
          "alternative-data features, and survey weights for representativeness checks.", "",
          "| File | Unit | Rows | Columns | Source |", "|---|---|---:|---:|---|"]
    for f in FILES:
        md.append(f"| `{f['file']}` | {f['unit']} | {f['rows']:,} | {f['columns']} | {f['sources']} |")
    md += ["", "Also: `data_dictionary.csv` (every field), `metadata/<file>.json` (description, notes, fill counts), "
           "`pakistan_inventory.csv` (all Pakistani sources, status and access route), `file_manifest.csv`.", "",
           "## What is not public (needs partnership and consent)", "",
           "Borrower-level credit data with repayment outcomes: SBP eCIB, licensed private credit bureaus (Credit Bureaus Act 2015), "
           "banks, BNPL and digital lenders, mobile wallets, telcos, utilities and FBR. The World Bank Enterprise Survey Pakistan 2022 "
           "needs an enterprisesurveys.org account, and the Kurosaki & Khan (2012) MFI records are not released. See `pakistan_inventory.csv`.", "",
           "## Cleaning", "",
           "- HIES: sections joined on `hhcode`; Section 9-M Part B pivoted to one column per question code; labels from the Stata value labels; "
           "earnings derived from Section 1-M Part B following the questionnaire (Q5 decides monthly vs annual reporting). No values imputed; "
           "blank loan amounts mean the household reported none.",
           "- SBP PDFs: tables parsed from text; column order taken from the printed headers; every row checked (NPL/advances = ratio), "
           "segments checked against totals, and the June 2026 total checked against SBP's separate NPL release.",
           "- SBP workbook: business ISIC sections and consumer-financing types checked against their totals each month; provisional/revised flags kept.",
           f"- E-commerce: whitespace stripped, `\\N` and `#REF!` set to missing, dates parsed to ISO, statuses and payment methods grouped (mapping in the dictionary), "
           f"{S.get('ecom_possible_duplicates', 0):,} possible duplicates flagged and kept.", "",
           "## Cite", "", "- Pakistan Bureau of Statistics, Household Integrated Economic Survey (HIES) 2024-25, microdata.",
           "- State Bank of Pakistan, Quarterly Compendium: Statistics of the Banking System, June 2026; SME Finance Review, June 2026; "
           "Credit/Loans Classified by Borrowers; Non-Performing Loans, September 2026.",
           "- Pakistan's Largest E-Commerce Dataset (Kaggle, zusmani), via the Hugging Face cleaned mirror (CC BY-NC 4.0).", "",
           "BibTeX: `docs/dataset_report_v2/references.bib` (keys `pbshies2025`, `sbpqc2026`, `sbpsme2026`, `sbpcredit`, `sbpnpl2026`, `pkecommerce`).", "",
           "Rebuild: `python -I apps/ai-core/scripts/consolidate/pakistan_v2.py data/external/raw data/external/provenance data/pakistan docs/dataset_report_v2`", ""]
    open(os.path.join(OUT, "README.md"), "w", encoding="utf8").write("\n".join(md))

    S.pop("_banks", None)
    mac = {"pkHiesHh": f"{S['hies_households']:,}", "pkHiesWeighted": f"{S['hies_weighted_households_m']}",
           "pkDebtShare": f1(S["hies_debt_share"]), "pkDebtLo": f1(S["hies_debt_ci"][0]), "pkDebtHi": f1(S["hies_debt_ci"][1]),
           "pkBorrowShare": f1(S["hies_borrowed_share"]), "pkMedianDebt": f"{S['hies_median_debt_pkr']:,}",
           "pkMedianDti": f"{S['hies_median_dti']:.2f}", "pkPurposeHh": f1(S["hies_purpose_hh_exp_share"]),
           "pkEcomRows": f"{S['ecom_rows']:,}", "pkEcomCustomers": f"{S['ecom_customers']:,}", "pkEcomCod": f1(S["ecom_cod_share"]),
           "pkEcomCancel": f1(S["ecom_cancel_overall"]), "pkSources": str(S["pk_sources"]), "pkSourcesUsed": str(S["pk_sources_used"]),
           "pkIrSme": f1(S["sbp_ir"]["SME"]["jun26"]), "pkIrSmeOld": f1(S["sbp_ir"]["SME"]["jun25"]),
           "pkIrAuto": f1(S["sbp_ir"]["Auto loans"]["jun26"]), "pkIrMortgage": f1(S["sbp_ir"]["Mortgage loans"]["jun26"]),
           "pkIrCards": f1(S["sbp_ir"]["Credit cards"]["jun26"]), "pkIrPersonal": f1(S["sbp_ir"]["Other personal loans"]["jun26"]),
           "pkIrDurable": f1(S["sbp_ir"]["Consumer durables"]["jun26"]), "pkIrAgri": f1(S["sbp_ir"]["Agriculture"]["jun26"]),
           "pkIrAll": f1(S["sbp_ir"]["All bank advances"]["jun26"]), "pkIrAllOld": f1(S["sbp_ir"]["All bank advances"]["jun25"]),
           "pkIrMfb": f1(S["sbp_ir"]["Microfinance banks"]["jun26"]),
           "pkSmeBorrowers": f"{S['sme_review']['2026-06-30']['borrowers']:,}", "pkSmeBorrowersOld": f"{S['sme_review']['2025-06-30']['borrowers']:,}",
           "pkSmeOutstanding": f"{S['sme_review']['2026-06-30']['outstanding_bn']:,.1f}", "pkSmeNpl": f"{S['sme_review']['2026-06-30']['npl_pct']:.2f}",
           "pkSmeNplOld": f"{S['sme_review']['2025-06-30']['npl_pct']:.2f}", "pkSmeShare": f"{S['sme_review']['2026-06-30']['share_pct']:.2f}",
           "pkBizFirst": f"{S['credit_mix']['business_first']:,.0f}", "pkBizLast": f"{S['credit_mix']['business_last']:,.0f}",
           "pkQOne": f1(S["hies_quintile_debt_share"][1]), "pkQFive": f1(S["hies_quintile_debt_share"][5]),
           "pkUrbanDebt": f1(S["hies_groups"]["Urban"]["debt_share"]), "pkRuralDebt": f1(S["hies_groups"]["Rural"]["debt_share"]),
           "pkDebtPunjab": f1(S["hies_groups"]["Punjab"]["debt_share"]), "pkDebtSindh": f1(S["hies_groups"]["Sindh"]["debt_share"]),
           "pkDebtKp": f1(S["hies_groups"]["Khyber Pakhtunkhwa"]["debt_share"]), "pkDebtBaloch": f1(S["hies_groups"]["Balochistan"]["debt_share"]),
           "pkEcomDupl": f"{S['ecom_possible_duplicates']:,}",
           "pkCodCancel": f1(S["ecom_by_payment"]["cash_on_delivery"]["cancel_pct"]), "pkCodRefund": f1(S["ecom_by_payment"]["cash_on_delivery"]["refund_pct"]),
           "pkGatewayCancel": f1(S["ecom_by_payment"]["card_or_online_gateway"]["cancel_pct"]),
           "pkWalletCancel": f1(S["ecom_by_payment"]["mobile_wallet"]["cancel_pct"]),
           "pkConsFirst": f"{S['credit_mix']['consumer_first']:,.1f}", "pkConsLast": f"{S['credit_mix']['consumer_last']:,.1f}"}
    with open(os.path.join(REPORT, "pk_macros.tex"), "w", encoding="utf8") as fh:
        for k, v in mac.items():
            fh.write(f"\\newcommand{{\\{k}}}{{{v}}}\n")
    json.dump(S, open(os.path.join(REPORT, "pk_stats.json"), "w"), indent=1, default=str)
    print("[done]", json.dumps(mac), flush=True)


if __name__ == "__main__":
    hies()
    seg, sme = sbp_segments()
    cr = sbp_credit()
    sbp_outputs(seg, sme, cr)
    ecommerce()
    finish()
