"""Build the v2 consolidated credit-risk datasets (one CSV per lending product) with metadata.

Usage:
    python -I consolidate_v2.py <raw_dir> <provenance_dir> <staging_dir> <out_dir>

Stage 1 runs every source adapter once (see sources_v2.py) and stages its rows as Parquet in
<staging_dir> (temporary; may be deleted afterwards). Stage 2 streams each use case's staged frames into
<out_dir>/<use_case>_dataset.csv with one fixed column order, and writes:
    metadata/<use_case>_metadata.json, dataset_inventory.csv, consolidation_report.md

Raw files are only read. No imputation, currency conversion, rescaling, feature engineering or synthetic
data generation is performed.
"""
from __future__ import annotations

import datetime as dt
import glob
import json
import os
import re
import sys
import zipfile

import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from inventory_v2 import OTHER_SOURCES  # noqa: E402
from sources_v2 import ADAPTERS, CORE, CORE_DESC, CORE_EXTRA, FIT, SOURCES  # noqa: E402

USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]
VERSION = "2.0.0"
BUILT = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat()
SCRIPT = "apps/ai-core/scripts/consolidate/consolidate_v2.py"


# ---------------------------------------------------------------------------------------------
# Stage 1
# ---------------------------------------------------------------------------------------------
def stage(raw: str, staging: str) -> None:
    os.makedirs(staging, exist_ok=True)
    for sid, fn in ADAPTERS.items():
        done = os.path.join(staging, f"{sid}.stats.json")
        if os.path.exists(done):
            print(f"[stage] {sid}: cached", flush=True)
            continue
        print(f"[stage] {sid} ...", flush=True)
        frames, stats, mapped = fn(raw)
        for uc, df in frames.items():
            df.to_parquet(os.path.join(staging, f"{uc}__{sid}.parquet"), index=False)
        json.dump({"stats": stats, "mapped": mapped}, open(done, "w", encoding="utf8"), indent=2, default=str)
        print(f"[stage] {sid}: {stats['included']}", flush=True)
        del frames


# ---------------------------------------------------------------------------------------------
# Column dictionaries for native fields (only from published dictionaries; never invented)
# ---------------------------------------------------------------------------------------------
def load_dictionaries(raw: str) -> dict[str, dict[str, str]]:
    d: dict[str, dict[str, str]] = {}
    # L&T
    p = os.path.join(raw, "source_data_dictionaries", "lt_vehicle_loan_data_dictionary.csv")
    if os.path.exists(p):
        t = pd.read_csv(p)
        d["lt"] = {str(r["Variable Name"]).strip(): " ".join(str(x) for x in [r["Description"], r.get("Unnamed: 2")]
                                                             if pd.notna(x)).strip() for _, r in t.iterrows()}
        d["lt"]["Current_pincode_ID"] = d["lt"].get("Current_pincode", "") + " (masked ID)"
    # LendingClub
    p = os.path.join(raw, "source_data_dictionaries", "LCDataDictionary.xlsx")
    if os.path.exists(p):
        t = pd.read_excel(p, sheet_name="LoanStats").dropna()
        d["lc"] = {str(a).strip(): " ".join(str(b).split()) for a, b in zip(t.iloc[:, 0], t.iloc[:, 1])}
    # SBA FOIA
    p = os.path.join(raw, "sba_foia_7a", "7a_504_foia_data_dictionary.xlsx")
    if os.path.exists(p):
        d["sbafoia"] = {}
        for _, t in pd.read_excel(p, sheet_name=None).items():
            for a, b in zip(t.iloc[:, 0], t.iloc[:, 1]):
                d["sbafoia"].setdefault(str(a).strip(), " ".join(str(b).replace("�", "-").split()))
    # South German Credit code table
    p = os.path.join(raw, "uci_south_german_credit", "south_german_credit_update.zip")
    if os.path.exists(p):
        txt = zipfile.ZipFile(p).read("codetable.txt").decode("latin-1")
        d["sgc"] = {}
        for block in re.split(r"\n(?=\$`)", txt):
            m = re.match(r"\$`(\w+) = (\w+)`(.*)", block, re.S)
            if m:
                codes = "; ".join(" ".join(l.split()) for l in m.group(3).strip().splitlines() if l.strip())
                d["sgc"][m.group(1)] = m.group(2) + (f" (codes: {codes})" if codes else "")
    return d


