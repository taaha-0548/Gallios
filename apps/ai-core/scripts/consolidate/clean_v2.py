"""Clean the v2 consolidated datasets (data/consolidated/*.csv -> data/consolidated/cleaned/*_clean.csv).

Usage:
    python -I clean_v2.py <consolidated_dir>

Principles
----------
* The consolidated files are inputs and are never modified.
* Values are never invented: invalid or sentinel values become missing (NaN), and a `dq_*` flag column
  records every row that was changed. Only rows without a usable loan amount are removed.
* Every rule's effect is counted per use case and per source in cleaned/cleaning_log.json.
* No imputation, outlier removal, scaling, encoding or feature engineering (those are modelling choices).

Each rule cites its evidence (a source data dictionary / paper, or a value profile shown in the report).
"""
from __future__ import annotations

import collections
import json
import os
import re
import sys

import numpy as np
import pandas as pd

USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]
READ = dict(dtype=str, keep_default_na=False, na_values=[""], low_memory=False)

RULES = {
    "R01_strip_whitespace": "Leading/trailing whitespace removed from text values (e.g. SBAnational '$60,000.00 ').",
    "R02_drop_missing_or_nonpositive_amount": "Row removed: loan_amount missing or <= 0 (no usable loan record).",
    "R03_income_nonpositive": "borrower_income <= 0 set to missing; flagged dq_income_nonpositive.",
    "R04_term_nonpositive": "loan_term_months <= 0 set to missing; flagged dq_term_nonpositive (SBA: 0-month terms "
                            "default 74-91% of the time, a post-outcome artefact).",
    "R05_rate_nonpositive": "interest_rate_pct <= 0 set to missing; flagged dq_rate_nonpositive.",
    "R06_naics_zero": "naics_code '0' set to missing (SBA uses 0 for 'not recorded').",
    "R07_hc_days_employed_sentinel": "hc__DAYS_EMPLOYED == 365243 (about 1,000 years; coincides with ORGANIZATION_TYPE "
                                     "'XNA') set to missing; flagged dq_hc_days_employed_sentinel.",
    "R08_hc_gender_xna": "hc__CODE_GENDER 'XNA' set to missing.",
    "R09_lt_bureau_not_scored": "lt__PERFORM_CNS.SCORE set to missing where the description is 'No Bureau History "
                                "Available' or 'Not Scored: ...' (codes 0-18 are status codes, not scores); flagged "
                                "dq_lt_no_bureau_score.",
    "R10_lt_age_strings_to_months": "lt__AVERAGE.ACCT.AGE and lt__CREDIT.HISTORY.LENGTH converted from 'Xyrs Ymon' text "
                                    "to whole months (unit change only).",
    "R11_lt_birth_date_iso": "lt__Date.of.Birth dd-mm-yy converted to ISO; two-digit years read as 19yy unless that "
                             "makes the borrower older than 100 at disbursal in 2018, in which case 20yy.",
    "R12_sbanat_invalid_codes": "SBAnational RevLineCr / LowDoc values other than Y/N, NewExist 0 and UrbanRural 0 "
                                "('undefined') set to missing (valid codes per Li, Mickel & Taylor 2018).",
    "R13_sbanat_money_to_number": "SBAnational DisbursementGross currency text converted to a number (USD).",
    "R14_sbafoia_unanswered": "sbafoia__BusinessAge 'Unanswered' set to missing.",
    "R15_flag_possible_duplicates": "Rows identical to an earlier row in every field except record_uid / "
                                    "source_record_id flagged dq_possible_duplicate (kept: FOIA files have no loan ID, "
                                    "so identical rows may be distinct loans).",
    "R16_drop_empty_columns": "Columns with no values in the use-case file removed.",
}
FLAGS = ["dq_income_nonpositive", "dq_term_nonpositive", "dq_rate_nonpositive", "dq_hc_days_employed_sentinel",
         "dq_lt_no_bureau_score", "dq_possible_duplicate"]


def num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s.str.replace(r"[$,\s]", "", regex=True), errors="coerce")


