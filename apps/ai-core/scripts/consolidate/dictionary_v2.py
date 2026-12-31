"""Data dictionary, per-source research files, citations and README for the cleaned v2 release.

Usage (repository root):
    python -I apps/ai-core/scripts/consolidate/dictionary_v2.py data/consolidated docs/dataset_report_v2

Reads   data/consolidated/cleaned/<use_case>_clean.csv, metadata/*.json, dataset_inventory.csv,
        cleaned/cleaning_log.json and <report>/references.bib.
Writes  cleaned/data_dictionary.csv            one row per (use case, field)
        cleaned/data_dictionary_by_source.csv  one row per (use case, source, field) with fill and range
        cleaned/by_source/<use_case>__<source_id>.csv  rows of one source, only the fields it provides
        cleaned/sources_and_citations.csv, cleaned/references.bib (copy), cleaned/README.md
        <report>/tables/tab_dictionary.tex, tab_native.tex, tab_files.tex
        <report>/figures/fig_fields.pdf|png, <report>/dict_macros.tex
Nothing is imputed or changed: values are copied as strings from the cleaned files.
"""
import csv
import json
import math
import os
import re
import shutil
import sys

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

CONS, REPORT = sys.argv[1], sys.argv[2]
CLEAN = os.path.join(CONS, "cleaned")
BYSRC = os.path.join(CLEAN, "by_source")
FIG, TAB = os.path.join(REPORT, "figures"), os.path.join(REPORT, "tables")
UCS = ["bnpl", "car_loan", "home_loan", "sme_lending"]
UC_LABEL = {"bnpl": "BNPL", "car_loan": "Car loan", "home_loan": "Home loan", "sme_lending": "SME lending"}
UC_SHORT = {"bnpl": "B", "car_loan": "C", "home_loan": "H", "sme_lending": "S"}
READ = dict(dtype=str, keep_default_na=False, na_values=[""], low_memory=False)
CHUNK = 200_000
DISTINCT_CAP = 50

