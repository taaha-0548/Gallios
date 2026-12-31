"""Figures, tables and macros for the stand-alone report on the cleaned Pakistani dataset (data/pakistan).

Usage (repository root), after pakistan_v2.py has been run with the same report directory:
    python -I apps/ai-core/scripts/consolidate/pakistan_report_v2.py data/external/raw data/external/provenance data/pakistan docs/pakistan_dataset_report

All analysis uses the cleaned files in data/pakistan; the raw files are read only to count what cleaning changed.
"""
import json
import math
import os
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402
from matplotlib.colors import LinearSegmentedColormap  # noqa: E402
from scipy import stats as ss  # noqa: E402

RAW, PROV, PK, REPORT = sys.argv[1:5]
FIG, TAB = os.path.join(REPORT, "figures"), os.path.join(REPORT, "tables")
os.makedirs(FIG, exist_ok=True)
os.makedirs(TAB, exist_ok=True)
READ = dict(dtype=str, keep_default_na=False, na_values=[""], low_memory=False)
M = {}  # macros
INK, INK2, GRID = "#191919", "#666666", "#e6e6e6"
CAT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#6a4ce2", "#ec4647", "#ee7fac", "#008a17"]
DIV = LinearSegmentedColormap.from_list("div", ["#1757ac", "#84b9f3", "#efefef", "#f39a9a", "#c42f30"])
plt.rcParams.update({
    "font.family": "serif", "font.serif": ["Times New Roman", "Times", "DejaVu Serif"], "font.size": 8,
    "axes.titlesize": 8, "axes.labelsize": 8, "xtick.labelsize": 7, "ytick.labelsize": 7, "legend.fontsize": 7,
    "axes.edgecolor": INK2, "axes.labelcolor": INK, "xtick.color": INK2, "ytick.color": INK2, "text.color": INK,
    "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "axes.axisbelow": True,
    "axes.spines.top": False, "axes.spines.right": False, "lines.linewidth": 1.5, "savefig.bbox": "tight",
    "savefig.dpi": 300, "pdf.fonttype": 42})


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"{name}.{ext}"))
    plt.close(fig)
    print(f"[fig] {name}", flush=True)


def tex(s):
    s = str(s)
    for a, b in [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("$", r"\$"), ("#", r"\#"), ("_", r"\_"),
                 ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"), ("^", r"\textasciicircum{}"),
                 ("<", r"\textless{}"), (">", r"\textgreater{}"), ("|", r"\textbar{}")]:
        s = s.replace(a, b)
    return s


def tt(name):
    return r"\texttt{" + tex(name).replace(r"\_", r"\_\allowbreak{}") + "}"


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


def fmt(x, d=1):
    if x is None or (isinstance(x, float) and not math.isfinite(x)):
        return "--"
    if abs(x) >= 1e6:
        return f"{x / 1e6:,.2f}M"
    if abs(x) >= 100:
        return f"{x:,.0f}"
    return f"{x:,.{d}f}"


def pfmt(p):
    if p == 0 or p < 1e-300:
        return r"$<10^{-300}$"
    e = int(math.floor(math.log10(p)))
    return f"${p / 10 ** e:.1f}\\times10^{{{e}}}$" if p < 1e-3 else f"{p:.3f}"


def wq(x, w, q):
    x, w = np.asarray(x, float), np.asarray(w, float)
    o = np.argsort(x)
    c = np.cumsum(w[o]) / w.sum()
    return float(np.interp(q, c, x[o]))


def wilson(k, n, z=1.96):
    if n <= 0:
        return (math.nan, math.nan)
    p = k / n
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (c - h, c + h)


def wshare(flag, w):
    w = np.asarray(w, float)
    f = np.asarray(flag, float)
    p = (f * w).sum() / w.sum()
    neff = w.sum() ** 2 / (w ** 2).sum()
    lo, hi = wilson(p * neff, neff)
    return 100 * p, 100 * lo, 100 * hi


# ===================================================================================== load the cleaned dataset
def load():
    num = lambda df, cols: df.assign(**{c: pd.to_numeric(df[c], errors="coerce") for c in cols})
    h = pd.read_csv(os.path.join(PK, "pk_hies_household_finance.csv"), **READ)
    hn = [c for c in h.columns if c.endswith("_pkr") or c in ("weight", "household_size", "head_age", "debt_to_annual_earnings")]
    h = num(h, hn)
    for c in ("has_outstanding_loan", "borrowed_last_year", "section_9b_reported"):
        h[c] = h[c] == "True"
    o = pd.read_csv(os.path.join(PK, "pk_ecommerce_orders_clean.csv"), **READ)
    o = num(o, ["price_pkr", "qty_ordered", "grand_total_pkr", "discount_amount_pkr"])
    c = pd.read_csv(os.path.join(PK, "pk_ecommerce_customers.csv"), **READ)
    c = num(c, [x for x in c.columns if x not in ("customer_id", "first_order_date", "last_order_date")])
    s = pd.read_csv(os.path.join(PK, "pk_sbp_segment_npl_quarterly.csv"), **READ)
    s = num(s, ["advances_pkr_mn", "npl_pkr_mn", "infection_ratio_pct", "infection_ratio_recomputed_pct"])
    m = pd.read_csv(os.path.join(PK, "pk_sbp_sme_finance.csv"), **READ)
    m = num(m, ["value"])
    k = pd.read_csv(os.path.join(PK, "pk_sbp_credit_by_borrower_monthly.csv"), **READ)
    k = num(k, ["outstanding_pkr_mn"])
    return h, o, c, s, m, k