def months(s: pd.Series) -> pd.Series:
    m = s.str.extract(r"(\d+)yrs\s+(\d+)mon")
    return (m[0].astype(float) * 12 + m[1].astype(float)).astype("Int64")


class Log:
    def __init__(self):
        self.c = collections.defaultdict(lambda: collections.Counter())

    def add(self, rule: str, mask: pd.Series, src: pd.Series) -> None:
        if mask.any():
            self.c[rule].update(src[mask].value_counts().to_dict())


def clean_chunk(df: pd.DataFrame, log: Log, seen: set) -> pd.DataFrame:
    src = df["source_id"]
    for f in FLAGS:
        df[f] = 0
    # R01
    obj = [c for c in df.columns if df[c].dtype == object or str(df[c].dtype) in ("str", "string")]
    changed = pd.Series(False, index=df.index)
    for c in obj:
        s = df[c]
        st = s.str.strip()
        diff = s.notna() & (s != st)
        if diff.any():
            changed |= diff
            df[c] = st.replace("", np.nan)
    log.add("R01_strip_whitespace", changed, src)
    # R02
    amt = pd.to_numeric(df["loan_amount"], errors="coerce")
    bad = amt.isna() | (amt <= 0)
    log.add("R02_drop_missing_or_nonpositive_amount", bad, src)
    df, src = df[~bad].copy(), src[~bad]
    # R03 - R05
    for col, rule, flag in [("borrower_income", "R03_income_nonpositive", "dq_income_nonpositive"),
                            ("loan_term_months", "R04_term_nonpositive", "dq_term_nonpositive"),
                            ("interest_rate_pct", "R05_rate_nonpositive", "dq_rate_nonpositive")]:
        if col not in df:  # column empty in this use case and already dropped (R16)
            continue
        v = pd.to_numeric(df[col], errors="coerce")
        m = v <= 0
        log.add(rule, m, src)
        df.loc[m, col] = np.nan
        df.loc[m, flag] = 1
    # R06
    if "naics_code" in df:
        m = df["naics_code"] == "0"
        log.add("R06_naics_zero", m, src)
        df.loc[m, "naics_code"] = np.nan
    # Home Credit
    if "hc__DAYS_EMPLOYED" in df:
        m = df["hc__DAYS_EMPLOYED"] == "365243"
        log.add("R07_hc_days_employed_sentinel", m, src)
        df.loc[m, "hc__DAYS_EMPLOYED"] = np.nan
        df.loc[m, "dq_hc_days_employed_sentinel"] = 1
        m = df["hc__CODE_GENDER"] == "XNA"
        log.add("R08_hc_gender_xna", m, src)
        df.loc[m, "hc__CODE_GENDER"] = np.nan
    # L&T
    if "lt__PERFORM_CNS.SCORE" in df:
        d = df["lt__PERFORM_CNS.SCORE.DESCRIPTION"].fillna("")
        m = d.str.startswith("No Bureau History") | d.str.startswith("Not Scored")
        log.add("R09_lt_bureau_not_scored", m, src)
        df.loc[m, "lt__PERFORM_CNS.SCORE"] = np.nan
        df.loc[m, "dq_lt_no_bureau_score"] = 1
        for c in ("lt__AVERAGE.ACCT.AGE", "lt__CREDIT.HISTORY.LENGTH"):
            m = df[c].notna()
            log.add("R10_lt_age_strings_to_months", m, src)
            df[c] = months(df[c].fillna(""))
            df.loc[~m, c] = pd.NA
        dob = df["lt__Date.of.Birth"]
        m = dob.notna()
        yy = dob.str[-2:].astype(float)
        year = np.where(2018 - (1900 + yy) > 100, 2000 + yy, 1900 + yy)
        iso = pd.Series(year, index=df.index).map(lambda y: "" if pd.isna(y) else str(int(y)))
        df["lt__Date.of.Birth"] = np.where(m, iso + "-" + dob.str[3:5] + "-" + dob.str[0:2], np.nan)
        log.add("R11_lt_birth_date_iso", m, src)
    # SBAnational
    if "sbanat__RevLineCr" in df:
        m = pd.Series(False, index=df.index)
        for c in ("sbanat__RevLineCr", "sbanat__LowDoc"):
            mm = df[c].notna() & ~df[c].isin(["Y", "N"])
            df.loc[mm, c] = np.nan
            m |= mm
        for c in ("sbanat__NewExist", "sbanat__UrbanRural"):
            mm = df[c] == "0"
            df.loc[mm, c] = np.nan
            m |= mm
        log.add("R12_sbanat_invalid_codes", m, src)
        m = df["sbanat__DisbursementGross"].notna()
        log.add("R13_sbanat_money_to_number", m, src)
        df["sbanat__DisbursementGross"] = num(df["sbanat__DisbursementGross"].fillna(""))
    if "sbafoia__BusinessAge" in df:
        m = df["sbafoia__BusinessAge"] == "Unanswered"
        log.add("R14_sbafoia_unanswered", m, src)
        df.loc[m, "sbafoia__BusinessAge"] = np.nan
    # R15
    key = [c for c in df.columns if c not in ("record_uid", "source_record_id") and not c.startswith("dq_")]
    h = pd.util.hash_pandas_object(df[key], index=False).to_numpy()
    dup = np.zeros(len(df), bool)
    for i, x in enumerate(h):
        if x in seen:
            dup[i] = True
        else:
            seen.add(x)
    m = pd.Series(dup, index=df.index)
    log.add("R15_flag_possible_duplicates", m, src)
    df.loc[m, "dq_possible_duplicate"] = 1
    return df