SRC = {  # same order and colours as eda_v2.py
    "home_credit": ("Home Credit", "#257de0"),
    "lt_vehicle_loan": ("L&T vehicle", "#f47230"),
    "lending_club_2007_2018": ("LendingClub", "#00b894"),
    "prosper_loans": ("Prosper", "#f2a600"),
    "sba_national": ("SBAnational", "#ee7fac"),
    "sba_foia_7a": ("SBA 7(a) FOIA", "#008a17"),
    "sba_foia_504": ("SBA 504 FOIA", "#6a4ce2"),
    "uci_south_german_credit": ("South German", "#ec4647"),
}
ORDER = list(SRC)
PREFIX = {  # native prefix -> (sources, label, colour, bib keys)
    "hc": (["home_credit"], "Home Credit", SRC["home_credit"][1], ["homecredit"]),
    "lt": (["lt_vehicle_loan"], "L&T vehicle", SRC["lt_vehicle_loan"][1], ["lt2019"]),
    "lc": (["lending_club_2007_2018"], "LendingClub", SRC["lending_club_2007_2018"][1], ["lendingclub"]),
    "prosper": (["prosper_loans"], "Prosper", SRC["prosper_loans"][1], ["prosper"]),
    "sbanat": (["sba_national"], "SBAnational", SRC["sba_national"][1], ["li2018sba", "sbanational"]),
    "sbafoia": (["sba_foia_7a", "sba_foia_504"], "SBA 7(a) and 504 FOIA", SRC["sba_foia_7a"][1], ["sbafoia"]),
    "sgc": (["uci_south_german_credit"], "South German", SRC["uci_south_german_credit"][1], ["uci573", "groemping2019"]),
}
CITE = {  # source -> (bib keys, plain-text citation built from references.bib)
    "home_credit": (["homecredit"], "Home Credit Group, \"Home Credit Default Risk,\" Kaggle competition, 2018. https://www.kaggle.com/c/home-credit-default-risk"),
    "uci_south_german_credit": (["uci573", "groemping2019"], "U. Groemping, \"South German Credit (UPDATE),\" UCI Machine Learning Repository, dataset 573, https://archive.ics.uci.edu/dataset/573/south+german+credit+update; and U. Groemping, \"South German Credit Data: Correcting a Widely Used Data Set,\" Reports in Mathematics, Physics and Chemistry 4/2019, Beuth University of Applied Sciences Berlin, 2019."),
    "lt_vehicle_loan": (["lt2019"], "L&T Financial Services and Analytics Vidhya, \"Vehicle Loan Default Prediction,\" hackathon dataset via Kaggle, 2019. https://www.kaggle.com/datasets/avikpaul4u/vehicle-loan-default-prediction"),
    "lending_club_2007_2018": (["lendingclub"], "LendingClub, \"All Lending Club Loan Data: Accepted Loans 2007-2018Q4,\" Kaggle dataset wordsforthewise/lending-club. https://www.kaggle.com/datasets/wordsforthewise/lending-club"),
    "prosper_loans": (["prosper"], "Prosper Marketplace, \"Prosper Loan Data 2005-2014,\" redistributed by Udacity. https://s3.amazonaws.com/udacity-hosted-downloads/ud651/prosperLoanData.csv"),
    "sba_national": (["li2018sba", "sbanational"], "M. Li, A. Mickel and S. Taylor, \"'Should This Loan be Approved or Denied?': A Large Dataset with Class Assignment Guidelines,\" Journal of Statistics Education 26(1):55-66, 2018, doi:10.1080/10691898.2018.1434342; data: https://www.kaggle.com/datasets/mirbektoktogaraev/should-this-loan-be-approved-or-denied"),
    "sba_foia_7a": (["sbafoia"], "U.S. Small Business Administration, \"7(a) & 504 FOIA Data,\" data as of 2026-09-30. https://data.sba.gov/dataset/7a-504-foia"),
    "sba_foia_504": (["sbafoia"], "U.S. Small Business Administration, \"7(a) & 504 FOIA Data,\" data as of 2026-09-30. https://data.sba.gov/dataset/7a-504-foia"),
}
CLEAN_RULE = {  # field -> cleaning rule that changes its values
    "borrower_income": "R03", "loan_term_months": "R04", "interest_rate_pct": "R05", "naics_code": "R06",
    "hc__DAYS_EMPLOYED": "R07", "hc__CODE_GENDER": "R08", "lt__PERFORM_CNS.SCORE": "R09",
    "lt__AVERAGE.ACCT.AGE": "R10", "lt__CREDIT.HISTORY.LENGTH": "R10", "lt__Date.of.Birth": "R11",
    "sbanat__RevLineCr": "R12", "sbanat__LowDoc": "R12", "sbanat__NewExist": "R12", "sbanat__UrbanRural": "R12",
    "sbanat__DisbursementGross": "R13", "sbafoia__BusinessAge": "R14",
}
FLAG_RULE = {"dq_income_nonpositive": "R03", "dq_term_nonpositive": "R04", "dq_rate_nonpositive": "R05",
             "dq_hc_days_employed_sentinel": "R07", "dq_lt_no_bureau_score": "R09", "dq_possible_duplicate": "R15"}
UNIT = {
    "loan_amount": "original currency (currency_iso4217)", "borrower_income": "original currency; period in borrower_income_period",
    "goods_price": "original currency", "vehicle_asset_value": "original currency (INR)", "guaranteed_amount": "USD",
    "loan_term_months": "months", "interest_rate_pct": "percent", "ltv_pct": "percent",
    "origination_date": "ISO 8601 date", "target_default": "0 = repaid/good, 1 = adverse", "is_pakistan": "boolean",
    "lt__AVERAGE.ACCT.AGE": "months (after R10)", "lt__CREDIT.HISTORY.LENGTH": "months (after R10)",
    "lt__Date.of.Birth": "ISO 8601 date (after R11)", "sbanat__DisbursementGross": "USD (after R13)",
}
EXTRA = {"goods_price", "vehicle_asset_value", "ltv_pct", "guaranteed_amount", "naics_code"}
DATE_RE = r"^\d{4}-\d{2}-\d{2}"


def is_code(col):
    name = col.split("__")[-1]
    return bool(re.search(r"(ID$|_id$|^id$|Zip|FDIC|District|FY$|Year$|Code$|NAICS|naics|pincode|Number$|^SK_ID)", name))


def group_of(col, meta_group):
    if col.startswith("dq_"):
        return "dq_flag"
    if col in EXTRA:
        return "product_specific"
    return meta_group or "core"


def new_stat():
    return {"nn": 0, "num": 0, "intok": True, "mn": math.inf, "mx": -math.inf, "dates": 0, "true": 0,
            "distinct": set(), "ex": []}