# ===================================================================================== overview
def overview():
    man = pd.read_csv(os.path.join(PK, "file_manifest.csv"))
    dic = pd.read_csv(os.path.join(PK, "data_dictionary.csv"))
    M["prFiles"] = len(man)
    M["prFields"] = len(dic)
    M["prRecords"] = f"{int(man.rows.sum()):,}"
    short = {"pk_hies_household_finance.csv": "HIES households", "pk_sbp_segment_npl_quarterly.csv": "SBP segment NPLs",
             "pk_sbp_sme_finance.csv": "SBP SME review", "pk_sbp_credit_by_borrower_monthly.csv": "SBP credit by borrower",
             "pk_ecommerce_orders_clean.csv": "E-commerce order lines", "pk_ecommerce_customers.csv": "E-commerce customers"}
    man["label"] = man.file.map(short)
    fig, axes = plt.subplots(1, 2, figsize=(7.16, 2.0), sharey=True)
    y = np.arange(len(man))[::-1]
    axes[0].barh(y, man.rows, color=CAT[0], height=0.6)
    axes[0].set_xscale("log")
    axes[0].set_yticks(y, man.label)
    axes[0].set_xlabel("Records (log scale)")
    axes[0].set_title("(a) Records per file", loc="left")
    for yy, v in zip(y, man.rows):
        axes[0].text(v * 1.15, yy, f"{v:,}", va="center", fontsize=6.5)
    axes[0].set_xlim(10, man.rows.max() * 20)
    fill = dic.groupby("file").fill_pct.mean().reindex(man.file)
    axes[1].barh(y, man["columns"], color=CAT[0], height=0.6)
    for yy, v, f in zip(y, man["columns"], fill):
        axes[1].text(v + 0.6, yy, f"{v} fields, mean fill {f:.0f}%", va="center", fontsize=6.5)
    axes[1].set_xlim(0, man["columns"].max() * 1.9)
    axes[1].set_xlabel("Fields")
    axes[1].set_title("(b) Fields per file", loc="left")
    fig.tight_layout()
    save(fig, "figp_overview")

    # fill rate of record-level files
    fig, axes = plt.subplots(1, 2, figsize=(7.16, 4.6), gridspec_kw=dict(width_ratios=[1.25, 1]))
    for ax, f, title in [(axes[0], "pk_hies_household_finance.csv", "(a) HIES households"),
                         (axes[1], "pk_ecommerce_orders_clean.csv", "(b) E-commerce order lines")]:
        d = dic[dic.file == f]
        yy = np.arange(len(d))[::-1]
        cols = [CAT[0] if v >= 99.95 else ("#84b9f3" if v >= 50 else "#9a9a9a") for v in d.fill_pct]
        ax.barh(yy, d.fill_pct, color=cols, height=0.7)
        ax.set_yticks(yy, d.field, fontsize=5.8)
        ax.set_xlim(0, 118)
        ax.set_xlabel("Non-missing values (%)")
        ax.set_title(title, loc="left")
        for y1, v in zip(yy, d.fill_pct):
            if v < 99.95:
                ax.text(v + 1, y1, f"{v:.1f}", va="center", fontsize=5.5)
    fig.tight_layout()
    save(fig, "figp_fill")


