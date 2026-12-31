"""Source registry and per-source adapters for the v2 consolidation.

Each adapter reads ONE raw source (never modifying it) and returns, per use case, a DataFrame with
 - the shared core columns (only fields whose meaning is the same across sources), and
 - the source's remaining origination-time fields, unmodified and prefixed `<prefix>__`.
Post-outcome fields (leakage), direct identifiers and free text are dropped and listed in the registry.
Rows whose outcome is not terminal (still active, cancelled, withheld) are excluded and counted.

Nothing is imputed, converted between currencies, rescaled or synthesised.
"""
from __future__ import annotations

import glob
import io
import os
import re
import zipfile

import numpy as np
import pandas as pd

READ = dict(dtype=str, keep_default_na=False, na_values=[""], low_memory=False)

# ---------------------------------------------------------------------------------------------
# Core schema
# ---------------------------------------------------------------------------------------------
CORE = [
    "record_uid", "use_case", "source_id", "source_record_id",
    "country_iso3", "country_name", "market_group", "is_pakistan", "data_nature",
    "product_type_original", "product_fit", "currency_iso4217",
    "loan_amount", "loan_term_months", "interest_rate_pct",
    "borrower_income", "borrower_income_period",
    "origination_date", "origination_date_precision", "region_original",
    "target_default", "target_definition", "outcome_status_original", "outcome_observed_asof",
]
CORE_EXTRA = {
    "bnpl": ["goods_price"],
    "car_loan": ["vehicle_asset_value", "ltv_pct"],
    "home_loan": [],
    "sme_lending": ["guaranteed_amount", "naics_code"],
}
CORE_DESC = {
    "record_uid": "Unique key of the consolidated row: `<source_id>:<source_record_id>`.",
    "use_case": "Lending product this file covers (bnpl, car_loan, home_loan, sme_lending).",
    "source_id": "Source dataset identifier; joins to dataset_inventory.csv and data/external/provenance/<source_id>.json.",
    "source_record_id": "Record identifier in the raw source (native ID where one exists, otherwise `<raw file>:row<n>`, 1-based data row).",
    "country_iso3": "ISO 3166-1 alpha-3 country of the lending book; UNDISCLOSED when the publisher does not say.",
    "country_name": "Country name of the lending book, or a note when undisclosed.",
    "market_group": "pakistan | south_asia (India, Bangladesh, ...) | international | international_undisclosed.",
    "is_pakistan": "True only for records observed in Pakistan. No record in this release is Pakistani.",
    "data_nature": "Nature of the record as published (all rows are real observed loans; no synthetic data is included).",
    "product_type_original": "Product / purpose label exactly as the source states it.",
    "product_fit": "How closely the source product matches this use case: direct | close_proxy | proxy (see metadata).",
    "currency_iso4217": "Original currency of all money columns in the row (ISO 4217; DEM = Deutsche Mark; UNDISCLOSED if not stated). No FX conversion is applied.",
    "loan_amount": "Loan amount in the original currency (source field named in metadata).",
    "loan_term_months": "Contractual term in months as stated by the source.",
    "interest_rate_pct": "Interest rate in percent at origination (Prosper BorrowerRate is multiplied by 100).",
    "borrower_income": "Borrower income in the original currency, as stated by the source (period in borrower_income_period).",
    "borrower_income_period": "annual | monthly | not_stated - the period of borrower_income as given by the source.",
    "origination_date": "Approval / issue / disbursal date (ISO 8601). Month-precision dates are set to the 1st of the month.",
    "origination_date_precision": "day | month | not_available.",
    "region_original": "Sub-national region code as given by the source (US state, masked Indian state ID).",
    "target_default": "1 = adverse outcome as defined in target_definition, 0 = repaid / good. Only terminal outcomes are included.",
    "target_definition": "Exact label definition of the source this row came from. Definitions differ by source; see metadata.",
    "outcome_status_original": "Raw outcome value from the source that target_default was mapped from.",
    "outcome_observed_asof": "Date or period at which the outcome was observed, as stated by or derived from the source.",
    "goods_price": "Price of the goods the loan finances (Home Credit AMT_GOODS_PRICE), original currency.",
    "vehicle_asset_value": "Cost of the financed vehicle (L&T asset_cost), original currency.",
    "ltv_pct": "Loan-to-value in percent as given by the source (L&T ltv).",
    "guaranteed_amount": "Amount guaranteed by the U.S. SBA, original currency (USD).",
    "naics_code": "North American Industry Classification System code of the borrowing business (0 / blank = not recorded).",
}

# ---------------------------------------------------------------------------------------------
# Source registry
# ---------------------------------------------------------------------------------------------
LC_POST_OUTCOME = [
    "out_prncp", "out_prncp_inv", "total_pymnt", "total_pymnt_inv", "total_rec_prncp", "total_rec_int",
    "total_rec_late_fee", "recoveries", "collection_recovery_fee", "last_pymnt_d", "last_pymnt_amnt",
    "next_pymnt_d", "last_credit_pull_d", "last_fico_range_high", "last_fico_range_low", "pymnt_plan",
    "deferral_term", "payment_plan_start_date", "orig_projected_additional_accrued_interest",
    "debt_settlement_flag", "debt_settlement_flag_date", "settlement_status", "settlement_date",
    "settlement_amount", "settlement_percentage", "settlement_term", "hardship_flag",
]
LC_POST_PREFIX = ("hardship_",)
LC_IDENT = ["member_id", "url", "desc", "emp_title", "title", "zip_code"]

