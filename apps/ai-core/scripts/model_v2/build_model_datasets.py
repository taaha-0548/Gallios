"""Build the final model-ready dataset for each Gallios use case from the cleaned v2 loan books.

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/build_model_datasets.py data/consolidated/cleaned/by_source data/model_ready

One primary source per use case (sources are never pooled: label definitions, currencies and populations differ):
    bnpl        Home Credit                 payment difficulty on a consumer instalment loan (undisclosed currency)
    car_loan    L&T vehicle loans (India)   default on the first EMI (INR)
    home_loan   LendingClub home-purpose loans (USA), issued 2007-2016   charge-off / default (USD)
    sme_lending SBA 7(a) FOIA (USA), approved FY2010-2016                charge-off (USD)

Every row is a real loan with its observed outcome. Two feature sets are written:
    research   all origination-time fields of the source (native names) plus engineered ratios
    deployable unit-free fields that the Gallios connector payload can supply (prefix "d_"); the live models use only these

Excluded everywhere: identifiers and lender/branch/agent codes, protected attributes (sex, marital/family status,
number of children), the lender's own risk grade and price (LendingClub grade, sub-grade, interest rate),
post-origination and outcome fields (SBA term: charged-off loans are recorded with shortened terms), and
process artefacts (application weekday/hour). Nothing is imputed here; missing values stay missing.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys

import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split

SRC, OUT = sys.argv[1:3]
ONLY = sys.argv[3:]  # optional subset of use cases; feature_sets.json is merged
os.makedirs(OUT, exist_ok=True)
SEED = 42
READ = dict(low_memory=False)
CORE = ["record_uid", "source_id", "target_default", "target_definition", "currency_iso4217"]


def div(a, b):
    a, b = pd.to_numeric(a, errors="coerce"), pd.to_numeric(b, errors="coerce")
    with np.errstate(divide="ignore", invalid="ignore"):
        r = a / b.where(b > 0)
    return r.replace([np.inf, -np.inf], np.nan)


def years_between(start, end):
    s, e = pd.to_datetime(start, errors="coerce"), pd.to_datetime(end, errors="coerce")
    return (e - s).dt.days / 365.25


# ------------------------------------------------------------------------------------------------- BNPL
def bnpl():
    df = pd.read_csv(os.path.join(SRC, "bnpl__home_credit.csv"), **READ)
    drop = {"hc__CODE_GENDER", "hc__NAME_FAMILY_STATUS", "hc__CNT_CHILDREN", "hc__CNT_FAM_MEMBERS",
            "hc__WEEKDAY_APPR_PROCESS_START", "hc__HOUR_APPR_PROCESS_START", "hc__FLAG_MOBIL"}
    native = [c for c in df.columns if c.startswith("hc__") and c not in drop
              and not c.endswith(("_MODE", "_MEDI"))]  # building statistics: keep the _AVG version only
    X = df[native].copy()
    X["loan_amount"] = df["loan_amount"]
    X["borrower_income"] = df["borrower_income"]
    X["goods_price"] = df["goods_price"]
    ext = df[["hc__EXT_SOURCE_1", "hc__EXT_SOURCE_2", "hc__EXT_SOURCE_3"]]
    X["fe_ext_score_mean"] = ext.mean(axis=1)
    X["fe_credit_to_income"] = div(df["loan_amount"], df["borrower_income"])
    # Home Credit does not state the income period; annuity / income (median 0.16) is the payment-to-income ratio,
    # whereas annuity / (income / 12) would give a median of 1.95, i.e. both amounts are on the same (monthly) basis.
    X["fe_annuity_to_income"] = div(df["hc__AMT_ANNUITY"], df["borrower_income"])
    X["fe_credit_term_months"] = div(df["loan_amount"], df["hc__AMT_ANNUITY"])
    X["fe_goods_to_credit"] = div(df["goods_price"], df["loan_amount"])
    X["fe_age_years"] = -df["hc__DAYS_BIRTH"] / 365.25
    X["fe_employment_years"] = -df["hc__DAYS_EMPLOYED"] / 365.25
    X["fe_employment_to_age"] = div(X["fe_employment_years"], X["fe_age_years"])
    # credit history before the application from the Home Credit relational tables (home_credit_history.py)
    hist_path = os.path.join(OUT, "history", "home_credit_history.csv")
    hist = pd.read_csv(hist_path, index_col="SK_ID_CURR")
    hist.index = hist.index.astype("int64")
    sk = pd.to_numeric(df["source_record_id"], errors="coerce").astype("int64")
    H = hist.reindex(sk.to_numpy()).set_index(df.index)
    for c in H.columns:
        X[c] = H[c]
    # deployable: bureau score -> mean external score; EMI / monthly income; tenure; employment; inquiries; income type
    inc = df["hc__NAME_INCOME_TYPE"]
    D = pd.DataFrame(index=df.index)
    D["d_bureau_score_norm"] = X["fe_ext_score_mean"]
    D["d_payment_to_income"] = X["fe_annuity_to_income"]
    # Tenure is not deployable: Home Credit terms run 8-45 months, Pakistani BNPL 3-6, so every live BNPL request
    # would lie outside the training range. Employment years: Home Credit leaves it missing for pensioners only
    # (55,352 rows, all NAME_INCOME_TYPE = Pensioner); a live payload leaves it missing when it is not supplied.
    # Pensioners are therefore set to 0 (not currently employed) and their lower risk is carried by employment type.
    D["d_employment_years"] = X["fe_employment_years"].where(X["fe_employment_years"].notna() | (inc != "Pensioner"), 0.0)
    D["d_inquiries_3m"] = df["hc__AMT_REQ_CREDIT_BUREAU_QRT"]
    D["d_employment_type"] = np.select([inc.isin(["Working", "State servant"]), inc.isin(["Commercial associate", "Businessman"])],
                                       ["salaried", "self_employed"], "other")
    D.loc[inc.isna(), "d_employment_type"] = np.nan
    # bureau fields of the live payload, from the bureau table: active credit lines, utilisation of active credit,
    # worst days past due (current overdue days or worst monthly status) and credits overdue now.
    D["d_open_tradelines"] = H["hcb_n_active"]
    D["d_utilization"] = H["hcb_active_utilization"].clip(upper=3.0)
    D["d_max_dpd"] = pd.concat([H["hcb_days_overdue_max"], H["hcbb_worst_dpd_days"]], axis=1).max(axis=1)
    D["d_delinquent_accounts"] = H["hcb_n_overdue_now"]
    return df, X, D, None


# ------------------------------------------------------------------------------------------------- car
def car():
    df = pd.read_csv(os.path.join(SRC, "car_loan__lt_vehicle_loan.csv"), **READ)
    # supplier (dealer, ~2,900 codes), employee and pincode are fine-grained identifiers and stay out; region,
    # branch and vehicle make are origination context and enter the research set as categories.
    drop = {"lt__supplier_id", "lt__Current_pincode_ID", "lt__Employee_code_ID", "lt__MobileNo_Avl_Flag",
            "lt__Date.of.Birth", "lt__branch_id", "lt__State_ID", "lt__manufacturer_id"}
    native = [c for c in df.columns if c.startswith("lt__") and c not in drop]
    X = df[native].copy()
    X["loan_amount"] = df["loan_amount"]
    X["vehicle_asset_value"] = df["vehicle_asset_value"]
    X["ltv_pct"] = df["ltv_pct"]
    for c in ("lt__branch_id", "lt__State_ID", "lt__manufacturer_id"):
        code = pd.to_numeric(df[c], errors="coerce")
        X[c] = ("c" + code.astype("Int64").astype(str)).where(code.notna())  # categorical code, not a number
    X["fe_age_years"] = years_between(df["lt__Date.of.Birth"], df["origination_date"])
    X["fe_pri_utilization"] = div(df["lt__PRI.CURRENT.BALANCE"].clip(lower=0), df["lt__PRI.SANCTIONED.AMOUNT"]).clip(upper=3.0)  # tiny sanctioned amounts give ratios up to 7e6
    X["fe_overdue_share"] = div(df["lt__PRI.OVERDUE.ACCTS"], df["lt__PRI.NO.OF.ACCTS"])
    X["fe_active_share"] = div(df["lt__PRI.ACTIVE.ACCTS"], df["lt__PRI.NO.OF.ACCTS"])
    X["fe_instalment_to_loan"] = div(df["lt__PRIMARY.INSTAL.AMT"], df["loan_amount"])
    D = pd.DataFrame(index=df.index)
    D["d_ltv"] = df["ltv_pct"] / 100.0
    D["d_bureau_score"] = df["lt__PERFORM_CNS.SCORE"]  # cleaning set the 0-18 status codes to missing
    D["d_active_accounts"] = df["lt__PRI.ACTIVE.ACCTS"]
    D["d_overdue_accounts"] = df["lt__PRI.OVERDUE.ACCTS"]
    D["d_delinquent_accounts_6m"] = df["lt__DELINQUENT.ACCTS.IN.LAST.SIX.MONTHS"]
    D["d_inquiries"] = df["lt__NO.OF_INQUIRIES"]
    D["d_utilization"] = X["fe_pri_utilization"]
    D["d_employment_type"] = df["lt__Employment.Type"].map({"Salaried": "salaried", "Self employed": "self_employed"})
    # PAN_flag is not used as a deployable feature: default rates are equal with and without it (21.7% vs 21.8%).
    return df, X, D, None


# ------------------------------------------------------------------------------------------------- home
def home():
    df = pd.read_csv(os.path.join(SRC, "home_loan__lending_club_2007_2018.csv"), **READ)
    year = pd.to_datetime(df["origination_date"], errors="coerce").dt.year
    df = df[year <= 2016].reset_index(drop=True)
    drop = {"lc__grade", "lc__sub_grade", "lc__policy_code", "lc__disbursement_method",
            "lc__funded_amnt_inv", "lc__earliest_cr_line", "lc__emp_length"}
    joint = [c for c in df.columns if c.startswith("lc__sec_app") or c.endswith("_joint")]
    native = [c for c in df.columns if c.startswith("lc__") and c not in drop and c not in joint]
    X = df[native].copy()
    X["loan_amount"] = df["loan_amount"]
    X["loan_term_months"] = df["loan_term_months"]
    X["borrower_income"] = df["borrower_income"]
    X["addr_state"] = df["region_original"]
    emp = df["lc__emp_length"].astype(str).str.extract(r"(\d+)")[0].astype(float)
    emp[df["lc__emp_length"].astype(str).str.startswith("<")] = 0.5
    X["fe_emp_length_years"] = emp
    X["fe_credit_history_years"] = years_between(pd.to_datetime(df["lc__earliest_cr_line"], format="%b-%Y", errors="coerce"), df["origination_date"])
    X["fe_instalment_to_income"] = div(df["lc__installment"], df["borrower_income"] / 12)
    X["fe_loan_to_income"] = div(df["loan_amount"], df["borrower_income"])
    X["fe_revol_bal_to_income"] = div(df["lc__revol_bal"], df["borrower_income"])
    X["fe_bal_ex_mort_to_income"] = div(df["lc__total_bal_ex_mort"], df["borrower_income"])
    X["fe_fico_mid"] = (df["lc__fico_range_low"] + df["lc__fico_range_high"]) / 2
    D = pd.DataFrame(index=df.index)
    D["d_dti"] = df["lc__dti"] / 100.0
    D["d_instalment_to_income"] = X["fe_instalment_to_income"]
    D["d_revolving_utilization"] = df["lc__revol_util"] / 100.0
    D["d_open_accounts"] = df["lc__open_acc"]
    D["d_delinquencies_2y"] = df["lc__delinq_2yrs"]
    D["d_inquiries_6m"] = df["lc__inq_last_6mths"]
    D["d_accounts_now_delinquent"] = (df["lc__acc_now_delinq"] > 0).astype(float).where(df["lc__acc_now_delinq"].notna())
    D["d_employment_years"] = emp
    # verification_status is NOT deployable: LendingClub verified income mainly for applicants it already judged riskier,
    # so "verified" carries a higher default rate (selection effect). A live model must not penalise FBR-verified income.
    D["d_outstanding_to_income"] = X["fe_bal_ex_mort_to_income"]
    return df, X, D, year[year <= 2016].reset_index(drop=True)


# ------------------------------------------------------------------------------------------------- SME
AGE_BANDS = {"Startup, Loan Funds will Open Business": 0.0, "New, Less than 1 Year old": 0.5,
             "Less than 3 years old but at least 2": 2.5, "Less than 4 years old but at least 3": 3.5,
             "Less than 5 years old but at least 4": 4.5, "Existing, 5 or more years": 6.0}


def sme():
    cols = ["record_uid", "source_id", "target_default", "target_definition", "currency_iso4217", "loan_amount",
            "guaranteed_amount", "naics_code", "sbafoia__ApprovalFY", "sbafoia__FixedorVariableInterestInd",
            "sbafoia__BusinessType", "sbafoia__BusinessAge", "sbafoia__RevolverStatus", "sbafoia__JobsSupported",
            "sbafoia__CollateralInd", "sbafoia__FranchiseCode", "sbafoia__ProjectState", "interest_rate_pct",
            "dq_possible_duplicate", "product_type_original", "sbafoia__BankState"]
    df = pd.read_csv(os.path.join(SRC, "sme_lending__sba_foia_7a.csv"), usecols=lambda c: c in cols, **READ)
    df = df[df["sbafoia__ApprovalFY"].between(2010, 2016)].reset_index(drop=True)
    naics2 = pd.to_numeric(df["naics_code"], errors="coerce").astype("Int64").astype(str).str[:2]
    naics2 = naics2.where(naics2.str.isdigit())
    age = df["sbafoia__BusinessAge"].map(AGE_BANDS)
    X = pd.DataFrame(index=df.index)
    X["loan_amount_log"] = np.log10(pd.to_numeric(df["loan_amount"], errors="coerce").clip(lower=1))
    X["guarantee_share"] = div(df["guaranteed_amount"], df["loan_amount"])
    X["interest_rate_pct"] = df["interest_rate_pct"]
    X["naics2"] = naics2
    X["business_type"] = df["sbafoia__BusinessType"]
    X["business_age_years"] = age
    X["fixed_rate"] = (df["sbafoia__FixedorVariableInterestInd"] == "F").astype(float)
    X["revolver"] = (df["sbafoia__RevolverStatus"] == "Y").astype(float)
    X["jobs_supported_log"] = np.log10(pd.to_numeric(df["sbafoia__JobsSupported"], errors="coerce").clip(lower=0) + 1)
    X["collateral"] = df["sbafoia__CollateralInd"].map({"Y": 1.0, "N": 0.0})
    X["franchise"] = df["sbafoia__FranchiseCode"].notna().astype(float)
    X["project_state"] = df["sbafoia__ProjectState"]
    # sub-programme at approval (standard 7(a), SBA Express, ...): fixed when the loan is approved
    X["sba_subprogram"] = df["product_type_original"].str.replace("SBA 7(a): ", "", regex=False)
    X["naics3"] = pd.to_numeric(df["naics_code"], errors="coerce").astype("Int64").astype(str).str[:3].where(naics2.notna())
    X["lender_out_of_state"] = (df["sbafoia__BankState"] != df["sbafoia__ProjectState"]).astype(float).where(
        df["sbafoia__BankState"].notna() & df["sbafoia__ProjectState"].notna())
    D = pd.DataFrame(index=df.index)
    D["d_sector_naics2"] = naics2
    D["d_business_age_years"] = age
    D["d_business_type"] = df["sbafoia__BusinessType"].str.lower()
    D["d_fixed_rate"] = X["fixed_rate"]
    return df, X, D, df["sbafoia__ApprovalFY"]


BUILDERS = {"bnpl": bnpl, "car_loan": car, "home_loan": home, "sme_lending": sme}
TIME_KEY = {"home_loan": "issue_year", "sme_lending": "approval_fy"}


def main():
    meta_path = os.path.join(OUT, "feature_sets.json")
    meta = json.load(open(meta_path)) if ONLY and os.path.exists(meta_path) else {}
    for uc, fn in BUILDERS.items():
        if ONLY and uc not in ONLY:
            continue
        df, X, D, t = fn()
        y = df["target_default"].astype(int)
        out = pd.concat([df[CORE].reset_index(drop=True), X.reset_index(drop=True), D.reset_index(drop=True)], axis=1)
        out = out.loc[:, ~out.columns.duplicated()]
        if t is not None:
            out[TIME_KEY[uc]] = t.to_numpy()
        idx_tr, idx_te = train_test_split(np.arange(len(out)), test_size=0.2, stratify=y, random_state=SEED)
        out["split"] = "train"
        out.loc[idx_te, "split"] = "test"
        research = list(X.columns)
        deploy = list(D.columns)
        path = os.path.join(OUT, f"{uc}_model_ready.csv")
        out.to_csv(path, index=False)
        h = hashlib.sha256(open(path, "rb").read()).hexdigest()
        back = pd.read_csv(path, nrows=5)
        assert list(back.columns) == list(out.columns)
        cat = lambda cols: [c for c in cols if not pd.api.types.is_numeric_dtype(out[c])]
        meta[uc] = {
            "file": f"{uc}_model_ready.csv", "sha256": h, "source_id": df["source_id"].iloc[0],
            "rows": int(len(out)), "rows_train": int((out.split == "train").sum()), "rows_test": int((out.split == "test").sum()),
            "default_rate": round(float(y.mean()), 5), "target_definition": df["target_definition"].iloc[0],
            "currency": df["currency_iso4217"].iloc[0], "time_key": TIME_KEY.get(uc),
            "research_features": research, "research_categorical": cat(research),
            "deployable_features": deploy, "deployable_categorical": cat(deploy),
            "fill_rate": {c: round(float(out[c].notna().mean()), 4) for c in research + deploy},
        }
        print(f"{uc}: {len(out):,} rows, default {y.mean():.4f}, research {len(research)}, deployable {len(deploy)} -> {path}", flush=True)
        del df, X, D, out
    meta = {uc: meta[uc] for uc in BUILDERS if uc in meta}
    json.dump(meta, open(meta_path, "w"), indent=1)


if __name__ == "__main__":
    main()