# ===================================================================================== provenance and sources
def provenance():
    rows = []
    nfiles = 0
    names = {"pbs_hies_2024_25": "PBS HIES 2024--25", "pk_ecommerce": "PK e-commerce",
             "sbp_aggregate_statistics": "SBP statistics", "sbp_segment_statistics": "SBP segment statistics"}
    for sid in names:
        p = json.load(open(os.path.join(PROV, f"{sid}.json"), encoding="utf8"))
        files = p.get("files") or []
        nfiles += len(files)
        big = max(files, key=lambda f: int(f.get("bytes") or 0))
        dates = sorted({str(f.get("retrieved_at_utc") or "")[:10] for f in files} - {""})
        when = (dates[0] if len(dates) == 1 else f"{dates[0]} to {dates[-1]}") if dates else \
            "file date " + str(big.get("file_mtime_utc") or "")[:10]
        host = (p.get("mirror_url") or p.get("landing_page") or p.get("original_url") or "")
        host = host.split("/")[2] if "//" in host else host
        rows.append([names[sid], str(len(files)), f"{sum(int(f.get('bytes') or 0) for f in files) / 2**20:,.1f}", tex(host), tex(when),
                     tt(os.path.basename(str(big.get("file")))), r"\texttt{" + str(big.get("sha256", ""))[:16] + "}"])
    M["prProvFiles"] = nfiles
    table("tabp_provenance", ["Source", "Files", "MiB", "Host", "Retrieved (UTC)", "Largest file", "SHA-256 (prefix)"], rows,
          "@{}lrrllp{4.2cm}l@{}",
          "Provenance of the raw Pakistani files (one JSON record per source in \\texttt{data/external/provenance/}, with URL, size and SHA-256 of every file). The validator re-hashes every file.",
          "tab:pprov", wide=True, size=r"\scriptsize")
    inv = pd.read_csv(os.path.join(PK, "pakistan_inventory.csv"), dtype=str, keep_default_na=False)
    status = {"downloaded_not_consolidated": "collected", "downloaded_aggregate_only": "collected (aggregate)",
              "not_downloaded_external_portal": "account on external portal", "not_downloaded_out_of_scope": "no loan data (not needed)",
              "not_public": "not released", "requires_partnership_consent": "partnership + consent"}
    rows = []
    for _, r in inv.iterrows():
        import re as _re
        reason = _re.split(r"(?<!incl)(?<!e\.g)(?<!approx)\.\s+(?=[A-Z])", r.status_reason.strip())[0].rstrip(".")
        if len(reason) > 230:
            reason = reason[:230].rsplit(" ", 1)[0] + " \u2026"
        rows.append([tex(r.source_name), tex(status.get(r.status, r.status)), tex(reason) + ".",
                     tex(r.pakistan_package_files.replace("; NPL table used for validation", "")) or "--"])
    M["prSourcesCollected"] = int(inv.status.str.startswith("downloaded").sum())
    M["prSourcesPartner"] = int((inv.status == "requires_partnership_consent").sum())
    table("tabp_sources", ["Source", "Status", "Content / reason", "Cleaned file(s)"], rows,
          "@{}>{\\raggedright\\arraybackslash}p{3.6cm}>{\\raggedright\\arraybackslash}p{2.1cm}>{\\raggedright\\arraybackslash}p{6.5cm}>{\\raggedright\\arraybackslash}p{4.4cm}@{}",
          "All Pakistani sources evaluated (\\texttt{data/pakistan/pakistan\\_inventory.csv}), their status and the cleaned files built from them.",
          "tab:psources", wide=True, size=r"\scriptsize")


# ===================================================================================== cleaning log
def cleaning(h, o):
    raw = pd.read_csv(os.path.join(RAW, "pk_ecommerce", "Pakistan Biggest Ecommerce Analysis-Ready Dataset.csv"), **READ)
    ws = int(sum((raw[c].notna() & (raw[c] != raw[c].str.strip())).sum() for c in raw.columns))
    st = raw.apply(lambda s: s.str.strip())
    nN = int((st == "\\N").sum().sum())
    nref = int((st == "#REF!").sum().sum())
    dup = int((o.dq_possible_duplicate == "True").sum())
    other_status = int((o.status_group == "other_or_pending").sum())
    b = pd.read_stata(os.path.join(RAW, "pbs_hies_2024_25", "Stata data", "sec_9b.dta"), convert_categoricals=False)
    bad = int((b.code == 0).sum())
    no9b = int((~h.section_9b_reported).sum())
    zero_earn = int((h.cash_earnings_annual_pkr.fillna(0) <= 0).sum())
    seg = pd.read_csv(os.path.join(PK, "pk_sbp_segment_npl_quarterly.csv"), **READ)
    incons = int((seg.ratio_consistent == "False").sum())
    rows = [
        ["H1", "HIES", "Join household, PSU weight, roster, earnings and Section 9-M Part B files on the household code", f"{len(h):,} households"],
        ["H2", "HIES", "Pivot Section 9-M Part B (one row per question code) to one column per question", f"{len(b):,} rows"],
        ["H3", "HIES", "Drop rows with an undefined question code (code 0, value 0)", f"{bad}"],
        ["H4", "HIES", "Province and urban/rural labels from the Stata value labels (checked against population shares)", f"{len(h):,}"],
        ["H5", "HIES", "Annual cash earnings derived as defined in the questionnaire (Q5--Q13)", f"{int(h.cash_earnings_annual_pkr.notna().sum()):,}"],
        ["H6", "HIES", "Households without Section 9-M Part B kept with blank amounts (no imputation)", f"{no9b}"],
        ["H7", "HIES", "Households with no cash earnings: debt/earnings left blank", f"{zero_earn:,}"],
        ["S1", "SBP", "Parse PDF tables; column order from the printed headers; check segment and sub-segment sums, cross-check totals", "all rows"],
        ["S2", "SBP", "Flag published ratios that disagree with the published amounts (kept as published)", f"{incons}"],
        ["S3", "SBP", "Keep provisional / revised flags of the monthly workbook", f"{int((pd.read_csv(os.path.join(PK, 'pk_sbp_credit_by_borrower_monthly.csv'), **READ).revision_flag.notna()).sum()):,}"],
        ["E1", "E-com.", "Trim leading/trailing whitespace", f"{ws:,}"],
        ["E2", "E-com.", "Set the placeholder \\texttt{\\textbackslash N} to missing", f"{nN:,}"],
        ["E3", "E-com.", "Set the spreadsheet error \\texttt{\\#REF!} to missing", f"{nref:,}"],
        ["E4", "E-com.", "Parse dates to ISO 8601", f"{len(o):,}"],
        ["E5", "E-com.", "Group order statuses (completed / cancelled / refunded / other or pending)", f"{other_status:,} other"],
        ["E6", "E-com.", "Group payment methods (cash on delivery, wallet, voucher, card/gateway, store credit)", f"{len(o):,}"],
        ["E7", "E-com.", "Flag lines identical to another line except the line ID (kept)", f"{dup:,}"],
        ["E8", "E-com.", "Derive customer-level behaviour file", f"{o.customer_id.nunique():,} customers"],
    ]
    M.update({"prEcomWs": f"{ws:,}", "prEcomN": f"{nN:,}", "prEcomRef": f"{nref:,}", "prNoNineB": no9b, "prZeroEarn": f"{zero_earn:,}",
              "prIncons": incons})
    table("tabp_cleaning", ["Rule", "Source", "Action", "Rows / values"], rows,
          "@{}llp{11.6cm}r@{}", "Cleaning rules applied to the Pakistani sources and the number of rows or values each affected. No value was imputed; no record was removed except one invalid survey row.",
          "tab:pclean", wide=True, size=r"\scriptsize")