PROSPER_POST_OUTCOME = [
    "ClosedDate", "LoanCurrentDaysDelinquent", "LoanFirstDefaultedCycleNumber", "LoanMonthsSinceOrigination",
    "LP_CustomerPayments", "LP_CustomerPrincipalPayments", "LP_InterestandFees", "LP_ServiceFees",
    "LP_CollectionFees", "LP_GrossPrincipalLoss", "LP_NetPrincipalLoss", "LP_NonPrincipalRecoverypayments",
]
PROSPER_IDENT = ["MemberKey", "LoanKey", "GroupKey", "ListingNumber", "LoanNumber"]

SBA_FOIA_POST_OUTCOME = ["PaidInFullDate", "ChargeOffDate", "GrossChargeOffAmount"]
SBA_FOIA_IDENT = ["BorrName", "BorrStreet", "BorrCity", "BorrZip"]
SBANAT_POST_OUTCOME = ["ChgOffDate", "ChgOffPrinGr", "BalanceGross"]
SBANAT_IDENT = ["Name", "City", "Zip"]

SOURCES = {
    "home_credit": dict(
        name="Home Credit Default Risk (application_train)", prefix="hc",
        publisher="Home Credit Group via Kaggle competition (2018)",
        original_url="https://www.kaggle.com/c/home-credit-default-risk",
        mirror_url="https://huggingface.co/datasets/mohameddhameem/home-credit-default-risk",
        country_iso3="UNDISCLOSED", country_name="Undisclosed (Home Credit Group markets; not stated in the data)",
        market_group="international_undisclosed", currency="UNDISCLOSED",
        licence="Kaggle competition rules (competition / non-commercial research use). Mirror tag apache-2.0 does not relicense.",
        data_nature="real anonymised lender records",
        period="Not stated (data released 2018; dates are given only as days relative to application)",
        label="TARGET = 1: client had payment difficulties (late payment of more than X days on at least one of the "
              "first Y instalments, per the competition description); 0 otherwise.",
        dictionary="HomeCredit_columns_description.csv on the Kaggle competition data page (login required; not in the mirror)",
        dropped={"application_date": "added by the Hugging Face mirror; not in the Kaggle original and its derivation is undocumented"},
    ),
    "uci_south_german_credit": dict(
        name="South German Credit (UPDATE)", prefix="sgc",
        publisher="UCI Machine Learning Repository, id 573 (Groemping 2019 corrected version of Statlog German Credit)",
        original_url="https://archive.ics.uci.edu/dataset/573/south+german+credit+update",
        mirror_url=None, country_iso3="DEU", country_name="Germany (former West Germany, southern region)",
        market_group="international", currency="DEM",
        licence="CC BY 4.0", data_nature="real anonymised lender records (stratified sample)",
        period="Credits from 1973 to 1975 (UCI description)",
        label="kredit (credit_risk): 0 = bad, 1 = good contract. target_default = 1 - kredit. The UCI description "
              "states bad credits are heavily oversampled (700 good / 300 bad).",
        dictionary="codetable.txt inside the UCI zip",
        dropped={},
    ),
    "lt_vehicle_loan": dict(
        name="L&T Vehicle Loan Default Prediction (train)", prefix="lt",
        publisher="L&T Financial Services (Analytics Vidhya hackathon 2019), via Kaggle",
        original_url="https://www.kaggle.com/datasets/avikpaul4u/vehicle-loan-default-prediction",
        mirror_url="https://raw.githubusercontent.com/xavierigneous/Vehicle-Loan-Default-Prediction/HEAD/Data/train.csv",
        country_iso3="IND", country_name="India", market_group="south_asia", currency="INR",
        licence="Not stated by the mirror; hackathon data for research/educational use. Verify before redistribution.",
        data_nature="real anonymised lender records", period="Disbursals in 2018 (DisbursalDate)",
        label="loan_default = 1: payment default in the first EMI on its due date (data dictionary); 0 otherwise.",
        dictionary="raw/source_data_dictionaries/lt_vehicle_loan_data_dictionary.csv",
        dropped={},
    ),
    "lending_club_2007_2018": dict(
        name="LendingClub accepted loans 2007-2018Q4", prefix="lc",
        publisher="LendingClub (US P2P lender), Kaggle wordsforthewise/lending-club via HF mirror",
        original_url="https://www.kaggle.com/datasets/wordsforthewise/lending-club",
        mirror_url="https://huggingface.co/datasets/codesignal/lending-club-loan-accepted",
        country_iso3="USA", country_name="United States", market_group="international", currency="USD",
        licence="CC0-1.0 as declared by the Kaggle original and the mirror; verify before commercial use.",
        data_nature="real anonymised lender records", period="Loans issued 2007-06 to 2018-12",
        label="loan_status in {Charged Off, Default, 'Does not meet the credit policy. Status:Charged Off'} = 1; "
              "{Fully Paid, 'Does not meet the credit policy. Status:Fully Paid'} = 0. Current / In Grace Period / "
              "Late loans have no terminal outcome and are excluded.",
        dictionary="raw/source_data_dictionaries/LCDataDictionary.xlsx (sheet LoanStats)",
        dropped={**{c: "post-origination / outcome field (leakage)" for c in LC_POST_OUTCOME},
                 "hardship_*": "post-origination hardship-plan fields (leakage)",
                 **{c: "identifier or free text" for c in LC_IDENT}},
    ),
    "prosper_loans": dict(
        name="Prosper loan data 2005-2014", prefix="prosper",
        publisher="Prosper Marketplace (US P2P lender), redistributed by Udacity",
        original_url="https://www.prosper.com/Downloads/Services/Documentation/ProsperDataExport_Specification.pdf",
        mirror_url="https://s3.amazonaws.com/udacity-hosted-downloads/ud651/prosperLoanData.csv",
        country_iso3="USA", country_name="United States", market_group="international", currency="USD",
        licence="Not stated by the redistributor; research/educational use. Verify before redistribution.",
        data_nature="real anonymised lender records", period="Loans originated 2005-2014",
        label="LoanStatus in {Chargedoff, Defaulted} = 1; Completed = 0. Current, Past Due, FinalPaymentInProgress "
              "and Cancelled have no terminal outcome and are excluded.",
        dictionary="Prosper data export specification (URL in original_url); no dictionary file is redistributed",
        dropped={**{c: "post-origination / outcome field (leakage)" for c in PROSPER_POST_OUTCOME},
                 **{c: "identifier" for c in PROSPER_IDENT}},
    ),
    "sba_national": dict(
        name="SBA 7(a) national loans (SBAnational.csv)", prefix="sbanat",
        publisher="U.S. SBA data prepared by Li, Mickel & Taylor (2018), via Kaggle",
        original_url="https://www.kaggle.com/datasets/mirbektoktogaraev/should-this-loan-be-approved-or-denied",
        mirror_url="https://huggingface.co/datasets/MaddRaf/SBAnational",
        country_iso3="USA", country_name="United States", market_group="international", currency="USD",
        licence="Underlying SBA data is a U.S. Government Work (public domain).",
        data_nature="real public administrative records (FOIA)", period="Approval FY1962-FY2009 used (file covers to FY2014)",
        label="MIS_Status: CHGOFF = 1 (charged off), P I F = 0 (paid in full). Rows with no status are excluded.",
        dictionary="Li, Mickel & Taylor (2018), Journal of Statistics Education 26(1), Table 1; Kaggle page",
        dropped={**{c: "post-outcome field (leakage)" for c in SBANAT_POST_OUTCOME},
                 **{c: "borrower identifier / address" for c in SBANAT_IDENT}},
    ),
    "sba_foia_7a": dict(
        name="SBA 7(a) FOIA loan data FY2010-present (as of 2026-09-30)", prefix="sbafoia",
        publisher="U.S. Small Business Administration, data.sba.gov",
        original_url="https://data.sba.gov/dataset/7a-504-foia", mirror_url=None,
        country_iso3="USA", country_name="United States", market_group="international", currency="USD",
        licence="U.S. Government Works (public domain)", data_nature="real public administrative records (FOIA)",
        period="Approval FY2010-FY2026; outcomes as of 2026-09-30",
        label="LoanStatus: CHGOFF = 1, PIF / 'P I F' = 0. EXEMPT (active; status withheld under FOIA Exemption 4), "
              "CANCLD, COMMIT are excluded.",
        dictionary="raw/sba_foia_7a/7a_504_foia_data_dictionary.xlsx",
        dropped={**{c: "post-outcome field (leakage)" for c in SBA_FOIA_POST_OUTCOME},
                 **{c: "borrower identifier / address" for c in SBA_FOIA_IDENT}},
    ),
    "sba_foia_504": dict(
        name="SBA 504 FOIA loan data FY1991-present (as of 2026-09-30)", prefix="sbafoia",
        publisher="U.S. Small Business Administration, data.sba.gov",
        original_url="https://data.sba.gov/dataset/7a-504-foia", mirror_url=None,
        country_iso3="USA", country_name="United States", market_group="international", currency="USD",
        licence="U.S. Government Works (public domain)", data_nature="real public administrative records (FOIA)",
        period="Approval FY1991-FY2026; outcomes as of 2026-09-30",
        label="LoanStatus: CHGOFF = 1, PIF = 0. EXEMPT, CANCLD, NOT FUNDED and CLOSED are excluded.",
        dictionary="raw/sba_foia_7a/7a_504_foia_data_dictionary.xlsx (504 sheet)",
        dropped={**{c: "post-outcome field (leakage)" for c in SBA_FOIA_POST_OUTCOME},
                 **{c: "borrower identifier / address" for c in SBA_FOIA_IDENT}},
    ),
}