def update(st, s):
    s = s.dropna()
    n = len(s)
    if n == 0:
        return
    st["nn"] += n
    v = pd.to_numeric(s, errors="coerce")
    ok = v.notna()
    k = int(ok.sum())
    if k:
        vv = v[ok].to_numpy(dtype=float)
        st["num"] += k
        st["mn"] = min(st["mn"], float(vv.min()))
        st["mx"] = max(st["mx"], float(vv.max()))
        if st["intok"] and not np.all(np.isfinite(vv) & (np.floor(vv) == vv)):
            st["intok"] = False
    if k < n:
        st["dates"] += int(s[~ok].str.match(DATE_RE).sum())
    st["true"] += int(s.isin(["True", "true", "1"]).sum())
    if st["distinct"] is not None:
        u = s.unique()
        st["distinct"].update(u[: DISTINCT_CAP + 1].tolist())
        if len(st["distinct"]) > DISTINCT_CAP:
            st["distinct"] = None
    if len(st["ex"]) < 3:
        for x in s.unique()[:3]:
            if x not in st["ex"] and len(st["ex"]) < 3:
                st["ex"].append(x)


def merge(stats):
    out = new_stat()
    for st in stats:
        out["nn"] += st["nn"]; out["num"] += st["num"]; out["dates"] += st["dates"]; out["true"] += st["true"]
        out["intok"] = out["intok"] and st["intok"]
        out["mn"] = min(out["mn"], st["mn"]); out["mx"] = max(out["mx"], st["mx"])
        if out["distinct"] is not None:
            if st["distinct"] is None:
                out["distinct"] = None
            else:
                out["distinct"] |= st["distinct"]
                if len(out["distinct"]) > DISTINCT_CAP:
                    out["distinct"] = None
        for x in st["ex"]:
            if x not in out["ex"] and len(out["ex"]) < 3:
                out["ex"].append(x)
    return out


def vtype(col, st):
    if st["nn"] == 0:
        return "empty"
    d = st["distinct"]
    if d is not None and d <= {"True", "False", "true", "false"}:
        return "boolean"
    if st["num"] == st["nn"]:
        if d is not None and d <= {"0", "1"}:
            return "binary"
        if is_code(col):
            return "code"
        return "integer" if st["intok"] else "decimal"
    if st["dates"] == st["nn"]:
        return "date"
    if d is not None:
        return "categorical"
    return "text"