def native_description(col: str, dicts: dict) -> str:
    prefix, name = col.split("__", 1)
    owner = {"hc": "home_credit", "sgc": "uci_south_german_credit", "lt": "lt_vehicle_loan",
             "lc": "lending_club_2007_2018", "prosper": "prosper_loans", "sbanat": "sba_national",
             "sbafoia": "sba_foia_7a / sba_foia_504"}[prefix]
    desc = dicts.get(prefix, {}).get(name)
    if desc:
        return f"[{owner}] {desc}"
    ref = {s["prefix"]: s["dictionary"] for s in SOURCES.values()}[prefix]
    return f"[{owner}] Original column `{name}`, values unmodified. Definition: see {ref}."


# ---------------------------------------------------------------------------------------------
# Stage 2
# ---------------------------------------------------------------------------------------------
def assemble(raw: str, prov: str, staging: str, out: str) -> dict:
    os.makedirs(os.path.join(out, "metadata"), exist_ok=True)
    dicts = load_dictionaries(raw)
    stats = {sid: json.load(open(os.path.join(staging, f"{sid}.stats.json"), encoding="utf8")) for sid in ADAPTERS}
    summary = {}
    for uc in USE_CASES:
        parts = sorted(glob.glob(os.path.join(staging, f"{uc}__*.parquet")))
        order = [sid for sid in ADAPTERS if os.path.join(staging, f"{uc}__{sid}.parquet") in parts]
        import pyarrow.parquet as pq
        cols = CORE + CORE_EXTRA[uc]
        for sid in order:
            for c in pq.read_schema(os.path.join(staging, f"{uc}__{sid}.parquet")).names:
                if c not in cols:
                    cols.append(c)
        path = os.path.join(out, f"{uc}_dataset.csv")
        nonnull = {c: {} for c in cols}
        dtypes: dict[str, set] = {c: set() for c in cols}
        per_source = {}
        for i, sid in enumerate(order):
            df = pd.read_parquet(os.path.join(staging, f"{uc}__{sid}.parquet"))
            for c in df.columns:
                n = int(df[c].notna().sum())
                if n:
                    nonnull[c][sid] = n
                    dtypes[c].add(str(df[c].dtype))
            per_source[sid] = {"records": int(len(df)), "defaults": int(df["target_default"].sum()),
                               "default_rate": round(float(df["target_default"].mean()), 4),
                               "origination_date_min": df["origination_date"].min() if df["origination_date"].notna().any() else None,
                               "origination_date_max": df["origination_date"].max() if df["origination_date"].notna().any() else None,
                               "outcome_observed_asof": sorted(df["outcome_observed_asof"].dropna().unique().tolist())[:3]}
            df.reindex(columns=cols).to_csv(path, mode="w" if i == 0 else "a", header=(i == 0), index=False)
            print(f"[write] {uc}: {sid} {len(df):,} rows", flush=True)
            del df
        rows = sum(v["records"] for v in per_source.values())
        verify_written(path, rows, order, staging, uc, cols)
        summary[uc] = {"file": os.path.basename(path), "rows": rows, "columns": len(cols),
                       "bytes": os.path.getsize(path), "per_source": per_source}
        write_metadata(uc, cols, nonnull, dtypes, per_source, stats, dicts, prov, out, summary[uc])
    write_inventory(raw, prov, stats, summary, out)
    write_report(stats, summary, out)
    return summary


def file_ok(path: str, rows: int) -> tuple[bool, str]:
    """Re-read a written CSV: no NUL bytes and the expected number of parsed records."""
    with open(path, "rb") as fh:
        nul = sum(chunk.count(b"\x00") for chunk in iter(lambda: fh.read(1 << 24), b""))
    n = sum(len(ch) for ch in pd.read_csv(path, usecols=["record_uid"], dtype=str, chunksize=500_000))
    return nul == 0 and n == rows, f"NUL bytes={nul}, parsed rows={n}, expected={rows}"


def verify_written(path, rows, order, staging, uc, cols) -> None:
    ok, detail = file_ok(path, rows)
    if not ok:  # an I/O fault on write was seen once (1 MiB of NUL bytes); rewrite once, then fail loudly
        print(f"[verify] {os.path.basename(path)} failed ({detail}); rewriting", flush=True)
        for i, sid in enumerate(order):
            pd.read_parquet(os.path.join(staging, f"{uc}__{sid}.parquet")).reindex(columns=cols).to_csv(
                path, mode="w" if i == 0 else "a", header=(i == 0), index=False)
        ok, detail = file_ok(path, rows)
    if not ok:
        raise SystemExit(f"{path} failed verification after rewrite: {detail}")
    print(f"[verify] {os.path.basename(path)} ok ({detail})", flush=True)