# Product mapping and fit, per source and use case
FIT = {
    ("home_credit", "bnpl"): ("proxy", "Consumer cash and revolving loans from a point-of-sale-focused emerging-market "
                                        "lender to thin-file clients; not BNPL contracts."),
    ("uci_south_german_credit", "bnpl"): ("proxy", "1970s consumer instalment credit for furniture/equipment, radio/TV "
                                                    "and domestic appliances (purpose 3, 4, 5)."),
    ("uci_south_german_credit", "car_loan"): ("proxy", "Consumer credit with purpose car (new / used), purpose 1, 2."),
    ("uci_south_german_credit", "sme_lending"): ("proxy", "Consumer credit with purpose business (purpose 10)."),
    ("lt_vehicle_loan", "car_loan"): ("direct", "Vehicle-secured loans (asset cost, LTV, dealer, manufacturer)."),
    ("lending_club_2007_2018", "car_loan"): ("proxy", "Unsecured personal loan with stated purpose 'car'."),
    ("lending_club_2007_2018", "home_loan"): ("proxy", "Unsecured personal loan with stated purpose 'house' or "
                                                       "'home_improvement'; not a mortgage."),
    ("lending_club_2007_2018", "sme_lending"): ("proxy", "Unsecured personal loan with stated purpose 'small_business'."),
    ("prosper_loans", "car_loan"): ("proxy", "Unsecured personal loan, ListingCategory 6 (Auto)."),
    ("prosper_loans", "home_loan"): ("proxy", "Unsecured personal loan, ListingCategory 2 (Home Improvement); not a mortgage."),
    ("prosper_loans", "sme_lending"): ("proxy", "Unsecured personal loan, ListingCategory 3 (Business)."),
    ("sba_national", "sme_lending"): ("direct", "Government-guaranteed small-business term loans and lines (SBA 7(a))."),
    ("sba_foia_7a", "sme_lending"): ("direct", "Government-guaranteed small-business term loans and lines (SBA 7(a))."),
    ("sba_foia_504", "sme_lending"): ("direct", "Small-business fixed-asset (real estate / equipment) financing via "
                                                "Certified Development Companies (SBA 504); GrossApproval is the "
                                                "SBA/CDC portion only."),
}