# ===================================================================================== HIES analysis
def hies(h):
    w = h.weight
    # descriptive statistics (weighted)
    fields = [("household_size", "Household size (persons)"), ("head_age", "Age of head (years)"),
              ("cash_earnings_annual_pkr", "Cash earnings / yr"), ("savings_net_present_pkr", "Net savings"),
              ("gold_jewellery_value_pkr", "Gold and jewellery"), ("loans_outstanding_pkr", "Loans outstanding"),
              ("loans_borrowed_last_year_pkr", "Borrowed last year"), ("loans_repaid_last_year_pkr", "Repaid last year"),
              ("loan_profit_paid_last_year_pkr", "Profit (interest) paid"), ("money_lent_last_year_pkr", "Money lent"),
              ("debt_to_annual_earnings", "Debt / annual earnings (ratio)")]
    rows = []
    for c, lab in fields:
        x = h[c]
        ok = x.notna()
        pos = ok & (x > 0)
        xs, ws = x[ok].to_numpy(), w[ok].to_numpy()
        xp, wp = x[pos].to_numpy(), w[pos].to_numpy()
        share = 100 * wp.sum() / ws.sum() if ws.sum() else math.nan
        rows.append([lab, f"{int(ok.sum()):,}", f"{share:.1f}", fmt(np.average(xs, weights=ws)),
                     fmt(wq(xp, wp, .25)) if len(xp) else "--", fmt(wq(xp, wp, .5)) if len(xp) else "--",
                     fmt(wq(xp, wp, .75)) if len(xp) else "--", fmt(wq(xp, wp, .95)) if len(xp) else "--"])
    table("tabp_hies_desc", ["Variable (PKR unless stated)", "$n$", "$>0$ \\%", "Mean", "P25", "Median", "P75", "P95"], rows,
          "@{}lrrrrrrr@{}",
          "Weighted descriptive statistics of the HIES household file. Mean over all households with a value; percentiles over households with a positive value.",
          "tab:phiesdesc", wide=True)
    # distributions
    fig, axes = plt.subplots(1, 3, figsize=(7.16, 2.1))
    spec = [(h.cash_earnings_annual_pkr, "log$_{10}$ annual cash earnings (PKR)", "(a) Earnings, households with earnings"),
            (h.loans_outstanding_pkr.where(h.has_outstanding_loan), "log$_{10}$ loans outstanding (PKR)", "(b) Debt, indebted households"),
            (h.debt_to_annual_earnings, "log$_{10}$ debt / annual earnings", "(c) Debt burden")]
    for ax, (x, xl, ti) in zip(axes, spec):
        ok = x.notna() & (x > 0)
        lx = np.log10(x[ok])
        lo_, hi_ = np.percentile(lx, [0.2, 99.8])
        ax.set_xlim(lo_ - 0.2, hi_ + 0.2)
        lx = lx.clip(lo_, hi_)
        ax.hist(lx, bins=40, weights=w[ok] / w[ok].sum() * 100, color=CAT[0], edgecolor="white", linewidth=0.3)
        med = math.log10(wq(x[ok], w[ok], .5))
        ax.axvline(med, ymax=0.8, color=CAT[1], lw=1.2, ls="--", label=f"weighted median {10 ** med:,.2f}" if med < 1 else f"weighted median {10 ** med:,.0f}")
        ax.set_xlabel(xl)
        ax.set_title(ti, loc="left")
        ax.set_ylim(0, ax.get_ylim()[1] * 1.3)
        ax.legend(frameon=False, fontsize=6, loc="upper left")
    axes[0].set_ylabel("Households (%, weighted)")
    fig.tight_layout()
    save(fig, "figp_hies_dist")
    # profile of indebtedness
    d = h.copy()
    d["age_band"] = pd.cut(d.head_age, [0, 29, 39, 49, 59, 200], labels=["<30", "30-39", "40-49", "50-59", "60+"])
    d["size_band"] = pd.cut(d.household_size, [0, 3, 5, 7, 9, 100], labels=["1-3", "4-5", "6-7", "8-9", "10+"])
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 2.1), gridspec_kw=dict(width_ratios=[0.6, 1, 1, 1.3]))
    for ax, col, title in [(axes[0], "head_sex", "(a) Sex of head"), (axes[1], "age_band", "(b) Age of head"),
                           (axes[2], "size_band", "(c) Household size")]:
        cats = [c for c in (["male", "female"] if col == "head_sex" else list(d[col].cat.categories))]
        v = [wshare(d[d[col] == c].has_outstanding_loan, d[d[col] == c].weight) for c in cats]
        ax.bar(range(len(cats)), [x[0] for x in v], color=CAT[0], width=0.6)
        ax.errorbar(range(len(cats)), [x[0] for x in v], yerr=[[x[0] - x[1] for x in v], [x[2] - x[0] for x in v]],
                    fmt="none", ecolor=INK2, lw=0.8, capsize=1.5)
        ax.set_xticks(range(len(cats)), [c.title() if col == "head_sex" else c for c in cats])
        ax.set_title(title, loc="left")
        M[f"prDebt{col.replace('_', '').title()}"] = {c: round(x[0], 1) for c, x in zip(cats, v)}
        lab = {"<30": "AgeUnderThirty", "60+": "AgeSixtyPlus", "1-3": "SizeSmall", "10+": "SizeLarge", "male": "Male", "female": "Female"}
        for c_, x in zip(cats, v):
            if c_ in lab:
                M["prDebt" + lab[c_]] = f"{x[0]:.1f}"
    axes[0].set_ylabel("Households with outstanding loan (%)")
    ax = axes[3]
    deb = d[d.has_outstanding_loan & d.loan_purpose.notna()]
    provs = ["Punjab", "Sindh", "Khyber Pakhtunkhwa", "Balochistan"]
    sh = [100 * deb[(deb.province == p) & (deb.loan_purpose == "household_expenditure")].weight.sum() / deb[deb.province == p].weight.sum() for p in provs]
    ax.bar(range(4), sh, color=CAT[0], width=0.6, label="Household expenses")
    ax.bar(range(4), [100 - s for s in sh], bottom=sh, color="#9a9a9a", width=0.6, label="Other")
    ax.set_xticks(range(4), ["Punjab", "Sindh", "KP", "Baloch."])
    ax.set_ylabel("Share of indebted households (%)")
    ax.set_title("(d) Loan purpose by province", loc="left")
    ax.set_ylim(0, 128)
    ax.set_yticks([0, 20, 40, 60, 80, 100])
    ax.legend(frameon=False, fontsize=6, loc="upper center", ncol=2, handlelength=1, columnspacing=0.8)
    fig.tight_layout()
    save(fig, "figp_hies_profile")
    M["prPurposeProv"] = dict(zip(provs, [round(s, 1) for s in sh]))
    for p_, s_ in zip(["Punjab", "Sindh", "Kp", "Balochistan"], sh):
        M["prPurpose" + p_] = f"{s_:.1f}"
    # Spearman correlations
    cols = [("cash_earnings_annual_pkr", "Earnings"), ("household_size", "HH size"), ("head_age", "Head age"),
            ("savings_net_present_pkr", "Savings"), ("gold_jewellery_value_pkr", "Gold"), ("loans_outstanding_pkr", "Debt"),
            ("loans_borrowed_last_year_pkr", "Borrowed"), ("loans_repaid_last_year_pkr", "Repaid"),
            ("loan_profit_paid_last_year_pkr", "Profit paid"), ("money_lent_last_year_pkr", "Lent")]
    X = h[[c for c, _ in cols]].fillna(0)
    rho = X.rank().corr().to_numpy()
    fig, ax = plt.subplots(figsize=(3.5, 3.1))
    im = ax.imshow(rho, cmap=DIV, vmin=-1, vmax=1)
    labs = [l for _, l in cols]
    ax.set_xticks(range(len(labs)), labs, rotation=60, ha="right")
    ax.set_yticks(range(len(labs)), labs)
    ax.grid(False)
    for i in range(len(labs)):
        for j in range(len(labs)):
            ax.text(j, i, f"{rho[i, j]:.2f}", ha="center", va="center", fontsize=5,
                    color="white" if abs(rho[i, j]) > 0.6 else INK)
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.03, label="Spearman $\\rho$")
    fig.tight_layout()
    save(fig, "figp_hies_corr")
    r = pd.DataFrame(rho, index=labs, columns=labs)
    M["prRhoDebtBorrowed"] = f"{r.loc['Debt', 'Borrowed']:.2f}"
    M["prRhoDebtEarn"] = f"{r.loc['Debt', 'Earnings']:.2f}"
    M["prRhoDebtProfit"] = f"{r.loc['Debt', 'Profit paid']:.2f}"
    M["prRhoDebtSavings"] = f"{r.loc['Debt', 'Savings']:.2f}"
    # association tests (weighted shares are descriptive; tests use unweighted counts)
    tab = pd.crosstab(h.province, h.has_outstanding_loan)
    chi2, p, dof, _ = ss.chi2_contingency(tab)
    M["prChiProv"] = f"{chi2:,.0f}"
    M["prPProv"] = pfmt(p)
    M["prCramerProv"] = f"{math.sqrt(chi2 / (tab.values.sum() * (min(tab.shape) - 1))):.2f}"
    tab = pd.crosstab(h.region, h.has_outstanding_loan)
    chi2, p, dof, _ = ss.chi2_contingency(tab)
    M["prPRegion"] = pfmt(p)
    M["prCramerRegion"] = f"{math.sqrt(chi2 / (tab.values.sum() * (min(tab.shape) - 1))):.2f}"
    e = h[h.cash_earnings_annual_pkr > 0]
    u = ss.mannwhitneyu(e[e.has_outstanding_loan].cash_earnings_annual_pkr, e[~e.has_outstanding_loan].cash_earnings_annual_pkr)
    n1, n0 = int(e.has_outstanding_loan.sum()), int((~e.has_outstanding_loan).sum())
    M["prRrbEarn"] = f"{2 * u.statistic / (n1 * n0) - 1:+.2f}"
    M["prPEarn"] = pfmt(u.pvalue)
    M["prMedEarnDebt"] = f"{e[e.has_outstanding_loan].cash_earnings_annual_pkr.median():,.0f}"
    M["prMedEarnNoDebt"] = f"{e[~e.has_outstanding_loan].cash_earnings_annual_pkr.median():,.0f}"