def prov_record(prov: str, sid: str) -> dict:
    p = os.path.join(prov, f"{sid}.json")
    return json.load(open(p, encoding="utf8")) if os.path.exists(p) else {}


TRANSFORMS = [
    "Rows are restricted to the product mapping in product_fit / product_type_original; unmapped purposes are excluded and counted.",
    "Only terminal outcomes are kept (paid / repaid vs charged off / defaulted / bad); active, cancelled, undisbursed and FOIA-withheld loans are excluded and counted.",
    "target_default is the source label recoded to 1 = adverse outcome; South German Credit's kredit is inverted (target_default = 1 - kredit).",
    "Core money fields are parsed from text (e.g. '$60,000.00' -> 60000) but stay in the original currency; no FX conversion, inflation adjustment or income calibration.",
    "Prosper BorrowerRate (fraction) is multiplied by 100 into interest_rate_pct; LendingClub term ' 36 months' is parsed to 36.",
    "Dates are rewritten as ISO 8601; LendingClub month-only issue dates are set to the 1st of the month (precision recorded). SBAnational two-digit years are resolved with ApprovalFY.",
    "Fields mapped into the core are not repeated among the native columns; all other origination-time native fields are copied unmodified under a `<source>__` prefix.",
    "Post-outcome fields (payments, recoveries, charge-off amounts/dates, settlement and hardship data), direct borrower identifiers/addresses and free text are dropped (listed per source).",
    "Duplicate source IDs are removed (LendingClub id, Prosper ListingKey). SBAnational approvals from FY2010 on are replaced by the official SBA FOIA 7(a) file, whose outcomes are observed as of 2026-09-30 (SBAnational's latest charge-off date is in 2014).",
    "The Home Credit mirror's added column `application_date` is dropped because it is not in the original release.",
]

LIMITATIONS = {
    "common": [
        "No Pakistani loan-level records with repayment outcomes are publicly available; every row is from a non-Pakistani lending book and is_pakistan is False throughout. Do not present any row as a Pakistani observation.",
        "Label definitions differ by source (first-EMI default, payment difficulties, charge-off, 'bad' contract). Use target_definition and source_id; do not pool sources without accounting for this.",
        "Currencies differ by source and are not converted. Never compare or pool raw amounts across currency_iso4217 values without an explicit, documented conversion.",
        "Keeping only terminal outcomes biases recent cohorts toward loans that ended early (early charge-offs and early payoffs). Check outcome_observed_asof and origination_date before modelling.",
        "Native columns are sparse by design: each source's fields are empty for other sources.",
    ],
    "bnpl": [
        "No public BNPL loan book with outcomes was found; both sources are proxies (consumer cash/revolving loans; 1970s consumer-durables instalment credit).",
        "Home Credit's country and currency are not disclosed; its income period is not stated.",
        "South German Credit oversamples bad credits (300 of 1,000) and dates from 1973-1975 in Deutsche Mark.",
    ],
    "car_loan": [
        "Only L&T rows are vehicle-secured loans (India, INR). LendingClub, Prosper and German rows are unsecured personal loans with a car purpose.",
        "L&T's label is default on the first EMI only, a much shorter horizon than charge-off labels.",
        "L&T has no borrower income field.",
    ],
    "home_loan": [
        "No mortgage data is included: every row is an unsecured personal loan for a house purchase or home improvement (USA). Mortgage outcome data (Freddie Mac, Fannie Mae) requires registration and was not downloaded.",
    ],
    "sme_lending": [
        "SBA loans are U.S. government-guaranteed loans and are far larger than Pakistani micro- and small-enterprise loans; scale is not comparable.",
        "SBA FOIA marks active loans EXEMPT (status withheld). Recent approval cohorts therefore contain only loans that already ended; per-cohort completeness is listed in the report.",
        "SBA term (Term / TermInMonths) is known to be shortened or zeroed on charged-off loans in SBAnational (dataset v1.0.0 analysis); treat it as a leakage risk.",
        "SBA 504 GrossApproval is the SBA/CDC debenture portion only; the first-lien bank loan is in sbafoia__ThirdPartyDollars.",
        "LendingClub / Prosper / German 'business' rows are personal loans used for business, not business loans.",
    ],
}