# ---------------------------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------------------------
def num(s) -> pd.Series:
    return pd.to_numeric(pd.Series(s).astype(str).str.replace(r"[$,%\s]", "", regex=True)
                         .replace({"": np.nan, "nan": np.nan, "None": np.nan}), errors="coerce")


def core_frame(source_id: str, use_case: str, n: int, index) -> pd.DataFrame:
    s = SOURCES[source_id]
    f = pd.DataFrame(index=index)
    f["use_case"] = use_case
    f["source_id"] = source_id
    f["country_iso3"] = s["country_iso3"]
    f["country_name"] = s["country_name"]
    f["market_group"] = s["market_group"]
    f["is_pakistan"] = s["country_iso3"] == "PAK"
    f["data_nature"] = s["data_nature"]
    f["product_fit"] = FIT[(source_id, use_case)][0]
    f["currency_iso4217"] = s["currency"]
    f["target_definition"] = s["label"]
    return f


def native(df: pd.DataFrame, prefix: str, drop: list[str]) -> pd.DataFrame:
    keep = [c for c in df.columns if c not in set(drop)]
    return df[keep].add_prefix(f"{prefix}__")


def finish(core: pd.DataFrame, nat: pd.DataFrame, use_case: str) -> pd.DataFrame:
    core["record_uid"] = core["source_id"] + ":" + core["source_record_id"].astype(str)
    for c in CORE + CORE_EXTRA[use_case]:
        if c not in core:
            core[c] = np.nan
    out = pd.concat([core[CORE + CORE_EXTRA[use_case]], nat], axis=1)
    return out.reset_index(drop=True)


def stats_template(raw_rows: int, raw_columns: int | None = None) -> dict:
    return {"raw_rows": int(raw_rows), "raw_columns": raw_columns, "excluded": {}, "included": {}}


# ---------------------------------------------------------------------------------------------
# Adapters. Each returns ({use_case: DataFrame}, stats)
# ---------------------------------------------------------------------------------------------
def adapt_home_credit(raw: str):
    files = sorted(glob.glob(os.path.join(raw, "home_credit", "application_train_dated", "*.parquet")))
    df = pd.concat([pd.read_parquet(f) for f in files], ignore_index=True)
    st = stats_template(len(df), len(df.columns))
    core = core_frame("home_credit", "bnpl", len(df), df.index)
    core["source_record_id"] = df["SK_ID_CURR"].astype(str)
    core["product_type_original"] = df["NAME_CONTRACT_TYPE"]
    core["loan_amount"] = df["AMT_CREDIT"]
    core["goods_price"] = df["AMT_GOODS_PRICE"]
    core["borrower_income"] = df["AMT_INCOME_TOTAL"]
    core["borrower_income_period"] = "not_stated"
    core["origination_date_precision"] = "not_available"
    core["target_default"] = df["TARGET"].astype(int)
    core["outcome_status_original"] = "TARGET=" + df["TARGET"].astype(str)
    core["outcome_observed_asof"] = "not stated by publisher"
    nat = native(df, "hc", ["SK_ID_CURR", "TARGET", "application_date", "NAME_CONTRACT_TYPE", "AMT_CREDIT",
                            "AMT_GOODS_PRICE", "AMT_INCOME_TOTAL"])
    st["included"]["bnpl"] = len(df)
    mapped = {"loan_amount": "AMT_CREDIT", "goods_price": "AMT_GOODS_PRICE", "borrower_income": "AMT_INCOME_TOTAL",
              "product_type_original": "NAME_CONTRACT_TYPE", "source_record_id": "SK_ID_CURR", "target_default": "TARGET"}
    return {"bnpl": finish(core, nat, "bnpl")}, st, mapped