def main() -> None:
    base = os.path.abspath(sys.argv[1])
    out = os.path.join(base, "cleaned")
    os.makedirs(out, exist_ok=True)
    report = {"rules": RULES, "flags": FLAGS, "use_cases": {}}
    for uc in USE_CASES:
        meta = json.load(open(os.path.join(base, "metadata", f"{uc}_metadata.json"), encoding="utf8"))
        empty = [c["name"] for c in meta["columns"] if c["non_null"] == 0]
        log, seen, rows_in, rows_out = Log(), set(), 0, 0
        path = os.path.join(out, f"{uc}_clean.csv")
        first = True
        cols_out = None
        for ch in pd.read_csv(os.path.join(base, f"{uc}_dataset.csv"), chunksize=200_000, **READ):
            rows_in += len(ch)
            ch = clean_chunk(ch.drop(columns=empty), log, seen)
            cols_out = list(ch.columns)
            ch.to_csv(path, mode="w" if first else "a", header=first, index=False)
            rows_out += len(ch)
            first = False
            print(f"[clean] {uc}: {rows_in:,} rows read", flush=True)
        # integrity re-read (a NUL-byte write fault was seen once on this drive)
        with open(path, "rb") as fh:
            nul = sum(c.count(b"\x00") for c in iter(lambda: fh.read(1 << 24), b""))
        back = sum(len(c) for c in pd.read_csv(path, usecols=["record_uid"], dtype=str, chunksize=500_000))
        if nul or back != rows_out:
            raise SystemExit(f"{path}: integrity check failed (NUL={nul}, rows {back} vs {rows_out})")
        report["use_cases"][uc] = {
            "rows_in": rows_in, "rows_out": rows_out, "columns_out": len(cols_out),
            "dropped_empty_columns": empty,
            "rule_counts_by_source": {r: dict(c) for r, c in log.c.items()},
            "rule_counts_total": {r: int(sum(c.values())) for r, c in log.c.items()},
        }
        report["use_cases"][uc]["rule_counts_total"]["R16_drop_empty_columns"] = len(empty)
        print(f"[clean] {uc}: {rows_out:,} rows, {len(cols_out)} columns -> {path}", flush=True)
    json.dump(report, open(os.path.join(out, "cleaning_log.json"), "w", encoding="utf8"), indent=2)


if __name__ == "__main__":
    main()