def write_metadata(uc, cols, nonnull, dtypes, per_source, stats, dicts, prov, out, summ) -> None:
    sources = []
    for sid, ps in per_source.items():
        s, p = SOURCES[sid], prov_record(prov, sid)
        st = stats[sid]["stats"]
        sources.append({
            "source_id": sid, "name": s["name"], "publisher": s["publisher"],
            "original_url": s["original_url"], "download_url_or_mirror": s["mirror_url"] or s["original_url"],
            "country_iso3": s["country_iso3"], "country_name": s["country_name"], "market_group": s["market_group"],
            "currency": s["currency"], "period": s["period"], "licence": s["licence"], "data_nature": s["data_nature"],
            "product_fit": FIT[(sid, uc)][0], "product_fit_reason": FIT[(sid, uc)][1],
            "target_definition": s["label"], "records_included": ps["records"], "defaults": ps["defaults"],
            "default_rate": ps["default_rate"], "origination_date_range": [ps["origination_date_min"], ps["origination_date_max"]],
            "outcome_observed_asof": ps["outcome_observed_asof"],
            "source_raw_rows": st["raw_rows"], "source_rows_excluded": st["excluded"],
            "core_field_mapping": stats[sid]["mapped"], "columns_dropped": s["dropped"],
            "column_dictionary": s["dictionary"], "provenance_file": f"data/external/provenance/{sid}.json",
            "retrieved_at_utc": retrieval(p),
        })
    columns = []
    for c in cols:
        group = "core" if c in CORE + CORE_EXTRA[uc] else "native:" + c.split("__")[0]
        columns.append({"name": c, "group": group,
                        "description": CORE_DESC.get(c) if group == "core" else native_description(c, dicts),
                        "stored_dtypes": sorted(dtypes[c]), "non_null": int(sum(nonnull[c].values())),
                        "non_null_by_source": nonnull[c]})
    meta = {
        "dataset": f"{uc}_dataset", "file": f"data/consolidated/{summ['file']}", "version": VERSION,
        "built_at_utc": BUILT, "builder": SCRIPT, "use_case": uc,
        "record_count": summ["rows"], "column_count": summ["columns"],
        "feature_count_note": "column_count includes identifiers, provenance and label columns; native columns are "
                              "source-specific and empty for other sources.",
        "target": {"column": "target_default", "positive_class": "adverse outcome per target_definition",
                   "definitions_by_source": {sid: SOURCES[sid]["label"] for sid in per_source},
                   "positives": sum(v["defaults"] for v in per_source.values())},
        "pakistan_coverage": {"pakistani_records": 0,
                              "note": "No public Pakistani loan-level dataset with repayment outcomes exists; see "
                                      "dataset_inventory.csv for Pakistani sources that need partnership/consent."},
        "market_composition": {}, "currencies": {},
        "sources": sources, "transformations": TRANSFORMS,
        "limitations": LIMITATIONS["common"] + LIMITATIONS[uc], "columns": columns,
    }
    for s in sources:
        meta["market_composition"][s["market_group"]] = meta["market_composition"].get(s["market_group"], 0) + s["records_included"]
        meta["currencies"][s["currency"]] = meta["currencies"].get(s["currency"], 0) + s["records_included"]
    json.dump(meta, open(os.path.join(out, "metadata", f"{uc}_metadata.json"), "w", encoding="utf8"), indent=2, default=str)


def count_rows(path: str) -> int:
    with open(path, "rb") as fh:
        return max(sum(buf.count(b"\n") for buf in iter(lambda: fh.read(1 << 24), b"")) - 1, 0)