SGC_PURPOSE = {0: "others", 1: "car (new)", 2: "car (used)", 3: "furniture/equipment", 4: "radio/television",
               5: "domestic appliances", 6: "repairs", 7: "education", 8: "vacation", 9: "retraining", 10: "business"}
SGC_MAP = {"bnpl": [3, 4, 5], "car_loan": [1, 2], "sme_lending": [10]}


def adapt_german(raw: str):
    z = zipfile.ZipFile(os.path.join(raw, "uci_south_german_credit", "south_german_credit_update.zip"))
    df = pd.read_csv(io.BytesIO(z.read("SouthGermanCredit.asc")), sep=r"\s+")
    df.insert(0, "_row", [f"SouthGermanCredit.asc:row{i + 1}" for i in range(len(df))])
    st = stats_template(len(df), len(df.columns) - 1)
    out = {}
    used = set()
    for uc, purposes in SGC_MAP.items():
        sub = df[df["verw"].isin(purposes)]
        used.update(sub.index)
        core = core_frame("uci_south_german_credit", uc, len(sub), sub.index)
        core["source_record_id"] = sub["_row"]
        core["product_type_original"] = "purpose " + sub["verw"].astype(str) + ": " + sub["verw"].map(SGC_PURPOSE)
        core["loan_amount"] = sub["hoehe"]
        core["loan_term_months"] = sub["laufzeit"]
        core["origination_date_precision"] = "not_available"
        core["target_default"] = (1 - sub["kredit"]).astype(int)
        core["outcome_status_original"] = "kredit=" + sub["kredit"].astype(str)
        core["outcome_observed_asof"] = "not stated (credits granted 1973-1975)"
        nat = native(sub, "sgc", ["_row", "kredit", "hoehe", "laufzeit", "verw"])
        out[uc] = finish(core, nat, uc)
        st["included"][uc] = len(sub)
    st["excluded"]["purpose not mapped to any product (others, repairs, education, vacation, retraining)"] = \
        int(len(df) - len(used))
    mapped = {"loan_amount": "hoehe", "loan_term_months": "laufzeit", "product_type_original": "verw",
              "target_default": "kredit (inverted)"}
    return out, st, mapped


def adapt_lt(raw: str):
    df = pd.read_csv(os.path.join(raw, "lt_vehicle_loan", "train.csv"), **READ)
    st = stats_template(len(df), len(df.columns))
    core = core_frame("lt_vehicle_loan", "car_loan", len(df), df.index)
    core["source_record_id"] = df["UniqueID"]
    core["product_type_original"] = "vehicle loan"
    core["loan_amount"] = num(df["disbursed_amount"])
    core["vehicle_asset_value"] = num(df["asset_cost"])
    core["ltv_pct"] = num(df["ltv"])
    d = pd.to_datetime(df["DisbursalDate"], format="%d-%m-%y", errors="coerce")
    core["origination_date"] = d.dt.strftime("%Y-%m-%d")
    core["origination_date_precision"] = np.where(d.notna(), "day", "not_available")
    core["region_original"] = "State_ID " + df["State_ID"]
    core["target_default"] = df["loan_default"].astype(int)
    core["outcome_status_original"] = "loan_default=" + df["loan_default"]
    core["outcome_observed_asof"] = "not stated by publisher"
    nat = native(df, "lt", ["UniqueID", "loan_default", "disbursed_amount", "asset_cost", "ltv", "DisbursalDate"])
    st["included"]["car_loan"] = len(df)
    mapped = {"loan_amount": "disbursed_amount", "vehicle_asset_value": "asset_cost", "ltv_pct": "ltv",
              "origination_date": "DisbursalDate", "region_original": "State_ID", "target_default": "loan_default"}
    return {"car_loan": finish(core, nat, "car_loan")}, st, mapped


LC_PURPOSE = {"car": "car_loan", "house": "home_loan", "home_improvement": "home_loan",
              "small_business": "sme_lending"}
LC_STATUS = {"Fully Paid": 0, "Charged Off": 1, "Default": 1,
             "Does not meet the credit policy. Status:Fully Paid": 0,
             "Does not meet the credit policy. Status:Charged Off": 1}