# ===================================================================================== e-commerce analysis
def ecommerce(o, c):
    o = o.copy()
    o["month"] = pd.to_datetime(o.order_date).dt.to_period("M").dt.to_timestamp()
    o["online"] = o.payment_group.isin(["card_or_online_gateway", "mobile_wallet", "over_the_counter_voucher"])
    fig, axes = plt.subplots(1, 2, figsize=(7.16, 2.3))
    groups = [("cash_on_delivery", "Cash on delivery"), ("card_or_online_gateway", "Card / gateway"),
              ("mobile_wallet", "Mobile wallet"), ("over_the_counter_voucher", "OTC voucher")]
    for k, (g, lab) in enumerate(groups):
        x = o[o.payment_group == g].groupby("month").size()
        axes[0].plot(x.index, x.values, color=CAT[k], label=lab, lw=1.2)
    axes[0].set_yscale("log")
    axes[0].set_ylabel("Order lines per month (log)")
    axes[0].set_title("(a) Volume by payment method", loc="left")
    axes[0].legend(frameon=False, fontsize=6, ncol=4, loc="upper center", bbox_to_anchor=(0.5, -0.16), handlelength=1.2, columnspacing=0.8)
    for k, (flag, lab) in enumerate([(False, "Cash on delivery / other"), (True, "Paid online")]):
        x = o[o.online == flag].groupby("month").agg(n=("item_id", "size"), c=("status_group", lambda s: (s == "cancelled").sum()))
        x = x[x.n >= 200]
        axes[1].plot(x.index, 100 * x.c / x.n, color=CAT[k], label=lab, lw=1.2, marker="o", ms=2)
    axes[1].set_ylabel("Cancelled (% of lines)")
    axes[1].set_ylim(0, 100)
    axes[1].set_title("(b) Cancellation rate (months with $\\geq$200 lines)", loc="left")
    axes[1].legend(frameon=False, fontsize=6, ncol=2, loc="upper center", bbox_to_anchor=(0.5, -0.16))
    import matplotlib.dates as mdates
    for ax in axes:
        ax.xaxis.set_major_locator(mdates.MonthLocator(bymonth=[1, 7]))
        ax.xaxis.set_major_formatter(mdates.DateFormatter("%b %Y"))
    fig.tight_layout()
    save(fig, "figp_ecom_time")
    # customers
    fig, axes = plt.subplots(1, 3, figsize=(7.16, 2.2))
    ax = axes[0]
    vc = c.n_orders.clip(upper=20).value_counts().sort_index()
    ax.bar(vc.index, 100 * vc.values / len(c), color=CAT[0], width=0.8)
    ax.set_yscale("log")
    ax.set_xlabel("Orders per customer (20 = 20 or more)")
    ax.set_ylabel("Customers (%, log)")
    ax.set_title("(a) Orders per customer", loc="left")
    ax = axes[1]
    c3 = c[c.n_lines >= 3]
    ax.hist(100 * c3.cancelled_share, bins=20, weights=np.full(len(c3), 100 / len(c3)), color=CAT[0], edgecolor="white", linewidth=0.3)
    ax.set_xlabel("Lines cancelled (%)")
    ax.set_ylabel("Customers (%)")
    ax.set_title("(b) Cancellation share, customers $\\geq$3 lines", loc="left")
    ax = axes[2]
    cat = o.groupby("category").agg(n=("item_id", "size"), comp=("status_group", lambda s: (s == "completed").mean() * 100)).sort_values("comp")
    cat = cat[cat.n >= 1000]
    ax.barh(range(len(cat)), cat.comp, color=CAT[0], height=0.6)
    ax.set_yticks(range(len(cat)), cat.index, fontsize=6)
    ax.set_xlabel("Lines completed (%)")
    ax.set_title("(c) Completion by category", loc="left")
    fig.tight_layout()
    save(fig, "figp_ecom_customers")
    M["prCustOneOrder"] = f"{100 * (c.n_orders == 1).mean():.1f}"
    M["prCustMedianLines"] = f"{c.n_lines.median():.0f}"
    M["prCustThree"] = f"{len(c3):,}"
    M["prCustAllCancelled"] = f"{100 * (c3.cancelled_share == 1).mean():.1f}"
    M["prCustNoneCancelled"] = f"{100 * (c3.cancelled_share == 0).mean():.1f}"
    M["prCatBest"] = tex(cat.index[-1]); M["prCatBestPct"] = f"{cat.comp.iloc[-1]:.1f}"
    M["prCatWorst"] = tex(cat.index[0]); M["prCatWorstPct"] = f"{cat.comp.iloc[0]:.1f}"
    rows = []
    for col, lab in [("n_orders", "Orders"), ("n_lines", "Order lines"), ("gross_value_pkr", "Gross value (PKR)"),
                     ("completed_share", "Completed share"), ("cancelled_share", "Cancelled share"), ("refunded_share", "Refunded share"),
                     ("cod_share", "Cash-on-delivery share"), ("wallet_or_voucher_share", "Wallet/voucher share"), ("n_categories", "Categories")]:
        x = c[col]
        rows.append([lab, f"{int(x.notna().sum()):,}", fmt(x.mean(), 2), fmt(x.std(), 2), fmt(x.quantile(.25), 2), fmt(x.median(), 2),
                     fmt(x.quantile(.75), 2), fmt(x.max(), 2)])
    table("tabp_cust_desc", ["Feature", "$n$", "Mean", "SD", "P25", "Median", "P75", "Max"], rows, "@{}lrrrrrrr@{}",
          "Descriptive statistics of the customer-level e-commerce features (\\texttt{pk\\_ecommerce\\_customers.csv}).", "tab:pcust",
          size=r"\scriptsize\setlength{\tabcolsep}{2.5pt}")