def raw_shape(raw: str, sid: str) -> tuple:
    """Record / feature counts of non-consolidated raw sources, computed from the files."""
    try:
        if sid == "lending_club":
            p = os.path.join(raw, sid, "loan_data_2007_2014.csv")
        elif sid == "pk_ecommerce":
            p = glob.glob(os.path.join(raw, sid, "*.csv"))[0]
        elif sid == "paysim":
            p = os.path.join(raw, sid, "paysim.csv")
        elif sid == "ibm_telco":
            p = os.path.join(raw, sid, "telco_churn.csv")
        elif sid == "uci_taiwan_credit_card_default":
            return (30000, 23, "UCI page: 30,000 instances, 23 explanatory variables (file is .xls inside zip)")
        elif sid == "pbs_hies_2024_25":
            n = len(glob.glob(os.path.join(raw, sid, "Stata data", "*.dta")))
            return (None, None, f"{n} Stata tables (multi-table survey)")
        elif sid in ("sbp_aggregate_statistics", "source_data_dictionaries", "berka", "fed_scf_2022", "olist"):
            n = len([f for f in glob.glob(os.path.join(raw, sid, "**", "*"), recursive=True)
                     if os.path.isfile(f) and ".cache" not in f])
            return (None, None, f"{n} files")
        else:
            return (None, None, "")
        cols = len(pd.read_csv(p, nrows=0).columns)
        return (count_rows(p), cols, "")
    except Exception as exc:  # report, do not guess
        return (None, None, f"not counted: {exc}")


def retrieval(p: dict) -> str:
    """First / last retrieval time of a source's files; file mtime when the download time was never recorded."""
    ts = sorted(f["retrieved_at_utc"] for f in p.get("files", []) if f.get("retrieved_at_utc"))
    if ts:
        return ts[0] if ts[0] == ts[-1] else f"{ts[0]} .. {ts[-1]}"
    mt = sorted(f["file_mtime_utc"] for f in p.get("files", []) if f.get("file_mtime_utc"))
    return f"not recorded (file mtime {mt[0]} .. {mt[-1]})" if mt else ""


def write_inventory(raw, prov, stats, summary, out) -> None:
    rows = []
    for sid, s in SOURCES.items():
        st, p = stats[sid]["stats"], prov_record(prov, sid)
        ucs = {uc: summary[uc]["per_source"][sid]["records"] for uc in USE_CASES if sid in summary[uc]["per_source"]}
        rows.append({
            "source_id": sid, "source_name": s["name"], "publisher": s["publisher"],
            "original_url": s["original_url"], "download_url_or_mirror": s["mirror_url"] or s["original_url"],
            "country": s["country_iso3"], "is_pakistan": s["country_iso3"] == "PAK", "market_group": s["market_group"],
            "currency": s["currency"], "period": s["period"], "data_nature": s["data_nature"],
            "target_label": s["label"], "raw_record_count": st["raw_rows"], "raw_feature_count": st.get("raw_columns"),
            "status": "consolidated",
            "status_reason": "excluded rows -> " + ("; ".join(f"{k}: {v:,}" for k, v in st["excluded"].items()) or "none"),
            "mapped_use_cases": ";".join(ucs), "records_consolidated": sum(ucs.values()),
            "records_by_use_case": json.dumps(ucs), "licence": s["licence"],
            "local_raw_path": f"data/external/raw/{p.get('raw_folder', 'raw/' + sid).split('raw/')[-1]}",
            "provenance_file": f"data/external/provenance/{sid}.json",
            "retrieved_at_utc": retrieval(p),
        })
    for o in OTHER_SOURCES:
        p = prov_record(prov, o["source_id"])
        local = os.path.isdir(os.path.join(raw, o["source_id"]))
        n, f, note = raw_shape(raw, o["source_id"]) if local else (None, None, "")
        rows.append({
            "source_id": o["source_id"], "source_name": o["source_name"],
            "publisher": o.get("publisher") or p.get("publisher"),
            "original_url": o.get("original_url") or p.get("original_url") or p.get("landing_page"),
            "download_url_or_mirror": p.get("mirror_url") or (p["files"][0].get("url") if p.get("files") and p["files"][0].get("url") else None),
            "country": o["country"], "is_pakistan": o["country"] == "PAK", "market_group":
                "pakistan" if o["country"] == "PAK" else ("south_asia" if o["country"] in ("IND", "BGD") else "international"),
            "currency": o["currency"], "period": None, "data_nature": o["data_nature"], "target_label": o["label"],
            "raw_record_count": n, "raw_feature_count": f, "status": o["status"],
            "status_reason": o["status_reason"] + (f" [{note}]" if note else ""),
            "mapped_use_cases": "", "records_consolidated": 0, "records_by_use_case": "{}",
            "licence": o.get("licence") or p.get("licence_as_stated"),
            "local_raw_path": f"data/external/raw/{o['source_id']}" if local else "",
            "provenance_file": f"data/external/provenance/{o['source_id']}.json" if p else "",
            "retrieved_at_utc": retrieval(p),
        })
    pd.DataFrame(rows).to_csv(os.path.join(out, "dataset_inventory.csv"), index=False)