def adapt_lending_club(raw: str):
    path = os.path.join(raw, "lending_club_2007_2018", "accepted_2007_to_2018Q4.csv")
    raw_rows, malformed, latest_pay = 0, 0, None
    parts = []
    for chunk in pd.read_csv(path, chunksize=250_000, **READ):
        raw_rows += len(chunk)
        bad = chunk["loan_amnt"].isna()
        malformed += int(bad.sum())
        chunk = chunk[~bad]
        lp = pd.to_datetime(chunk["last_pymnt_d"], format="%b-%Y", errors="coerce").max()
        latest_pay = lp if latest_pay is None or (pd.notna(lp) and lp > latest_pay) else latest_pay
        parts.append(chunk[chunk["purpose"].isin(LC_PURPOSE)])
    df = pd.concat(parts, ignore_index=True)
    st = stats_template(raw_rows, len(df.columns))
    st["excluded"]["summary / malformed rows without loan_amnt"] = malformed
    st["excluded"]["purpose not mapped to a product"] = int(raw_rows - malformed - len(df))
    dup = df["id"].duplicated()
    st["excluded"]["duplicate loan id"] = int(dup.sum())
    df = df[~dup]
    status = df["loan_status"].map(LC_STATUS)
    for s, n in df.loc[status.isna(), "loan_status"].value_counts().items():
        st["excluded"][f"non-terminal status '{s}'"] = int(n)
    df = df[status.notna()].copy()
    df["_target"] = status[status.notna()].astype(int)
    asof = f"approx. {latest_pay:%Y-%m} (latest last_pymnt_d in the file)" if latest_pay is not None else "not stated"
    # coverage check against the 2007-2014 file already in the project (superseded, not merged)
    old = os.path.join(raw, "lending_club", "loan_data_2007_2014.csv")
    if os.path.exists(old):
        o = pd.read_csv(old, usecols=["id", "purpose"], **READ)
        o = o[o["purpose"].isin(LC_PURPOSE)]
        allids = set(pd.concat(parts)["id"])
        st["superseded_lending_club_2007_2014"] = {"mapped_purpose_rows": int(len(o)),
                                                   "ids_found_in_2007_2018_file": int(o["id"].isin(allids).sum())}
    drop = (["id", "loan_status", "loan_amnt", "term", "int_rate", "annual_inc", "issue_d", "addr_state", "purpose"]
            + LC_POST_OUTCOME + LC_IDENT + [c for c in df.columns if c.startswith(LC_POST_PREFIX)] + ["_target"])
    out = {}
    for uc in sorted(set(LC_PURPOSE.values())):
        sub = df[df["purpose"].map(LC_PURPOSE) == uc]
        core = core_frame("lending_club_2007_2018", uc, len(sub), sub.index)
        core["source_record_id"] = sub["id"]
        core["product_type_original"] = "purpose: " + sub["purpose"]
        core["loan_amount"] = num(sub["loan_amnt"])
        core["loan_term_months"] = num(sub["term"].str.extract(r"(\d+)")[0])
        core["interest_rate_pct"] = num(sub["int_rate"])
        core["borrower_income"] = num(sub["annual_inc"])
        core["borrower_income_period"] = "annual"
        d = pd.to_datetime(sub["issue_d"], format="%b-%Y", errors="coerce")
        core["origination_date"] = d.dt.strftime("%Y-%m-%d")
        core["origination_date_precision"] = np.where(d.notna(), "month", "not_available")
        core["region_original"] = sub["addr_state"]
        core["target_default"] = sub["_target"]
        core["outcome_status_original"] = sub["loan_status"]
        core["outcome_observed_asof"] = asof
        nat = native(sub, "lc", drop)
        out[uc] = finish(core, nat, uc)
        st["included"][uc] = len(sub)
    mapped = {"source_record_id": "id", "loan_amount": "loan_amnt", "loan_term_months": "term",
              "interest_rate_pct": "int_rate", "borrower_income": "annual_inc", "origination_date": "issue_d",
              "region_original": "addr_state", "product_type_original": "purpose", "target_default": "loan_status"}
    return out, st, mapped


PROSPER_CAT = {6: ("car_loan", "6 Auto"), 2: ("home_loan", "2 Home Improvement"), 3: ("sme_lending", "3 Business")}
PROSPER_STATUS = {"Completed": 0, "Chargedoff": 1, "Defaulted": 1}