def ink_on(hexcol):
    """Text colour with the higher contrast on a fill (WCAG relative luminance)."""
    rgb = [int(hexcol[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    lum = sum(w * (c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4) for w, c in zip((0.2126, 0.7152, 0.0722), rgb))
    return "#191919" if (lum + 0.05) / 0.0625 > 1.05 / (lum + 0.05) else "white"


def num_s(x):
    if x is None or not math.isfinite(x):
        return ""
    return str(int(x)) if float(x).is_integer() else f"{x:.6g}"


def tex(s):
    s = str(s)
    for a, b in [("\\", r"\textbackslash{}"), ("&", r"\&"), ("%", r"\%"), ("$", r"\$"), ("#", r"\#"), ("_", r"\_"),
                 ("{", r"\{"), ("}", r"\}"), ("~", r"\textasciitilde{}"), ("^", r"\textasciicircum{}"),
                 ("<", r"\textless{}"), (">", r"\textgreater{}"), ("|", r"\textbar{}")]:
        s = s.replace(a, b)
    return s


def texfield(name):
    """Typewriter field name that may break after underscores and dots."""
    return r"\texttt{" + tex(name).replace(r"\_", r"\_\allowbreak{}").replace(".", r".\allowbreak{}") + "}"


def main():
    os.makedirs(BYSRC, exist_ok=True)
    log = json.load(open(os.path.join(CLEAN, "cleaning_log.json"), encoding="utf8"))
    rule_text = {k.split("_")[0]: v for k, v in log["rules"].items()}
    meta = {uc: json.load(open(os.path.join(CONS, "metadata", f"{uc}_metadata.json"), encoding="utf8")) for uc in UCS}
    inv = {r["source_id"]: r for r in csv.DictReader(open(os.path.join(CONS, "dataset_inventory.csv"), encoding="utf-8"))}

    # ------------------------------------------------------------------ pass 1: statistics
    S, rows, header = {}, {}, {}
    for uc in UCS:
        path = os.path.join(CLEAN, f"{uc}_clean.csv")
        S[uc], rows[uc] = {}, {}
        for ch in pd.read_csv(path, chunksize=CHUNK, **READ):
            header[uc] = list(ch.columns)
            for src, g in ch.groupby("source_id", sort=False):
                st = S[uc].setdefault(src, {c: new_stat() for c in ch.columns})
                rows[uc][src] = rows[uc].get(src, 0) + len(g)
                nn = g.notna().sum()
                for c in ch.columns:
                    if nn[c]:
                        update(st[c], g[c])
        print(f"[stats] {uc}: {sum(rows[uc].values()):,} rows, {len(header[uc])} columns", flush=True)
    for col in list(CLEAN_RULE) + list(FLAG_RULE):
        if not any(col in header[uc] for uc in UCS):
            print(f"[warn] mapped field {col} not found in any cleaned file", flush=True)

    # ------------------------------------------------------------------ data dictionary CSVs
    dict_rows, by_src_rows = [], []
    for uc in UCS:
        mcols = {c["name"]: c for c in meta[uc]["columns"]}
        n_uc = sum(rows[uc].values())
        for col in header[uc]:
            m = mcols.get(col, {})
            grp = group_of(col, m.get("group"))
            per = {s: S[uc][s][col] for s in S[uc]}
            agg = merge(per.values())
            prov = [s for s in ORDER if s in per and per[s]["nn"] > 0]
            if grp == "dq_flag":
                r = FLAG_RULE[col]
                desc = f"Data-quality flag set by cleaning rule {r} (True = this row was changed or flagged). {rule_text[r]}"
                prov = [s for s in ORDER if s in per]
            else:
                desc = m.get("description", "")
            note = ""
            if col in CLEAN_RULE:
                r = CLEAN_RULE[col]
                note = f"{r}: {rule_text[r]}"
            rows_prov = sum(rows[uc][s] for s in prov)
            dist = agg["distinct"]
            numeric = vtype(col, agg) in ("integer", "decimal", "code", "binary")
            dict_rows.append({
                "use_case": uc, "field": col, "group": grp, "value_type": vtype(col, agg),
                "unit_or_domain": UNIT.get(col, "as published by the source" if grp.startswith("native") else ""),
                "description": desc, "cleaning_applied": note,
                "provided_by_sources": ";".join(prov),
                "non_null": agg["nn"], "rows_in_use_case": n_uc,
                "fill_pct_all_rows": round(100 * agg["nn"] / n_uc, 2) if n_uc else "",
                "fill_pct_providing_sources": round(100 * agg["nn"] / rows_prov, 2) if rows_prov else "",
                "n_distinct": len(dist) if dist is not None else f">{DISTINCT_CAP}",
                "min": num_s(agg["mn"]) if numeric else "", "max": num_s(agg["mx"]) if numeric else "",
                "example_values": " | ".join(agg["ex"]) if grp != "dq_flag" else "False | True",
            })
            for s in ORDER:
                if s not in per:
                    continue
                st = per[s]
                numeric_s = vtype(col, st) in ("integer", "decimal", "code", "binary")
                by_src_rows.append({
                    "use_case": uc, "source_id": s, "field": col, "group": grp, "value_type": vtype(col, st),
                    "non_null": st["nn"], "rows": rows[uc][s], "fill_pct": round(100 * st["nn"] / rows[uc][s], 2),
                    "true_count": st["true"] if grp == "dq_flag" else "",
                    "n_distinct": (len(st["distinct"]) if st["distinct"] is not None else f">{DISTINCT_CAP}") if st["nn"] else 0,
                    "min": num_s(st["mn"]) if numeric_s else "", "max": num_s(st["mx"]) if numeric_s else "",
                })
    pd.DataFrame(dict_rows).to_csv(os.path.join(CLEAN, "data_dictionary.csv"), index=False)
    pd.DataFrame(by_src_rows).to_csv(os.path.join(CLEAN, "data_dictionary_by_source.csv"), index=False)
    print(f"[dict] {len(dict_rows)} use-case fields, {len(by_src_rows)} source fields", flush=True)

    # ------------------------------------------------------------------ pass 2: per-source research files
    files = []
    for uc in UCS:
        keep = {}
        for s in S[uc]:
            keep[s] = [c for c in header[uc]
                       if (c.startswith("dq_") and S[uc][s][c]["true"] > 0) or (not c.startswith("dq_") and S[uc][s][c]["nn"] > 0)]
        tmp = {s: os.path.join(BYSRC, f"{uc}__{s}.csv.part") for s in S[uc]}
        first = {s: True for s in S[uc]}
        for ch in pd.read_csv(os.path.join(CLEAN, f"{uc}_clean.csv"), chunksize=CHUNK, **READ):
            for s, g in ch.groupby("source_id", sort=False):
                g[keep[s]].to_csv(tmp[s], mode="w" if first[s] else "a", header=first[s], index=False)
                first[s] = False
        for s in [x for x in ORDER if x in S[uc]]:
            final = tmp[s][:-5]
            if os.path.exists(final):
                os.remove(final)
            os.replace(tmp[s], final)
            n = sum(len(c) for c in pd.read_csv(final, usecols=["record_uid"], chunksize=CHUNK, **READ))
            with open(final, "rb") as fh:
                nul = any(b"\x00" in blk for blk in iter(lambda: fh.read(1 << 24), b""))
            assert n == rows[uc][s] and not nul, f"integrity failure in {final}: {n} vs {rows[uc][s]}, NUL={nul}"
            files.append({"file": f"by_source/{uc}__{s}.csv", "use_case": uc, "source_id": s, "rows": n,
                          "columns": len(keep[s]), "mb": os.path.getsize(final) / 2**20})
            print(f"[file] {uc}__{s}: {n:,} rows, {len(keep[s])} columns", flush=True)
    combined = [{"file": f"{uc}_clean.csv", "use_case": uc, "source_id": "all", "rows": sum(rows[uc].values()),
                 "columns": len(header[uc]), "mb": os.path.getsize(os.path.join(CLEAN, f"{uc}_clean.csv")) / 2**20}
                for uc in UCS]
    pd.DataFrame(combined + files).to_csv(os.path.join(CLEAN, "file_manifest.csv"), index=False)

    # ------------------------------------------------------------------ sources and citations
    cit = []
    for s in ORDER:
        r = inv[s]
        cit.append({"source_id": s, "source_name": r["source_name"], "publisher": r["publisher"],
                    "country": r["country"], "currency": r["currency"], "period": r["period"],
                    "records_in_release": sum(rows[uc].get(s, 0) for uc in UCS),
                    "use_cases": ";".join(uc for uc in UCS if s in rows[uc]),
                    "original_url": r["original_url"], "mirror_downloaded": r["download_url_or_mirror"],
                    "retrieved_at_utc": r["retrieved_at_utc"], "licence": r["licence"],
                    "provenance_file": r["provenance_file"], "bibtex_keys": ";".join(CITE[s][0]), "citation": CITE[s][1]})
    pd.DataFrame(cit).to_csv(os.path.join(CLEAN, "sources_and_citations.csv"), index=False)
    shutil.copyfile(os.path.join(REPORT, "references.bib"), os.path.join(CLEAN, "references.bib"))

    # ------------------------------------------------------------------ LaTeX: core dictionary (longtable)
    D = pd.DataFrame(dict_rows)
    core_order = []
    for uc in UCS:
        for c in [c["name"] for c in meta[uc]["columns"] if c["group"] == "core"] + [h for h in header[uc] if h.startswith("dq_")]:
            if c not in core_order:
                core_order.append(c)
    rank = {"core": 0, "product_specific": 1, "dq_flag": 2}
    core_order.sort(key=lambda c: rank[group_of(c, "core")])
    L = [r"{\scriptsize\setlength{\tabcolsep}{3pt}",
         r"\begin{longtable}{@{}>{\raggedright\arraybackslash}p{3.3cm}>{\raggedright\arraybackslash}p{1.35cm}>{\raggedright\arraybackslash}p{7.9cm}rrrr@{}}",
         r"\caption{Data dictionary of the harmonised fields (core schema, product-specific fields and data-quality flags). "
         r"Fill: share of non-missing values over all rows of the BNPL (B), car-loan (C), home-loan (H) and SME (S) files; "
         r"-- = field not in that file. Source-specific fields are summarised in Table~\ref{tab:native}; all fields are described in "
         r"\texttt{data\_dictionary.csv}.}\label{tab:dictionary}\\",
         r"\toprule", r"Field & Type & Description (unit; cleaning rule) & B & C & H & S \\", r"\midrule", r"\endfirsthead",
         r"\toprule", r"Field & Type & Description (unit; cleaning rule) & B & C & H & S \\", r"\midrule", r"\endhead",
         r"\bottomrule", r"\endfoot"]
    sect = None
    for c in core_order:
        sub = D[D.field == c]
        g = sub.group.iloc[0]
        g = "core" if g.startswith("core") else g
        title = {"core": "Core schema (all files)", "product_specific": "Product-specific fields",
                 "dq_flag": "Data-quality flags (added by cleaning)"}[g]
        if title != sect:
            L.append(rf"\multicolumn{{7}}{{@{{}}l}}{{\textit{{{title}}}}}\\[1pt]")
            sect = title
        row0 = sub.iloc[0]
        types = sorted(set(sub.value_type) - {"empty"}) or ["empty"]
        desc = tex(row0.description.replace("`", ""))
        unit = UNIT.get(c)
        if unit:
            desc += r" \textit{Unit:} " + tex(unit) + "."
        if c in CLEAN_RULE:
            desc += r" \textit{Cleaning:} " + CLEAN_RULE[c] + "."
        fills = []
        for uc in UCS:
            x = sub[sub.use_case == uc]
            fills.append("--" if x.empty else (f"{x.fill_pct_all_rows.iloc[0]:.0f}" if c[:3] != "dq_" else "100"))
        tstr = "/\\allowbreak{}".join(tex(x) for x in types)
        L.append(f"{texfield(c)} & {tstr} & {desc} & " + " & ".join(fills) + r" \\")
    L += [r"\end{longtable}}"]
    open(os.path.join(TAB, "tab_dictionary.tex"), "w", encoding="utf8").write("\n".join(L) + "\n")

    # ------------------------------------------------------------------ LaTeX: native field groups
    L = [r"\begin{table*}[!htbp]", r"\centering", r"\footnotesize",
         r"\caption{Source-specific (native) field groups. Each group keeps the origination-time fields of one source "
         r"unchanged under a prefix; it is filled only for rows of that source. Leakage, identifier and free-text fields were removed "
         r"during consolidation.}", r"\label{tab:native}",
         r"\begin{tabular}{@{}llrrrrp{8.4cm}l@{}}", r"\toprule",
         r"Prefix & Source & B & C & H & S & Example fields & Ref. \\", r"\midrule"]
    nat_counts = {}
    for p, (srcs, lab, _, keys) in PREFIX.items():
        cnt = []
        names = []
        for uc in UCS:
            cols = [h for h in header[uc] if h.startswith(p + "__")]
            cnt.append(str(len(cols)) if cols else "--")
            for h in cols:
                if h not in names:
                    names.append(h)
        nat_counts[p] = len(names)
        ex = ", ".join(texfield(n.split("__", 1)[1]) for n in names[:6])
        L.append(rf"\texttt{{{p}\_\_}} & {tex(lab)} & " + " & ".join(cnt) + rf" & {ex}, \dots & \cite{{{','.join(keys)}}} \\")
    L += [r"\bottomrule", r"\end{tabular}", r"\end{table*}"]
    open(os.path.join(TAB, "tab_native.tex"), "w", encoding="utf8").write("\n".join(L) + "\n")

    # ------------------------------------------------------------------ LaTeX: released files
    L = [r"\begin{table}[!htbp]", r"\centering", r"\scriptsize", r"\setlength{\tabcolsep}{3pt}",
         r"\caption{Cleaned files released in \texttt{data/consolidated/cleaned/}. The combined file holds all sources of a use case; "
         r"each \texttt{by\_source} file holds one source and only the fields it provides.}", r"\label{tab:files}",
         r"\begin{tabular}{@{}llrrr@{}}", r"\toprule", r"Use case & File & Rows & Cols & MB \\", r"\midrule"]
    for uc in UCS:
        c = [x for x in combined if x["use_case"] == uc][0]
        L.append(rf"{UC_LABEL[uc]} & combined & {c['rows']:,} & {c['columns']} & {c['mb']:,.0f} \\")
        for f in [x for x in files if x["use_case"] == uc]:
            L.append(rf" & \quad {tex(SRC[f['source_id']][0])} & {f['rows']:,} & {f['columns']} & {f['mb']:,.1f} \\")
        if uc != UCS[-1]:
            L.append(r"\midrule")
    L += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    open(os.path.join(TAB, "tab_files.tex"), "w", encoding="utf8").write("\n".join(L) + "\n")

    # ------------------------------------------------------------------ figure: field structure
    plt.rcParams.update({
        "font.family": "serif", "font.serif": ["Times New Roman", "Times", "DejaVu Serif"], "font.size": 8,
        "xtick.labelsize": 7, "ytick.labelsize": 8, "legend.fontsize": 7, "axes.edgecolor": "#666666",
        "xtick.color": "#666666", "ytick.color": "#191919", "axes.grid": True, "grid.color": "#e6e6e6",
        "grid.linewidth": 0.6, "axes.axisbelow": True, "axes.spines.top": False, "axes.spines.right": False,
        "savefig.bbox": "tight", "savefig.dpi": 300, "pdf.fonttype": 42})
    segs = [("core", "Core schema", "#4d4d4d"), ("product_specific", "Product-specific", "#9a9a9a")]
    segs += [(f"native:{p}", f"{v[1]} (native)", v[2]) for p, v in PREFIX.items()]
    segs += [("dq_flag", "Data-quality flags", "#d4d4d4")]
    fig, ax = plt.subplots(figsize=(7.16, 2.1))
    ylab = [UC_LABEL[uc] for uc in UCS][::-1]
    for i, uc in enumerate(UCS[::-1]):
        sub = D[D.use_case == uc]
        left = 0
        for key, lab, colr in segs:
            n = int((sub.group == key).sum())
            if not n:
                continue
            ax.barh(i, n, left=left, color=colr, edgecolor="white", linewidth=1.2, height=0.62, label=lab)
            if n >= 9:
                ax.text(left + n / 2, i, str(n), ha="center", va="center", fontsize=6.5,
                        color=ink_on(colr))
            left += n
        ax.text(left + 2, i, f"{left} fields", va="center", fontsize=7, color="#191919")
    ax.set_yticks(range(len(UCS)), ylab)
    ax.set_xlabel("Number of fields in the cleaned combined file")
    ax.grid(axis="y", visible=False)
    ax.set_xlim(0, max(len(header[uc]) for uc in UCS) * 1.12)
    h, l = ax.get_legend_handles_labels()
    uniq = dict(zip(l, h))
    fig.legend(list(uniq.values()), list(uniq), loc="lower center", ncol=5, frameon=False, bbox_to_anchor=(0.5, -0.22))
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(FIG, f"fig_fields.{ext}"))
    plt.close(fig)

    # ------------------------------------------------------------------ macros
    core_n = len([c for c in meta["home_loan"]["columns"] if c["group"] == "core"])
    mac = {"nCore": core_n, "nExtra": len(EXTRA), "nDq": len(log["flags"]), "nRules": len(log["rules"]),
           "nNativeTotal": sum(nat_counts.values()), "nDictRows": len(dict_rows), "nBySourceFiles": len(files)}
    mac.update({f"nNative{p.capitalize()}": v for p, v in nat_counts.items()})
    mac.update({f"nCols{k}": len(header[uc]) for k, uc in zip(["Bnpl", "Car", "Home", "Sme"], UCS)})
    with open(os.path.join(REPORT, "dict_macros.tex"), "w", encoding="utf8") as fh:
        for k, v in mac.items():
            fh.write(f"\\newcommand{{\\{k}}}{{{v:,}}}\n")
    json.dump({"macros": mac, "files": combined + files}, open(os.path.join(REPORT, "dict_stats.json"), "w"), indent=1)

    # ------------------------------------------------------------------ README (dataset card)
    write_readme(rows, header, combined, files, cit, log, D, mac)
    print("[done]", json.dumps(mac), flush=True)


def write_readme(rows, header, combined, files, cit, log, D, mac):
    tot = sum(sum(r.values()) for r in rows.values())
    md = ["# Gallios credit-risk datasets, release v2.0.0 (cleaned)", "",
          f"Four record-level loan datasets ({tot:,} loans) for credit-risk research on four products: "
          "BNPL, car loans, home loans and SME lending. Every row is a real loan with an observed terminal outcome "
          "from a public source. **No row is Pakistani** (`is_pakistan` is False throughout): no public Pakistani "
          "loan-level outcome data exists. Amounts are in each source's original currency and are never converted.", "",
          "Full method, statistics and figures: `docs/dataset_report_v2/main.pdf`.", "",
          "## Rules for use", "",
          "- Model or validate each source separately (`source_id`); label definitions differ (`target_definition`).",
          "- Never pool or compare raw amounts across `currency_iso4217` values without a documented conversion.",
          "- Exclude `loan_term_months` from SBA models: a recorded term of 0 means 74-91% charge-off (post-outcome leakage).",
          "- Recent SBA cohorts are right-censored (only loans that already ended are included).",
          "- Cite every source you use (see below) and check its licence before redistributing data.", "",
          "## Files", "", "| File | Use case | Source | Rows | Columns | Size (MB) |", "|---|---|---|---:|---:|---:|"]
    for f in combined + files:
        md.append(f"| `{f['file']}` | {f['use_case']} | {SRC[f['source_id']][0] if f['source_id'] in SRC else 'all sources'} | "
                  f"{f['rows']:,} | {f['columns']} | {f['mb']:,.1f} |")
    md += ["", "Supporting files:", "",
           "- `data_dictionary.csv`: every field of every combined file (group, type, unit, description, cleaning rule, fill, range, examples).",
           "- `data_dictionary_by_source.csv`: fill, type and range of every field for every source.",
           "- `sources_and_citations.csv` and `references.bib`: source, licence, mirror, retrieval time and citation.",
           "- `cleaning_log.json`: cleaning rules and the number of values each changed, by source.",
           "- `file_manifest.csv`: rows, columns and sizes of the files above.",
           "- Uncleaned inputs: `../<use_case>_dataset.csv`, with metadata in `../metadata/` and validation in `../validation_report.json`.", "",
           "Load with every value as text, then convert the fields you need:", "", "```python",
           "import pandas as pd",
           "df = pd.read_csv('by_source/car_loan__lt_vehicle_loan.csv', dtype=str, keep_default_na=False, na_values=[''])",
           "df['loan_amount'] = pd.to_numeric(df['loan_amount'])", "```", "",
           "## Sources and citations", "", "| Source | Rows | Use cases | Currency | Licence (as stated) | BibTeX key |", "|---|---:|---|---|---|---|"]
    for c in cit:
        md.append(f"| {SRC[c['source_id']][0]} | {c['records_in_release']:,} | {c['use_cases'].replace(';', ', ')} | {c['currency']} | "
                  f"{c['licence']} | `{c['bibtex_keys'].replace(';', '`, `')}` |")
    md += ["", "Citations:", ""]
    seen = set()
    for c in cit:
        if c["citation"] not in seen:
            md.append(f"- {SRC[c['source_id']][0]}: {c['citation']}")
            seen.add(c["citation"])
    md += ["", "## Core fields", "",
           f"Every combined file shares a core schema of {mac['nCore']} fields; product-specific fields and "
           f"{mac['nDq']} data-quality flags follow; {mac['nNativeTotal']} source-specific fields are kept under a prefix "
           "(`hc__`, `lt__`, `lc__`, `prosper__`, `sbanat__`, `sbafoia__`, `sgc__`).", "",
           "| Field | Type | Description |", "|---|---|---|"]
    seen = set()
    for _, r in D.iterrows():
        if (r.group.startswith("core") or r.group in ("product_specific", "dq_flag")) and r.field not in seen:
            seen.add(r.field)
            unit = f" Unit: {r.unit_or_domain}." if r.unit_or_domain else ""
            md.append(f"| `{r.field}` | {r.value_type} | {r.description.replace('|', '/')}{unit} |")
    md += ["", "## Cleaning rules", "", "No values were imputed and no rows were removed "
           f"(rows in = rows out = {tot:,}). Invalid values and sentinels were set to missing and flagged.", "",
           "| Rule | What it does | Values changed |", "|---|---|---:|"]
    for k, v in log["rules"].items():
        n = sum(log["use_cases"][uc]["rule_counts_total"].get(k, 0) for uc in UCS)
        md.append(f"| {k.split('_')[0]} | {v.replace('|', '/')} | {n:,} |")
    md += ["", "## Reproduce", "", "From the repository root, with Python 3.11:", "", "```",
           "python -I apps/ai-core/scripts/consolidate/clean_v2.py data/consolidated",
           "python -I apps/ai-core/scripts/consolidate/eda_v2.py data/consolidated data/external/raw docs/dataset_report_v2",
           "python -I apps/ai-core/scripts/consolidate/dictionary_v2.py data/consolidated docs/dataset_report_v2", "```", ""]
    open(os.path.join(CLEAN, "README.md"), "w", encoding="utf8").write("\n".join(md))


if __name__ == "__main__":
    main()