# ===================================================================================== SBP analysis
def sbp(s, m, k):
    t = s[s.table.str.contains("1.10")]
    j6 = t[(t.period_end == "2026-06-30") & (t.segment != "Total")].set_index("segment")
    j5 = t[(t.period_end == "2025-06-30") & (t.segment != "Total")].set_index("segment")
    j6 = j6.sort_values("infection_ratio_pct")
    fig, ax = plt.subplots(figsize=(3.5, 3.3))
    y = np.arange(len(j6))
    ax.barh(y, j6.infection_ratio_pct, color=CAT[0], height=0.6, label="Jun-26")
    ax.scatter(j5.loc[j6.index].infection_ratio_pct, y, color=CAT[1], s=10, zorder=3, label="Jun-25")
    ax.set_yticks(y, [x.strip() for x in j6.index], fontsize=6)
    ax.set_xlabel("Infection ratio (%)")
    ax.legend(frameon=False, loc="lower right")
    fig.tight_layout()
    save(fig, "figp_sbp_sectors")
    M["prSectorTop"] = tex(j6.index[-1].strip()); M["prSectorTopPct"] = f"{j6.infection_ratio_pct.iloc[-1]:.1f}"
    M["prSectorLow"] = tex(j6.index[0].strip()); M["prSectorLowPct"] = f"{j6.infection_ratio_pct.iloc[0]:.1f}"
    ind = j6.loc["Individuals"]
    M["prIndividualsPct"] = f"{ind.infection_ratio_pct:.1f}"
    # SME review composition
    fig, axes = plt.subplots(1, 2, figsize=(7.16, 2.2))
    pers = ["2025-06-30", "2026-03-31", "2026-06-30"]
    labs = ["Jun-25", "Mar-26", "Jun-26"]
    for ax, tb, title in [(axes[0], "Facility", "(a) By facility"), (axes[1], "Sector", "(b) By SME sector")]:
        x = m[(m.table == tb) & (m["item"] != "Total")]
        items = list(dict.fromkeys(x["item"]))
        for kk, it in enumerate(items):
            v = [x[(x["item"] == it) & (x.period_end == p)].value.iloc[0] for p in pers]
            ax.bar(np.arange(3) + (kk - (len(items) - 1) / 2) * 0.26, v, 0.24, color=CAT[kk], label=it)
        ax.set_xticks(range(3), labs)
        ax.set_ylabel("Outstanding (PKR bn)")
        ax.set_title(title, loc="left")
        ax.legend(frameon=False, fontsize=6, loc="upper left")
    fig.tight_layout()
    save(fig, "figp_sbp_sme")
    # consumer financing by type (from the cleaned monthly file)
    cf = k[k.subcategory.str.startswith("Consumer financing: ", na=False)].copy()
    cf["type"] = cf.subcategory.str.replace("Consumer financing: ", "", regex=False).str.strip()
    cf["type"] = cf["type"].replace({"For house building": "House building", "For transport i.e. purchase of car etc": "Transport (car)",
                                     "Consumers durable": "Consumer durables"})
    fig, ax = plt.subplots(figsize=(3.5, 2.6))
    prov_m = pd.to_datetime(cf[cf.revision_flag.fillna("").str.contains("rovisional")].month.unique())
    if len(prov_m):
        ax.axvspan(prov_m.min() - pd.Timedelta(days=15), prov_m.max() + pd.Timedelta(days=15), color="#e6e6e6", lw=0)
        ax.text(prov_m.min() - pd.Timedelta(days=20), 120, "provisional", rotation=90, fontsize=5.5, color=INK2, ha="right", va="bottom")
    for kk, (ty, g) in enumerate(cf.groupby("type", sort=False)):
        g = g.sort_values("month")
        ax.plot(pd.to_datetime(g.month), g.outstanding_pkr_mn / 1e3, color=CAT[kk], label=ty, lw=1.3)
    ax.set_ylabel("Outstanding (PKR bn)")
    ax.legend(frameon=False, fontsize=6, ncol=3, loc="upper center", bbox_to_anchor=(0.5, -0.1), handlelength=1.2, columnspacing=0.8)
    fig.tight_layout()
    save(fig, "figp_consumer_types")