def adapt_prosper(raw: str):
    df = pd.read_csv(os.path.join(raw, "prosper_loans", "prosperLoanData.csv"), **READ)
    st = stats_template(len(df), len(df.columns))
    cat = num(df["ListingCategory (numeric)"])
    keep = cat.isin(PROSPER_CAT)
    st["excluded"]["ListingCategory not mapped to a product"] = int((~keep).sum())
    df, cat = df[keep], cat[keep]
    dup = df["ListingKey"].duplicated()
    st["excluded"]["duplicate ListingKey (kept first)"] = int(dup.sum())
    df, cat = df[~dup], cat[~dup]
    status = df["LoanStatus"].map(PROSPER_STATUS)
    for s, n in df.loc[status.isna(), "LoanStatus"].value_counts().items():
        st["excluded"][f"non-terminal status '{s}'"] = int(n)
    df, cat, status = df[status.notna()], cat[status.notna()], status[status.notna()]
    closed = pd.to_datetime(df["ClosedDate"], errors="coerce").max()
    asof = f"approx. {closed:%Y-%m-%d} (latest ClosedDate in the file)"
    drop = (["ListingKey", "LoanStatus", "LoanOriginalAmount", "Term", "BorrowerRate", "StatedMonthlyIncome",
             "LoanOriginationDate", "BorrowerState", "ListingCategory (numeric)"] + PROSPER_POST_OUTCOME + PROSPER_IDENT)
    out = {}
    for code, (uc, label) in PROSPER_CAT.items():
        m = cat == code
        sub = df[m]
        core = core_frame("prosper_loans", uc, len(sub), sub.index)
        core["source_record_id"] = sub["ListingKey"]
        core["product_type_original"] = "ListingCategory " + label
        core["loan_amount"] = num(sub["LoanOriginalAmount"])
        core["loan_term_months"] = num(sub["Term"])
        core["interest_rate_pct"] = (num(sub["BorrowerRate"]) * 100).round(6)  # strip float noise from x100
        core["borrower_income"] = num(sub["StatedMonthlyIncome"])
        core["borrower_income_period"] = "monthly"
        d = pd.to_datetime(sub["LoanOriginationDate"], errors="coerce")
        core["origination_date"] = d.dt.strftime("%Y-%m-%d")
        core["origination_date_precision"] = np.where(d.notna(), "day", "not_available")
        core["region_original"] = sub["BorrowerState"]
        core["target_default"] = status[m].astype(int)
        core["outcome_status_original"] = sub["LoanStatus"]
        core["outcome_observed_asof"] = asof
        nat = native(sub, "prosper", drop)
        out[uc] = finish(core, nat, uc)
        st["included"][uc] = len(sub)
    mapped = {"source_record_id": "ListingKey", "loan_amount": "LoanOriginalAmount", "loan_term_months": "Term",
              "interest_rate_pct": "BorrowerRate x 100", "borrower_income": "StatedMonthlyIncome",
              "origination_date": "LoanOriginationDate", "region_original": "BorrowerState",
              "product_type_original": "ListingCategory (numeric)", "target_default": "LoanStatus"}
    return out, st, mapped


SBANAT_STATUS = {"P I F": 0, "CHGOFF": 1}


def adapt_sba_national(raw: str):
    df = pd.read_csv(os.path.join(raw, "sba_national", "SBAnational.csv"), **READ)
    st = stats_template(len(df), len(df.columns))
    fy = num(df["ApprovalFY"].str.extract(r"(\d{4})")[0])
    file_last_fy = int(fy.max())
    co_all = pd.to_datetime(df["ChgOffDate"], format="%d-%b-%y", errors="coerce")
    co_out = co_all.dt.year > file_last_fy
    co_latest = co_all[~co_out].max()
    later = fy >= 2010
    st["excluded"]["ApprovalFY >= 2010 (superseded by sba_foia_7a, outcomes as of 2026-09-30)"] = int(later.sum())
    df, fy = df[~later], fy[~later]
    status = df["MIS_Status"].map(SBANAT_STATUS)
    st["excluded"]["missing MIS_Status (no outcome)"] = int(status.isna().sum())
    df, fy, status = df[status.notna()], fy[status.notna()], status[status.notna()]
    d = pd.to_datetime(df["ApprovalDate"], format="%d-%b-%y", errors="coerce")
    # two-digit years: pull dates that pandas placed in the future back one century, using ApprovalFY
    d = d.where(~(d.dt.year > fy + 1), d - pd.DateOffset(years=100))
    core = core_frame("sba_national", "sme_lending", len(df), df.index)
    core["source_record_id"] = df["LoanNr_ChkDgt"]
    core["product_type_original"] = "SBA 7(a)"
    core["loan_amount"] = num(df["GrAppv"])
    core["guaranteed_amount"] = num(df["SBA_Appv"])
    core["loan_term_months"] = num(df["Term"])
    core["origination_date"] = d.dt.strftime("%Y-%m-%d")
    core["origination_date_precision"] = np.where(d.notna(), "day", "not_available")
    core["region_original"] = df["State"]
    core["naics_code"] = df["NAICS"]
    core["target_default"] = status.astype(int)
    core["outcome_status_original"] = df["MIS_Status"]
    core["outcome_observed_asof"] = (f"not stated; latest charge-off date in the file is {co_latest:%Y-%m-%d} "
                                     f"(last approval FY {file_last_fy}; {int(co_out.sum())} ChgOffDate value(s) "
                                     f"after FY{file_last_fy} ignored as anomalous)")
    nat = native(df, "sbanat", ["LoanNr_ChkDgt", "MIS_Status", "GrAppv", "SBA_Appv", "Term", "ApprovalDate",
                                "State", "NAICS"] + SBANAT_POST_OUTCOME + SBANAT_IDENT)
    st["included"]["sme_lending"] = len(df)
    mapped = {"source_record_id": "LoanNr_ChkDgt", "loan_amount": "GrAppv", "guaranteed_amount": "SBA_Appv",
              "loan_term_months": "Term", "origination_date": "ApprovalDate", "region_original": "State",
              "naics_code": "NAICS", "target_default": "MIS_Status"}
    return {"sme_lending": finish(core, nat, "sme_lending")}, st, mapped