def md_table(header, rows) -> str:
    out = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    out += ["| " + " | ".join("" if v is None else str(v) for v in r) + " |" for r in rows]
    return "\n".join(out)


def write_report(stats, summary, out) -> None:
    L = [f"# Consolidation report: credit-risk datasets v{VERSION}", "",
         f"Built {BUILT} by `{SCRIPT}`. Validation: see the section at the end and `validation_report.json`.", "",
         "## Summary", "",
         "Four consolidated, record-level credit-risk datasets, one per lending product. Every row is a real loan "
         "with an observed terminal outcome, kept in its original currency, with its source, country and label "
         "definition on the row. **No row is Pakistani**: no public Pakistani loan book with repayment outcomes "
         "exists, and the Pakistani sources found are either surveys / transactions without loan outcomes, aggregates, "
         "or restricted to regulated institutions (see Pakistani data status).", "",
         "This release does not replace dataset v1.0.0 in `data/final/` (which the current models were trained on). "
         "v1.0.0 fused foreign loan books with matched Pakistani survey values and converted amounts to PKR; v2 keeps "
         "sources separate and unconverted so that foreign records cannot be mistaken for Pakistani ones.", "",
         "## Output files (`data/consolidated/`)", ""]
    L.append(md_table(["file", "rows", "columns", "size (MB)", "adverse-outcome rate", "sources"],
                      [[s["file"], f"{s['rows']:,}", s["columns"], round(s["bytes"] / 1e6, 1),
                        round(sum(v['defaults'] for v in s['per_source'].values()) / s['rows'], 4),
                        ", ".join(s["per_source"])] for s in summary.values()]))
    L += ["", "Also: `dataset_inventory.csv` (every source evaluated), `metadata/<use_case>_metadata.json` "
          "(sources, URLs, licences, label definitions, exclusions, column descriptions with per-source fill counts), "
          "`validation_report.json`. Provenance of every raw file (URL, retrieval time, SHA-256) is in "
          "`data/external/provenance/`.", "",
          "## Reused from the existing project", "",
          "- Raw downloads in `data/external/raw/` (Home Credit, L&T, SBAnational, LendingClub 2007-2014, PBS HIES, "
          "Pakistani e-commerce) were reused unchanged; provenance records were back-filled from file hashes and the "
          "Hugging Face cache (`backfill_provenance.py`).",
          "- Source choices and leakage findings of `apps/ai-core/scripts/build_dataset/` (v1.0.0), e.g. the SBA term "
          "leakage, carried into the limitations.",
          "- New downloads (`download_sources_v2.py`): SBA FOIA 7(a) and 504 (official, as of 2026-09-30), LendingClub "
          "2007-2018, Prosper 2005-2014, UCI South German Credit, UCI Taiwan credit card, SBP aggregate statistics and "
          "two data dictionaries.", ""]
    L += ["## Use cases", ""]
    for uc, s in summary.items():
        L += [f"### {uc}", ""]
        L.append(md_table(["source", "country", "currency", "product fit", "records", "adverse rate",
                           "origination range", "outcome observed as of"],
                          [[sid, SOURCES[sid]["country_iso3"], SOURCES[sid]["currency"], FIT[(sid, uc)][0],
                            f"{v['records']:,}", v["default_rate"],
                            f"{v['origination_date_min'] or 'n/a'} to {v['origination_date_max'] or 'n/a'}",
                            "; ".join(v["outcome_observed_asof"]) or "n/a"] for sid, v in s["per_source"].items()]))
        L += ["", "Label definitions:", ""] + [f"- **{sid}**: {SOURCES[sid]['label']}" for sid in s["per_source"]]
        L += ["", "Limitations:", ""] + [f"- {x}" for x in LIMITATIONS[uc]] + [""]
    L += ["## Rows excluded per source", ""]
    for sid in ADAPTERS:
        st = stats[sid]["stats"]
        L.append(f"- **{sid}** (raw rows {st['raw_rows']:,}): " +
                 ("; ".join(f"{k}: {v:,}" for k, v in st["excluded"].items()) or "none"))
        if "superseded_lending_club_2007_2014" in st:
            c = st["superseded_lending_club_2007_2014"]
            L.append(f"  - Coverage check: {c['ids_found_in_2007_2018_file']:,} of {c['mapped_purpose_rows']:,} "
                     "mapped-purpose loans in the 2007-2014 file are present in the 2007-2018 file.")
    L += ["", "## SBA outcome completeness by approval cohort (right-censoring)", "",
          "Share of each approval fiscal year's disbursed loans (excluding CANCLD / COMMIT / NOT FUNDED) with an "
          "observed terminal outcome (PIF or CHGOFF). The rest are EXEMPT (active, status withheld) or CLOSED. Low "
          "shares mean the included loans are those that ended early; restrict to mature cohorts before modelling.", ""]
    for sid in ("sba_foia_7a", "sba_foia_504"):
        coh = stats[sid]["stats"].get("cohorts", {})
        rows = [[fy, f"{c['loans']:,}", f"{c['disbursed']:,}", f"{c['terminal_outcome']:,}",
                 round(c["terminal_outcome"] / c["disbursed"], 3) if c["disbursed"] else "n/a",
                 f"{c['charged_off']:,}"] for fy, c in sorted(coh.items())]
        L += [f"**{sid}**", "", md_table(["approval FY", "loans", "disbursed", "terminal outcome",
                                          "terminal share of disbursed", "charged off"], rows), ""]
    L += ["## Pakistani data status", "",
          "- Record-level Pakistani loans with outcomes: **none publicly available**. SBP eCIB and the licensed private "
          "bureaus serve regulated members only; banks, BNPL providers, wallets (JazzCash, Easypaisa), telcos, "
          "utilities and FBR do not publish borrower-level data. Each needs a data-sharing agreement and documented "
          "customer consent (rows with status `requires_partnership_consent` in the inventory).",
          "- Kiva (which lends through Pakistani field partners) blocked automated access (HTTP 403; snapshot host "
          "unreachable). It was not circumvented; request access from Kiva.",
          "- Pakistani sources downloaded but not consolidated because they have no loan outcome: PBS HIES 2024-25, "
          "Pakistan e-commerce 2016-18. SBP aggregate statistics were downloaded as benchmarks.",
          "- The World Bank Enterprise Survey Pakistan 2022 and Global Findex 2021 Pakistan are surveys without loan "
          "outcomes; the Bangladesh microcredit panel needs a licence request.", "",
          "## Transformations applied", ""] + [f"- {t}" for t in TRANSFORMS] + [
          "", "## Limitations common to all files", ""] + [f"- {x}" for x in LIMITATIONS["common"]] + [
          "", "## Source research", "",
          "All sources evaluated, with status and reason, are in `dataset_inventory.csv`. Searched: Kaggle, Hugging Face, "
          "GitHub, UCI, SBA, SBP, PBS, World Bank Microdata, Kiva, Bondora, Freddie Mac, Fannie Mae, and literature on "
          "Pakistani microfinance. Hugging Face BNPL datasets found were synthetic or of unverifiable origin and were "
          "excluded. No Kaggle API token is configured, so Kaggle-only datasets were taken from documented public "
          "mirrors or marked as requiring login.", "",
          "## Reproduce", "", "```bash",
          "python -I apps/ai-core/scripts/consolidate/download_sources_v2.py data/external/raw data/external/provenance",
          "python -I apps/ai-core/scripts/consolidate/backfill_provenance.py data/external/raw data/external/provenance",
          "python -I apps/ai-core/scripts/consolidate/consolidate_v2.py data/external/raw data/external/provenance <staging_dir> data/consolidated",
          "python -I apps/ai-core/scripts/consolidate/validate_v2.py data/consolidated data/external/raw data/external/provenance",
          "```", "", "<!-- VALIDATION -->", "## Validation", "", "Not yet run.", "<!-- /VALIDATION -->", ""]
    open(os.path.join(out, "consolidation_report.md"), "w", encoding="utf8").write("\n".join(L))


def main() -> None:
    raw, prov, staging, out = (os.path.abspath(p) for p in sys.argv[1:5])
    stage(raw, staging)
    summary = assemble(raw, prov, staging, out)
    print(json.dumps({k: {"rows": v["rows"], "columns": v["columns"]} for k, v in summary.items()}, indent=2))


if __name__ == "__main__":
    main()