# ===================================================================================== data dictionary (all files)
def dictionary():
    dic = pd.read_csv(os.path.join(PK, "data_dictionary.csv"), dtype=str, keep_default_na=False)
    L = [r"{\scriptsize\setlength{\tabcolsep}{3pt}",
         r"\begin{longtable}{@{}>{\raggedright\arraybackslash}p{3.6cm}>{\raggedright\arraybackslash}p{1.1cm}>{\raggedright\arraybackslash}p{10.2cm}r@{}}",
         r"\caption{Data dictionary of the cleaned Pakistani dataset (all files and fields; also in \texttt{data/pakistan/data\_dictionary.csv}). Fill: share of non-missing values.}\label{tab:pdict}\\",
         r"\toprule", r"Field & Type & Description & Fill \% \\", r"\midrule", r"\endfirsthead",
         r"\toprule", r"Field & Type & Description & Fill \% \\", r"\midrule", r"\endhead", r"\bottomrule", r"\endfoot"]
    for f, g in dic.groupby("file", sort=False):
        L.append(rf"\multicolumn{{4}}{{@{{}}l}}{{\textit{{{tex(f)}}}}}\\[1pt]")
        for _, r in g.iterrows():
            L.append(f"{tt(r.field)} & {tex(r.type)} & {tex(r.description)} & {float(r.fill_pct):.1f} \\\\")
    L.append(r"\end{longtable}}")
    open(os.path.join(TAB, "tabp_dictionary.tex"), "w", encoding="utf8").write("\n".join(L) + "\n")


def main():
    h, o, c, s, m, k = load()
    overview()
    provenance()
    cleaning(h, o)
    hies(h)
    ecommerce(o, c)
    sbp(s, m, k)
    dictionary()
    with open(os.path.join(REPORT, "pr_macros.tex"), "w", encoding="utf8") as fh:
        for key, v in M.items():
            if isinstance(v, dict):
                continue  # dicts are kept in pr_stats.json; explicit macros are written for the values cited
            else:
                fh.write(f"\\newcommand{{\\{key}}}{{{v}}}\n")
    json.dump(M, open(os.path.join(REPORT, "pr_stats.json"), "w"), indent=1, default=str)
    print("[done]", json.dumps(M, default=str)[:1500], flush=True)


if __name__ == "__main__":
    main()