FOIA_STATUS = {"P I F": 0, "PIF": 0, "CHGOFF": 1}


def _adapt_foia(raw: str, source_id: str, folder: str, pattern: str, program: str):
    files = sorted(glob.glob(os.path.join(raw, folder, pattern)))
    frames = []
    for f in files:
        d = pd.read_csv(f, encoding_errors="replace", **READ)
        d.insert(0, "_row", [f"{os.path.basename(f)}:row{i + 1}" for i in range(len(d))])
        frames.append(d)
    df = pd.concat(frames, ignore_index=True)
    st = stats_template(len(df), len(df.columns) - 1)
    status = df["LoanStatus"].str.strip().map(FOIA_STATUS)
    for s, n in df.loc[status.isna(), "LoanStatus"].value_counts(dropna=False).items():
        st["excluded"][f"non-terminal or undisclosed status '{s}'"] = int(n)
    # censoring evidence: share of each approval cohort with an observed terminal outcome
    fy = num(df["ApprovalFY"])
    undisbursed = df["LoanStatus"].str.strip().isin(["CANCLD", "COMMIT", "NOT FUNDED"])
    coh = pd.DataFrame({"fy": fy, "disbursed": ~undisbursed, "terminal": status.notna(), "chgoff": status == 1})
    g = coh.groupby("fy").agg(loans=("terminal", "size"), disbursed=("disbursed", "sum"),
                              terminal=("terminal", "sum"), chgoff=("chgoff", "sum"))
    st["cohorts"] = {str(int(k)): {"loans": int(r.loans), "disbursed": int(r.disbursed),
                                   "terminal_outcome": int(r.terminal), "charged_off": int(r.chgoff)}
                     for k, r in g.iterrows()}
    df, status = df[status.notna()], status[status.notna()]
    core = core_frame(source_id, "sme_lending", len(df), df.index)
    core["source_record_id"] = df["_row"]
    core["product_type_original"] = program + ": " + df["ProcessingMethod"].fillna("not stated")
    core["loan_amount"] = num(df["GrossApproval"])
    if "SBAGuaranteedApproval" in df:
        core["guaranteed_amount"] = num(df["SBAGuaranteedApproval"])
    if "InitialInterestRate" in df:
        core["interest_rate_pct"] = num(df["InitialInterestRate"])
    core["loan_term_months"] = num(df["TermInMonths"])
    d = pd.to_datetime(df["ApprovalDate"], errors="coerce")
    core["origination_date"] = d.dt.strftime("%Y-%m-%d")
    core["origination_date_precision"] = np.where(d.notna(), "day", "not_available")
    core["region_original"] = df["BorrState"]
    core["naics_code"] = df["NaicsCode"]
    core["target_default"] = status.astype(int)
    core["outcome_status_original"] = df["LoanStatus"]
    core["outcome_observed_asof"] = df["AsOfDate"]
    drop = ["_row", "LoanStatus", "ProcessingMethod", "GrossApproval", "SBAGuaranteedApproval", "InitialInterestRate", "TermInMonths",
            "ApprovalDate", "BorrState", "NaicsCode", "AsOfDate"] + SBA_FOIA_POST_OUTCOME + SBA_FOIA_IDENT
    nat = native(df, "sbafoia", drop)
    st["included"]["sme_lending"] = len(df)
    st["raw_files"] = [os.path.basename(f) for f in files]
    mapped = {"source_record_id": "<file>:row<n>", "loan_amount": "GrossApproval",
              "guaranteed_amount": "SBAGuaranteedApproval (7(a) only)", "interest_rate_pct": "InitialInterestRate (7(a) only)",
              "loan_term_months": "TermInMonths", "origination_date": "ApprovalDate", "region_original": "BorrState",
              "naics_code": "NaicsCode", "product_type_original": "ProcessingMethod (prefixed with the program)",
              "target_default": "LoanStatus", "outcome_observed_asof": "AsOfDate"}
    return {"sme_lending": finish(core, nat, "sme_lending")}, st, mapped


def adapt_sba_foia_7a(raw: str):
    return _adapt_foia(raw, "sba_foia_7a", "sba_foia_7a", "FOIA_7a_*.csv", "SBA 7(a)")


def adapt_sba_foia_504(raw: str):
    return _adapt_foia(raw, "sba_foia_504", "sba_foia_504", "FOIA_504_*.csv", "SBA 504")


ADAPTERS = {
    "home_credit": adapt_home_credit,
    "uci_south_german_credit": adapt_german,
    "lt_vehicle_loan": adapt_lt,
    "lending_club_2007_2018": adapt_lending_club,
    "prosper_loans": adapt_prosper,
    "sba_national": adapt_sba_national,
    "sba_foia_7a": adapt_sba_foia_7a,
    "sba_foia_504": adapt_sba_foia_504,
}
