"""
Gallios training-dataset builder (Pakistan-calibrated)
======================================================
Builds one master CSV plus one CSV per scoring use case (bnpl, car_loan, home_loan,
sme_lending). See data/final/DATASET_SOURCES.md for every source and its licence.

Method
------
1. Anchor dataset per use case = a real lending book with a REAL observed default label.
   No Pakistani loan book with outcomes is publicly available, so the labels come from:
     bnpl        -> Home Credit Default Risk (POS / consumer instalment lender, emerging markets)
     car_loan    -> L&T Vehicle Loan Default Prediction (vehicle loans, India - closest market)
     home_loan   -> Lending Club 2007-2014, purpose in {house, home_improvement}
     sme_lending -> U.S. SBA 7(a) national loan book
2. Every money column is converted to PKR (income-median calibration against PBS HIES 2024-25,
   or a fixed FX rate where the anchor has no income), so all files are in Pakistani rupees.
3. Every domain the anchor does not observe is filled from PAKISTANI data by statistical
   matching (rank hot-deck on a NON-target key such as income or business size):
     - PBS HIES 2024-25 households (30k): province, urban/rural, utility bills, mobile/internet
       spend, Easypaisa/JazzCash/bank account ownership, committees, savings, gold, securities
     - PBS HIES 2024-25 household enterprises (Section 11): revenue, cost structure, business
       utility bill, taxes & licence fees, digital-platform selling
     - Pakistan's Largest E-Commerce Dataset (2016-18): customer payment behaviour (COD vs
       Easypaisa/JazzCash), cancellations, refunds; vendor storefront performance
   Only SME bureau data (no Pakistani public source) still comes from a foreign donor.
   Every domain carries a `<domain>__provenance` column ("native:..." or "matched:...").

Leakage guard: post-outcome columns (SBA ChgOffPrinGr/ChgOffDate/BalanceGross/Term, LC payment
and recovery fields) are never used; the target is never used for matching.

Usage:  python -I build_gallios_datasets.py <raw_dir> <out_dir>
"""
import glob
import os
import sys

import numpy as np
import pandas as pd

RNG = np.random.default_rng(42)
RAW, OUT = (os.path.abspath(p) for p in sys.argv[1:3])
os.makedirs(OUT, exist_ok=True)

# Fixed FX rates (approx. 2025 averages) for anchors without an income column
INR_TO_PKR = 3.3
USD_TO_PKR = 280.0

PROVINCE = {1: "Khyber Pakhtunkhwa", 2: "Punjab", 3: "Sindh", 4: "Balochistan"}
REGION = {1: "urban", 2: "rural"}


def P(*parts):
    return os.path.join(RAW, *parts)


def read_parquet_dir(name):
    files = sorted(glob.glob(P("home_credit", name, "*.parquet")))
    return pd.concat([pd.read_parquet(f) for f in files], ignore_index=True)


def pct(s, w=None):
    """Percentile rank in (0,1]; weighted when w is given."""
    s = pd.Series(s).astype(float).fillna(pd.Series(s).astype(float).median())
    if w is None:
        return s.rank(pct=True, method="average").to_numpy()
    order = np.argsort(s.to_numpy(), kind="stable")
    cw = np.cumsum(np.asarray(w, float)[order])
    out = np.empty(len(s))
    out[order] = cw / cw[-1]
    return out


def hot_deck(anchor_key, donor_key, donor_df, anchor_strata=None, donor_strata=None, jitter=0.01):
    """Return donor_df rows aligned to anchor rows, chosen by nearest percentile key
    (optionally within strata). Small jitter spreads anchors over neighbouring donors."""
    anchor_key = np.asarray(anchor_key, float)
    donor_key = np.asarray(donor_key, float)
    idx = np.empty(len(anchor_key), dtype=np.int64)
    a_str = np.zeros(len(anchor_key), int) if anchor_strata is None else np.asarray(anchor_strata)
    d_str = np.zeros(len(donor_key), int) if donor_strata is None else np.asarray(donor_strata)
    for s in np.unique(a_str):
        am = np.where(a_str == s)[0]
        dm = np.where(d_str == s)[0]
        if len(dm) < 30:
            dm = np.arange(len(donor_key))
        order = dm[np.argsort(donor_key[dm], kind="stable")]
        keys = donor_key[order]
        q = np.clip(anchor_key[am] + RNG.normal(0, jitter, len(am)), keys.min(), keys.max())
        pos = np.clip(np.searchsorted(keys, q), 0, len(keys) - 1)
        idx[am] = order[pos]
    return donor_df.iloc[idx].reset_index(drop=True)


def prefix(df, domain):
    return df.add_prefix(f"{domain}__")


def safe_div(a, b):
    a = np.asarray(a, float)
    b = np.asarray(b, float)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where((b == 0) | ~np.isfinite(b), np.nan, a / b)


# ---------------------------------------------------------------------------
# Pakistani donors
# ---------------------------------------------------------------------------
HIES = ("pbs_hies_2024_25", "Stata data")


def _hies(name):
    return pd.read_stata(P(*HIES, name + ".dta"), convert_categoricals=False)


def donor_pk_households():
    """PBS HIES 2024-25: one row per household, money in PKR (2024-25)."""
    print("[donor] PBS HIES 2024-25 households")
    ros = _hies("plist_roster")
    hh = ros.groupby("hhcode").agg(province=("province", "first"), region=("region", "first"),
                                   household_size=("idc", "size"), weight=("weight", "first"))
    head = ros[ros["s1aq02"] == 1].groupby("hhcode")["s1aq51"].first().rename("head_age")
    hh = hh.join(head)

    inc = _hies("sec_1b_emp_income")
    wage = inc["s1bq08"].fillna(inc["s1bq06"] * inc["s1bq07"].fillna(12))
    inc["earned"] = wage.fillna(0) + inc[["s1bq10", "s1bq11", "s1bq13"]].fillna(0).sum(axis=1)
    inc["platform"] = inc["s1bq14"].isin([1, 2, 3]).astype(int)
    hh = hh.join(inc.groupby("hhcode").agg(earned=("earned", "sum"),
                                           digital_platform_earner=("platform", "max"),
                                           digital_platform_income=("s1bq16", "sum")))

    sheet = _enterprise_sheets()
    sheet["net"] = (sheet["annual_revenue"] - sheet["annual_operating_cost"]) * sheet["revenue_kept_share"]
    hh = hh.join(sheet.groupby("hhcode")["net"].sum().rename("enterprise_net"))

    tr = _hies("sec_8a").pivot_table(index="hhcode", columns="code", values="c02", aggfunc="sum")
    tr = tr.reindex(columns=[801, 805, 806, 807, 808, 802, 820, 821, 831])
    hh = hh.join(pd.DataFrame({
        "transfers_in": tr[[802, 805, 806, 807, 808, 820, 821]].fillna(0).sum(axis=1),
        "committee_received_annual": tr[801], "committee_paid_annual": tr[831]}))
    hh["annual_income"] = (hh["earned"].fillna(0) + hh["enterprise_net"].fillna(0).clip(lower=0)
                           + hh["transfers_in"].fillna(0))

    exp = _hies("sec_6a_consum_exp")
    ex = exp.pivot_table(index="hhcode", columns="itc", values="v1", aggfunc="sum")
    ex = ex.reindex(columns=[44101, 45101, 45201, 83001, 83002])
    hh = hh.join(pd.DataFrame({
        "water_bill_monthly": ex[44101], "electricity_bill_monthly": ex[45101],
        "gas_bill_monthly": ex[45201],
        "mobile_charges_monthly": ex[83001] / 12.0, "internet_charges_monthly": ex[83002] / 12.0}))

    ict = _hies("sec_02c_ict")
    ict["own_phone"] = ict["s2cq02"].isin([1, 2, 3]).astype(int)
    ict["smart"] = ict["s2cq02"].isin([2, 3]).astype(int)
    ict["net"] = (ict["s2cq05"] == 1).astype(int)
    ict["mm"] = ict["s2cq15"].isin([2, 3]).astype(int)
    ict["bank"] = ict["s2cq15"].isin([1, 3]).astype(int)
    ict["online_buy"] = ict[[f"s2cq11{i}" for i in range(1, 9)]].notna().any(axis=1).astype(int)
    ict["online_mm"] = (ict["s2cq114"] == 4).astype(int)
    hh = hh.join(ict.groupby("hhcode").agg(
        phones_owned=("own_phone", "sum"), smartphone_owner=("smart", "max"),
        internet_user_share=("net", "mean"), has_mobile_money_account=("mm", "max"),
        has_bank_account=("bank", "max"), online_shopper=("online_buy", "max"),
        pays_online_with_mobile_money=("online_mm", "max")))

    fin = _hies("sec_9b").pivot_table(index="hhcode", columns="code", values="c02", aggfunc="sum")
    fin = fin.reindex(columns=[951, 953, 955, 958, 960, 963, 965, 966])
    hh = hh.join(pd.DataFrame({
        "savings_total": fin[951], "profit_on_savings_annual": fin[953],
        "gold_jewellery_value": fin[955], "securities_value": fin[958],
        "dividends_annual": fin[960], "loans_owed": fin[963], "loans_repaid_annual": fin[965],
        "loan_profit_paid_annual": fin[966]}))
    hh = hh[hh["annual_income"] > 0].reset_index()
    hh["monthly_income"] = hh["annual_income"] / 12.0
    print(f"    {len(hh):,} households with income; median monthly income PKR {hh['monthly_income'].median():,.0f}")
    return hh


def _psic_group(code):
    d2 = pd.to_numeric(code, errors="coerce") // 100
    return np.select([d2.between(1, 3), d2.between(10, 33), d2.between(41, 43), d2.between(45, 47),
                      d2.between(49, 53), d2.between(55, 56)],
                     ["agri", "manufacturing", "construction", "trade", "transport", "food"], "services")


def _naics_group(n2):
    return np.select([n2.eq("11"), n2.isin(["31", "32", "33"]), n2.eq("23"), n2.isin(["42", "44", "45"]),
                      n2.isin(["48", "49"]), n2.eq("72")],
                     ["agri", "manufacturing", "construction", "trade", "transport", "food"], "services")


def _enterprise_sheets():
    """One row per HIES Section 11 enterprise sheet. Subtotal rows (220/230/250) are mostly blank,
    so costs are summed from the item rows: general 201-211, materials 221-229, special 241-245.
    Asset values (290/291) and revenue-kept share (293) are recorded in column s11a."""
    ent = _hies("sec_11ab_nonagri")
    key = ["hhcode", "idc", "sheetno"]
    c = ent.pivot_table(index=key, columns="code", values="s11c", aggfunc="sum")
    a = ent.pivot_table(index=key, columns="code", values="s11a", aggfunc="sum").reindex(c.index)
    cost_codes = [x for x in c.columns if 201 <= x <= 211 or 221 <= x <= 229 or 241 <= x <= 245]
    def col(df, k):
        return df[k] if k in df.columns else pd.Series(np.nan, index=df.index)

    kept = col(a, 293)
    out = pd.DataFrame({
        "industry_psic4": ent.groupby(key)["ind_code"].first().reindex(c.index),
        "annual_revenue": col(c, 285),
        "annual_operating_cost": c[cost_codes].fillna(0).sum(axis=1),
        "utility_annual": col(c, 201), "utility_bill_monthly": col(a, 201).fillna(col(c, 201) / 12.0),
        "taxes_fees_annual": col(c, 210).fillna(0),
        "business_assets_value": col(a, 290).fillna(0) + col(a, 291).fillna(0),
        "revenue_kept_share": (kept.where(kept > 0, 100) / 100.0).clip(upper=1),
    })
    return out.reset_index()


def donor_pk_enterprises():
    """PBS HIES 2024-25 Section 11: household non-agricultural enterprises (<=9 workers)."""
    print("[donor] PBS HIES 2024-25 enterprises")
    d = _enterprise_sheets()
    d["sector"] = _psic_group(d["industry_psic4"])
    d["profit_margin"] = np.clip(safe_div(d["annual_revenue"] - d["annual_operating_cost"], d["annual_revenue"]), -1, 1)
    d["utility_to_revenue"] = np.clip(safe_div(d["utility_annual"], d["annual_revenue"]), 0, 1)
    inc = _hies("sec_1b_emp_income").drop_duplicates(["hhcode", "idc"]).set_index(["hhcode", "idc"])[["s1bq14", "s1bq16"]]
    d = d.join(inc, on=["hhcode", "idc"])
    d["sells_on_digital_platform"] = d["s1bq14"].isin([1, 2, 3]).astype(int)
    d["digital_platform_income_annual"] = d["s1bq16"]
    d = d[d["annual_revenue"] > 0].drop(columns=["s1bq14", "s1bq16"]).reset_index(drop=True)
    print(f"    {len(d):,} enterprises with revenue; median margin {d['profit_margin'].median():.2f}")
    return d


PK_WALLET = {"Easypay", "jazzwallet", "easypay_voucher", "jazzvoucher", "Easypay_MA"}
PK_CARD_BANK = {"Payaxis", "bankalfalah", "ublcreditcard", "apg", "mcblite", "mygateway", "internetbanking"}
PK_OK = {"complete", "received", "paid", "closed", "cod"}
PK_REFUND = {"order_refunded", "refund"}


def _pk_ecom():
    e = pd.read_csv(P("pk_ecommerce", "Pakistan Biggest Ecommerce Analysis-Ready Dataset.csv"),
                    usecols=["sku", "status", "created_at", "grand_total", "payment_method",
                             "increment_id", "Customer ID", "category_name_1"], low_memory=False)
    e["date"] = pd.to_datetime(e["created_at"], format="%m/%d/%Y", errors="coerce")
    e["wallet"] = e["payment_method"].isin(PK_WALLET).astype(float)
    e["cod"] = e["payment_method"].isin({"cod", "cashatdoorstep"}).astype(float)
    e["card"] = e["payment_method"].isin(PK_CARD_BANK).astype(float)
    e["ok"] = e["status"].isin(PK_OK).astype(float)
    e["cancel"] = (e["status"] == "canceled").astype(float)
    e["refund"] = e["status"].isin(PK_REFUND).astype(float)
    return e


def donor_pk_ecommerce(e):
    """Pakistan's Largest E-Commerce Dataset: per-customer and per-vendor profiles (PKR 2016-18)."""
    print("[donor] Pakistan e-commerce customers & vendors")

    def profile(g):
        months = ((g["date"].max() - g["date"].min()).dt.days / 30.44).clip(lower=1)
        orders = g["increment_id"].nunique()
        return pd.DataFrame({
            "months_active": months, "orders": orders,
            "gross_value": g["grand_total"].sum(),
            "monthly_value": g["grand_total"].sum() / months,
            "avg_order_value": g["grand_total"].mean(),
            "mobile_wallet_share": g["wallet"].mean(), "cod_share": g["cod"].mean(),
            "card_bank_share": g["card"].mean(), "fulfilled_rate": g["ok"].mean(),
            "cancel_rate": g["cancel"].mean(), "refund_rate": g["refund"].mean(),
            "categories": g["category_name_1"].nunique(),
        })
    cust = profile(e.groupby("Customer ID")).reset_index(drop=True)
    v = e[e["sku"].astype(str).str.contains("_")].copy()
    v["vendor"] = v["sku"].astype(str).str.split("_").str[0].str.lower()
    vend = profile(v.groupby("vendor"))
    vend = vend[vend["orders"] >= 20].reset_index(drop=True)
    print(f"    {len(cust):,} customers, {len(vend):,} vendors (SKU prefix, >=20 orders)")
    return cust, vend


def pk_household_block(hh_m, anchor_monthly_income_pkr):
    """Turn matched HIES households into Gallios domain blocks. Bills/assets are carried as a
    ratio to the HIES household's income, re-applied to the anchor's PKR income."""
    def r(col):  # monthly amount as a share of HIES income, applied to the anchor's PKR income
        return safe_div(hh_m[col], hh_m["monthly_income"]) * anchor_monthly_income_pkr

    def ra(col):  # annual amount, same transfer
        return safe_div(hh_m[col], hh_m["annual_income"]) * anchor_monthly_income_pkr * 12

    ctx = pd.DataFrame({"province": hh_m["province"].map(PROVINCE), "region": hh_m["region"].map(REGION),
                        "household_size": hh_m["household_size"]})
    telco = pd.DataFrame({
        "mobile_charges_monthly": r("mobile_charges_monthly"),
        "internet_charges_monthly": r("internet_charges_monthly"),
        "smartphone_owner": hh_m["smartphone_owner"], "phones_in_household": hh_m["phones_owned"],
        "internet_user_share": hh_m["internet_user_share"]})
    wallet = pd.DataFrame({
        "has_mobile_money_account": hh_m["has_mobile_money_account"],
        "has_bank_account": hh_m["has_bank_account"],
        "online_shopper": hh_m["online_shopper"],
        "pays_online_with_mobile_money": hh_m["pays_online_with_mobile_money"],
        "committee_contribution_annual": ra("committee_paid_annual"),
        "committee_payout_annual": ra("committee_received_annual")})
    bills = hh_m[["electricity_bill_monthly", "gas_bill_monthly", "water_bill_monthly"]]
    utility = pd.DataFrame({
        "electricity_bill_monthly": r("electricity_bill_monthly"),
        "gas_bill_monthly": r("gas_bill_monthly"),
        "water_bill_monthly": r("water_bill_monthly"),
        "has_gas_connection": hh_m["gas_bill_monthly"].gt(0).astype(int),
        "total_bills_to_income": safe_div(bills.fillna(0).sum(axis=1), hh_m["monthly_income"])})
    invest = pd.DataFrame({
        "savings_total": ra("savings_total"),
        "profit_on_savings_annual": ra("profit_on_savings_annual"),
        "gold_jewellery_value": ra("gold_jewellery_value"),
        "securities_value": ra("securities_value"),
        "dividends_annual": ra("dividends_annual"),
        "has_securities": hh_m["securities_value"].gt(0).astype(int)})
    return ctx, telco, wallet, utility, invest


def hies_match(anchor_key, hh):
    return hot_deck(anchor_key, pct(hh["monthly_income"], hh["weight"]), hh)


# ---------------------------------------------------------------------------
# Lending Club helpers (home_loan anchor + SME bureau donor)
# ---------------------------------------------------------------------------
LC_BAD = {"Charged Off", "Default", "Late (31-120 days)",
          "Does not meet the credit policy. Status:Charged Off"}
LC_GOOD = {"Fully Paid", "Does not meet the credit policy. Status:Fully Paid"}


def load_lending_club():
    print("[load] Lending Club 2007-2014")
    cols = ["id", "loan_amnt", "term", "installment", "emp_length", "home_ownership", "annual_inc",
            "verification_status", "issue_d", "loan_status", "purpose", "dti",
            "delinq_2yrs", "earliest_cr_line", "inq_last_6mths", "mths_since_last_delinq",
            "mths_since_last_record", "open_acc", "pub_rec", "revol_bal", "revol_util", "total_acc",
            "collections_12_mths_ex_med", "acc_now_delinq", "tot_coll_amt", "tot_cur_bal",
            "total_rev_hi_lim"]
    lc = pd.read_csv(P("lending_club", "loan_data_2007_2014.csv"), usecols=lambda c: c in cols,
                     low_memory=False)
    lc = lc[lc["loan_status"].isin(LC_BAD | LC_GOOD)].copy()
    lc["target_default"] = lc["loan_status"].isin(LC_BAD).astype(int)
    lc["issue_dt"] = pd.to_datetime(lc["issue_d"], format="%b-%y", errors="coerce")
    lc["ecl_dt"] = pd.to_datetime(lc["earliest_cr_line"], format="%b-%y", errors="coerce")
    lc.loc[lc["ecl_dt"] > lc["issue_dt"], "ecl_dt"] -= pd.DateOffset(years=100)
    lc["revol_util"] = pd.to_numeric(lc["revol_util"].astype(str).str.rstrip("%"), errors="coerce")
    lc["term_months"] = lc["term"].astype(str).str.extract(r"(\d+)").astype(float)
    lc["emp_years"] = (lc["emp_length"].astype(str).str.replace("< 1", "0", regex=False)
                       .str.extract(r"(\d+)").astype(float))
    return lc.reset_index(drop=True)


def lc_bureau_block(d, fx):
    hist = (d["issue_dt"] - d["ecl_dt"]).dt.days / 30.44
    return pd.DataFrame({
        "credit_history_months": hist,
        "open_credit_accounts": d["open_acc"],
        "total_credit_accounts": d["total_acc"],
        "revolving_utilization": d["revol_util"] / 100.0,
        "revolving_balance": d["revol_bal"] * fx,
        "revolving_credit_limit": d["total_rev_hi_lim"] * fx,
        "total_outstanding_balance": d["tot_cur_bal"] * fx,
        "delinquencies_2y": d["delinq_2yrs"],
        "accounts_now_delinquent": d["acc_now_delinq"],
        "months_since_last_delinquency": d["mths_since_last_delinq"],
        "public_records_defaults": d["pub_rec"],
        "months_since_last_public_record": d["mths_since_last_record"],
        "collections_12m": d["collections_12_mths_ex_med"],
        "collection_amount": d["tot_coll_amt"] * fx,
        "inquiries_6m": d["inq_last_6mths"],
    }).reset_index(drop=True)


# ---------------------------------------------------------------------------
# Anchor 1: BNPL  <- Home Credit
# ---------------------------------------------------------------------------
def build_bnpl(hh, pk_cust):
    print("[anchor] BNPL <- Home Credit")
    app = read_parquet_dir("application_train_dated")
    app = app[app["TARGET"].notna()].reset_index(drop=True)
    key = "SK_ID_CURR"

    cc = read_parquet_dir("credit_card_balance")
    cc["util"] = safe_div(cc["AMT_BALANCE"], cc["AMT_CREDIT_LIMIT_ACTUAL"])
    cc["min_paid"] = (cc["AMT_PAYMENT_CURRENT"] >= cc["AMT_INST_MIN_REGULARITY"]).astype(float)
    cc["dpd_flag"] = (cc["SK_DPD"] > 0).astype(float)
    cca = cc[cc["MONTHS_BALANCE"] >= -12].groupby(key).agg(
        card_avg_balance_12m=("AMT_BALANCE", "mean"), card_credit_limit=("AMT_CREDIT_LIMIT_ACTUAL", "max"),
        card_avg_utilization_12m=("util", "mean"), card_min_due_avg=("AMT_INST_MIN_REGULARITY", "mean"),
        card_min_due_met_rate=("min_paid", "mean"), card_dpd_months_12m=("dpd_flag", "sum"),
        card_avg_atm_drawings=("AMT_DRAWINGS_ATM_CURRENT", "mean"))
    del cc

    ins = read_parquet_dir("installments_payments")
    ins["late_days"] = (ins["DAYS_ENTRY_PAYMENT"] - ins["DAYS_INSTALMENT"]).clip(lower=0)
    ins["late_flag"] = (ins["late_days"] > 0).astype(float)
    ins["underpaid"] = (ins["AMT_PAYMENT"] < ins["AMT_INSTALMENT"] * 0.99).astype(float)
    g = ins.groupby(key)
    insa = g.agg(instalments_count=("AMT_INSTALMENT", "size"), instalment_late_rate=("late_flag", "mean"),
                 instalment_avg_days_late=("late_days", "mean"), instalment_underpaid_rate=("underpaid", "mean"))
    insa["instalment_paid_to_due_ratio"] = safe_div(g["AMT_PAYMENT"].sum(), g["AMT_INSTALMENT"].sum())
    del ins, g

    pos = read_parquet_dir("POS_CASH_balance")
    pos["dpd_flag"] = (pos["SK_DPD_DEF"] > 0).astype(float)
    posa = pos.groupby(key).agg(pos_loans_count=("SK_ID_PREV", "nunique"), pos_dpd_months=("dpd_flag", "sum"))
    del pos

    prev = read_parquet_dir("previous_application")
    prev["refused"] = (prev["NAME_CONTRACT_STATUS"] == "Refused").astype(float)
    prev["is_pos"] = (prev["NAME_PORTFOLIO"] == "POS").astype(float)
    preva = prev.groupby(key).agg(prev_applications=("SK_ID_PREV", "size"),
                                  prev_refusal_rate=("refused", "mean"), prev_pos_share=("is_pos", "mean"))
    del prev

    b = read_parquet_dir("bureau")
    bb = read_parquet_dir("bureau_balance")
    bb["late"] = bb["STATUS"].isin(list("12345")).astype(float)
    bb["severe"] = bb["STATUS"].isin(list("345")).astype(float)
    bba = bb[bb["MONTHS_BALANCE"] >= -24].groupby("SK_ID_BUREAU").agg(late=("late", "sum"), severe=("severe", "sum"))
    b = b.merge(bba, left_on="SK_ID_BUREAU", right_index=True, how="left")
    b["active"] = (b["CREDIT_ACTIVE"] == "Active").astype(float)
    b["bad_debt"] = (b["CREDIT_ACTIVE"] == "Bad debt").astype(float)
    b["recent"] = (b["DAYS_CREDIT"] >= -180).astype(float)
    ba = b.groupby(key).agg(
        tradelines_total=("SK_ID_BUREAU", "size"), tradelines_active=("active", "sum"),
        credit_history_months=("DAYS_CREDIT", "min"), new_credit_6m=("recent", "sum"),
        max_days_overdue=("CREDIT_DAY_OVERDUE", "max"), late_months_24m=("late", "sum"),
        severe_late_months_24m=("severe", "sum"), prolongations=("CNT_CREDIT_PROLONG", "sum"),
        bad_debt_accounts=("bad_debt", "sum"), max_overdue_amount=("AMT_CREDIT_MAX_OVERDUE", "max"))
    ba["credit_history_months"] = -ba["credit_history_months"] / 30.44
    act = b[b["CREDIT_ACTIVE"] == "Active"]
    ba = ba.join(act.groupby(key).agg(active_outstanding=("AMT_CREDIT_SUM_DEBT", "sum"),
                                      active_credit_limit=("AMT_CREDIT_SUM", "sum"),
                                      active_overdue_amount=("AMT_CREDIT_SUM_OVERDUE", "sum")))
    ba["active_utilization"] = safe_div(ba["active_outstanding"], ba["active_credit_limit"])
    del b, bb

    app = (app.merge(cca, on=key, how="left").merge(insa, on=key, how="left")
              .merge(posa, on=key, how="left").merge(preva, on=key, how="left").merge(ba, on=key, how="left"))

    # PKR calibration: Home Credit income distribution -> HIES household income (median-anchored)
    raw_mi = app["AMT_INCOME_TOTAL"] / 12.0
    fx = hh["monthly_income"].median() / raw_mi.median()
    mi = raw_mi * fx
    banking = pd.DataFrame({
        "monthly_income": mi, "income_type": app["NAME_INCOME_TYPE"],
        "employment_years": (-app["DAYS_EMPLOYED"].where(app["DAYS_EMPLOYED"] < 0)) / 365.25,
        "occupation": app["OCCUPATION_TYPE"], "organization_type": app["ORGANIZATION_TYPE"],
        "age_years": -app["DAYS_BIRTH"] / 365.25, "education": app["NAME_EDUCATION_TYPE"],
        "family_status": app["NAME_FAMILY_STATUS"], "children_count": app["CNT_CHILDREN"],
        "owns_car": (app["FLAG_OWN_CAR"] == "Y").astype(int),
        "owns_realty": (app["FLAG_OWN_REALTY"] == "Y").astype(int),
        "requested_amount": app["AMT_CREDIT"] * fx, "goods_price": app["AMT_GOODS_PRICE"] * fx,
        "requested_instalment": app["AMT_ANNUITY"] * fx, "contract_type": app["NAME_CONTRACT_TYPE"],
        "instalment_to_income": safe_div(app["AMT_ANNUITY"], raw_mi),
        "card_avg_balance_12m": app["card_avg_balance_12m"] * fx,
        "card_credit_limit": app["card_credit_limit"] * fx,
        "card_avg_utilization_12m": app["card_avg_utilization_12m"],
        "card_min_due_avg": app["card_min_due_avg"] * fx,
        "card_min_due_met_rate": app["card_min_due_met_rate"],
        "card_dpd_months_12m": app["card_dpd_months_12m"],
        "card_avg_atm_drawings": app["card_avg_atm_drawings"] * fx,
        **{c: app[c] for c in ["instalments_count", "instalment_late_rate", "instalment_avg_days_late",
                               "instalment_underpaid_rate", "instalment_paid_to_due_ratio",
                               "pos_loans_count", "pos_dpd_months", "prev_applications",
                               "prev_refusal_rate", "prev_pos_share"]},
    })
    bureau = pd.DataFrame({
        **{c: app[c] for c in ["tradelines_total", "tradelines_active", "credit_history_months",
                               "new_credit_6m", "max_days_overdue", "late_months_24m",
                               "severe_late_months_24m", "prolongations", "bad_debt_accounts",
                               "active_utilization"]},
        "max_overdue_amount": app["max_overdue_amount"] * fx,
        "active_outstanding": app["active_outstanding"] * fx,
        "active_credit_limit": app["active_credit_limit"] * fx,
        "active_overdue_amount": app["active_overdue_amount"] * fx,
        "inquiries_1m": app["AMT_REQ_CREDIT_BUREAU_MON"], "inquiries_3m": app["AMT_REQ_CREDIT_BUREAU_QRT"],
        "inquiries_12m": app["AMT_REQ_CREDIT_BUREAU_YEAR"],
        "external_score_1": app["EXT_SOURCE_1"], "external_score_2": app["EXT_SOURCE_2"],
        "external_score_3": app["EXT_SOURCE_3"],
    })
    hh_m = hies_match(pct(mi), hh)
    ctx, telco_pk, wallet_pk, _, _ = pk_household_block(hh_m, mi)
    telco = pd.concat([pd.DataFrame({
        "mobile_reachable": app["FLAG_CONT_MOBILE"], "work_phone_flag": app["FLAG_WORK_PHONE"],
        "home_phone_flag": app["FLAG_PHONE"], "email_flag": app["FLAG_EMAIL"],
        "months_since_device_change": -app["DAYS_LAST_PHONE_CHANGE"] / 30.44}), telco_pk], axis=1)
    c_m = hot_deck(pct(mi), pct(pk_cust["monthly_value"]), pk_cust)
    wallet = pd.concat([wallet_pk, pd.DataFrame({
        "online_orders_total": c_m["orders"], "online_months_active": c_m["months_active"],
        "online_spend_monthly_pkr_2016_18": c_m["monthly_value"],
        "avg_order_value_pkr_2016_18": c_m["avg_order_value"],
        "mobile_wallet_payment_share": c_m["mobile_wallet_share"],
        "cash_on_delivery_share": c_m["cod_share"], "card_bank_payment_share": c_m["card_bank_share"],
        "order_fulfilled_rate": c_m["fulfilled_rate"], "order_cancel_rate": c_m["cancel_rate"],
        "order_refund_rate": c_m["refund_rate"]})], axis=1)

    df = pd.concat([
        pd.DataFrame({"record_id": "HC-" + app[key].astype(str), "use_case": "bnpl",
                      "source_dataset": "home_credit_default_risk",
                      "target_default": app["TARGET"].astype(int)}),
        prefix(ctx, "pk_context"), prefix(banking, "banking"), prefix(bureau, "bureau"),
        prefix(telco, "telco"), prefix(wallet, "wallet")], axis=1)
    df["banking__provenance"] = "native:home_credit (amounts PKR-calibrated to HIES income)"
    df["bureau__provenance"] = "native:home_credit(bureau,bureau_balance)"
    df["telco__provenance"] = "native:home_credit(phone flags)+matched:pbs_hies_2024_25(mobile/internet)"
    df["wallet__provenance"] = "matched:pbs_hies_2024_25(accounts,committees)+matched:pk_ecommerce(customer payments)"
    df["pk_context__provenance"] = "matched:pbs_hies_2024_25"
    df["derived__dbr"] = safe_div(app["AMT_ANNUITY"] + app["card_min_due_avg"].fillna(0), raw_mi)
    df["derived__credit_utilization"] = app["card_avg_utilization_12m"].fillna(app["active_utilization"])
    df["derived__cash_flow_stability"] = 1 - df["derived__dbr"].clip(0, 1)
    df["derived__credit_history_length"] = app["credit_history_months"]
    return df


# ---------------------------------------------------------------------------
# Anchor 2: Car loan  <- L&T Vehicle Loan (INR -> PKR)
# ---------------------------------------------------------------------------
def _yrs_mon(s):
    x = s.astype(str).str.extract(r"(\d+)yrs (\d+)mon").astype(float)
    return x[0] * 12 + x[1]


def build_car(hh):
    print("[anchor] Car loan <- L&T vehicle loans")
    d = pd.read_csv(P("lt_vehicle_loan", "train.csv"))
    fx = INR_TO_PKR
    dob = pd.to_datetime(d["Date.of.Birth"], format="%d-%m-%y")
    dob = dob.where(dob.dt.year <= 2000, dob - pd.DateOffset(years=100))
    disb = pd.to_datetime(d["DisbursalDate"], format="%d-%m-%y")
    banking = pd.DataFrame({
        "employment_type": d["Employment.Type"].fillna("Unknown"),
        "age_years": (disb - dob).dt.days / 365.25,
        "loan_amount": d["disbursed_amount"] * fx, "vehicle_asset_cost": d["asset_cost"] * fx,
        "loan_to_value": d["ltv"] / 100.0, "down_payment_ratio": 1 - d["disbursed_amount"] / d["asset_cost"],
        "cnic_on_file": d["Aadhar_flag"], "driving_licence_on_file": d["Driving_flag"],
        "passport_on_file": d["Passport_flag"], "mobile_on_file": d["MobileNo_Avl_Flag"],
        "manufacturer_id": d["manufacturer_id"], "disbursal_month": disb.dt.month,
    })
    bureau = pd.DataFrame({
        "bureau_score": d["PERFORM_CNS.SCORE"], "bureau_score_band": d["PERFORM_CNS.SCORE.DESCRIPTION"],
        "tradelines_total": d["PRI.NO.OF.ACCTS"] + d["SEC.NO.OF.ACCTS"],
        "tradelines_active": d["PRI.ACTIVE.ACCTS"] + d["SEC.ACTIVE.ACCTS"],
        "tradelines_overdue": d["PRI.OVERDUE.ACCTS"] + d["SEC.OVERDUE.ACCTS"],
        "secured_tradelines_total": d["SEC.NO.OF.ACCTS"],
        "outstanding_balance": (d["PRI.CURRENT.BALANCE"] + d["SEC.CURRENT.BALANCE"]) * fx,
        "sanctioned_limit": (d["PRI.SANCTIONED.AMOUNT"] + d["SEC.SANCTIONED.AMOUNT"]) * fx,
        "monthly_instalments": (d["PRIMARY.INSTAL.AMT"] + d["SEC.INSTAL.AMT"]) * fx,
        "new_accounts_6m": d["NEW.ACCTS.IN.LAST.SIX.MONTHS"],
        "delinquent_accounts_6m": d["DELINQUENT.ACCTS.IN.LAST.SIX.MONTHS"],
        "avg_account_age_months": _yrs_mon(d["AVERAGE.ACCT.AGE"]),
        "credit_history_months": _yrs_mon(d["CREDIT.HISTORY.LENGTH"]),
        "inquiries_total": d["NO.OF_INQUIRIES"],
    })
    bureau["utilization"] = safe_div(bureau["outstanding_balance"].clip(lower=0), bureau["sanctioned_limit"])
    fbr = pd.DataFrame({"ntn_registered": d["PAN_flag"], "voter_registration_on_file": d["VoterID_flag"]})
    hh_m = hies_match(pct(d["asset_cost"]), hh)  # vehicle price tracks household income
    ctx = pd.DataFrame({"province": hh_m["province"].map(PROVINCE), "region": hh_m["region"].map(REGION),
                        "household_size": hh_m["household_size"]})
    df = pd.concat([
        pd.DataFrame({"record_id": "LT-" + d["UniqueID"].astype(str), "use_case": "car_loan",
                      "source_dataset": "lt_vehicle_loan_default", "target_default": d["loan_default"].astype(int)}),
        prefix(ctx, "pk_context"), prefix(banking, "banking"), prefix(bureau, "bureau"), prefix(fbr, "fbr")], axis=1)
    df["banking__provenance"] = f"native:lt_vehicle_loan (INR x {INR_TO_PKR} -> PKR)"
    df["bureau__provenance"] = "native:lt_vehicle_loan(CIBIL/PERFORM CNS)"
    df["fbr__provenance"] = "native:lt_vehicle_loan(PAN tax-ID flag)"
    df["pk_context__provenance"] = "matched:pbs_hies_2024_25"
    df["derived__car_ltv"] = banking["loan_to_value"]
    df["derived__credit_utilization"] = bureau["utilization"]
    df["derived__credit_history_length"] = bureau["credit_history_months"]
    return df


# ---------------------------------------------------------------------------
# Anchor 3: Home loan <- Lending Club (house / home_improvement), PKR-calibrated
# ---------------------------------------------------------------------------
def build_home(lc, hh):
    print("[anchor] Home loan <- Lending Club house/home_improvement")
    d = lc[lc["purpose"].isin(["house", "home_improvement"])].reset_index(drop=True)
    raw_mi = d["annual_inc"] / 12.0
    fx = hh["monthly_income"].median() / raw_mi.median()
    mi = raw_mi * fx
    banking = pd.DataFrame({
        "monthly_income": mi, "employment_years": d["emp_years"],
        "home_ownership": d["home_ownership"], "loan_purpose": d["purpose"],
        "loan_amount": d["loan_amnt"] * fx, "loan_term_months": d["term_months"],
        "monthly_instalment": d["installment"] * fx, "instalment_to_income": safe_div(d["installment"], raw_mi),
    })
    bureau = lc_bureau_block(d, fx)
    bureau["debt_to_income_ratio"] = d["dti"] / 100.0
    fbr = pd.DataFrame({"declared_annual_income": mi * 12,
                        "income_verification_status": d["verification_status"],
                        "income_verified": (d["verification_status"] != "Not Verified").astype(int)})
    hh_m = hies_match(pct(mi), hh)
    ctx, _, _, util, inv = pk_household_block(hh_m, mi)
    df = pd.concat([
        pd.DataFrame({"record_id": "LC-" + d["id"].astype(str), "use_case": "home_loan",
                      "source_dataset": "lending_club_2007_2014", "target_default": d["target_default"]}),
        prefix(ctx, "pk_context"), prefix(banking, "banking"), prefix(bureau, "bureau"), prefix(fbr, "fbr"),
        prefix(util, "utility"), prefix(inv, "investment")], axis=1)
    df["banking__provenance"] = "native:lending_club (amounts PKR-calibrated to HIES income)"
    df["bureau__provenance"] = "native:lending_club(credit report fields)"
    df["fbr__provenance"] = "native:lending_club(income verification)"
    df["utility__provenance"] = "matched:pbs_hies_2024_25(electricity/gas/water bills)"
    df["investment__provenance"] = "matched:pbs_hies_2024_25(savings, gold, securities)"
    df["pk_context__provenance"] = "matched:pbs_hies_2024_25"
    df["derived__dbr"] = d["dti"] / 100.0 + safe_div(d["installment"], raw_mi)
    df["derived__asset_coverage"] = safe_div(
        inv[["savings_total", "gold_jewellery_value", "securities_value"]].fillna(0).sum(axis=1),
        banking["loan_amount"])
    df["derived__credit_history_length"] = bureau["credit_history_months"]
    df["derived__credit_utilization"] = bureau["revolving_utilization"]
    return df


# ---------------------------------------------------------------------------
# Anchor 4: SME lending <- SBA national (USD -> PKR)
# ---------------------------------------------------------------------------
def _money(s):
    return pd.to_numeric(s.astype(str).str.replace(r"[$,\s]", "", regex=True), errors="coerce")


def build_sme(lc, ent, vendors, hh):
    print("[anchor] SME <- SBA national")
    d = pd.read_csv(P("sba_national", "SBAnational.csv"), low_memory=False)
    d = d[d["MIS_Status"].isin(["CHGOFF", "P I F"])].reset_index(drop=True)
    # leakage guard. `Term` is shortened/zeroed on charged-off loans (median 49 vs 84 months,
    # Term==0 -> 92% default): keeping it inflates AUC 0.83 -> 0.98, so it is dropped.
    d = d.drop(columns=["ChgOffDate", "ChgOffPrinGr", "BalanceGross", "DisbursementDate", "Term"])
    fx = USD_TO_PKR
    gr, sba, disb = _money(d["GrAppv"]), _money(d["SBA_Appv"]), _money(d["DisbursementGross"])
    naics2 = d["NAICS"].astype(str).str[:2].where(d["NAICS"] != 0, "00")
    sector = _naics_group(naics2)
    fy = pd.to_numeric(d["ApprovalFY"].astype(str).str.extract(r"(\d{4})")[0], errors="coerce")
    size_pct = pct(gr)

    # Pakistani household enterprise of the same sector and size rank (PBS HIES Section 11)
    e_m = hot_deck(size_pct, pct(ent["annual_revenue"]), ent, anchor_strata=sector, donor_strata=ent["sector"])
    banking = pd.DataFrame({
        "loan_amount_approved": gr * fx, "loan_amount_disbursed": disb * fx,
        "guaranteed_share": safe_div(sba, gr),
        "revolving_line": d["RevLineCr"].map({"Y": 1, "N": 0}),
        "low_doc_program": d["LowDoc"].map({"Y": 1, "N": 0}),
        "lender_same_state": (d["State"] == d["BankState"]).astype(int),
        "approval_fy": fy,
        "business_annual_revenue": e_m["annual_revenue"],
        "business_operating_cost_annual": e_m["annual_operating_cost"],
        "business_profit_margin": e_m["profit_margin"],
        "business_assets_value": e_m["business_assets_value"],
    })
    fbr = pd.DataFrame({
        "industry_sector_naics2": naics2, "sector_group": sector,
        "business_status": d["NewExist"].map({1.0: "existing", 2.0: "new"}).fillna("unknown"),
        "business_age_over_2y": (d["NewExist"] == 1.0).astype(int),
        "employees": d["NoEmp"], "jobs_created": d["CreateJob"], "jobs_retained": d["RetainedJob"],
        "franchise": (~d["FranchiseCode"].isin([0, 1])).astype(int),
        "urban_rural": d["UrbanRural"].map({1: "urban", 2: "rural", 0: "undefined"}),
        "taxes_and_licence_fees_annual": e_m["taxes_fees_annual"],
        "pays_business_taxes": e_m["taxes_fees_annual"].gt(0).astype(int),
    })
    util = pd.DataFrame({
        "business_utility_bill_monthly": e_m["utility_bill_monthly"],
        "utility_to_revenue": e_m["utility_to_revenue"],
    })
    # e-commerce: Pakistani storefront (vendor) of similar size for trade/food/manufacturing sellers,
    # plus the matched owner's actual digital-platform selling from HIES
    online = np.isin(sector, ["trade", "food", "manufacturing"])
    v_m = hot_deck(size_pct, pct(vendors["gross_value"]), vendors)
    ecomm = pd.DataFrame({
        "has_storefront": online.astype(int),
        "storefront_months_active": v_m["months_active"],
        "storefront_orders_total": v_m["orders"],
        "storefront_monthly_gmv_pkr_2016_18": v_m["monthly_value"],
        "storefront_avg_order_value_pkr_2016_18": v_m["avg_order_value"],
        "storefront_fulfilled_rate": v_m["fulfilled_rate"],
        "storefront_cancel_rate": v_m["cancel_rate"],
        "storefront_refund_rate": v_m["refund_rate"],
        "storefront_mobile_wallet_share": v_m["mobile_wallet_share"],
    })
    ecomm.loc[~online, ecomm.columns.drop("has_storefront")] = np.nan
    ecomm["owner_sells_on_digital_platform"] = e_m["sells_on_digital_platform"]
    ecomm["owner_digital_platform_income_annual"] = e_m["digital_platform_income_annual"]
    # bureau: no Pakistani public source -> Lending Club small_business owners (USD -> PKR)
    lcs = lc[lc["purpose"] == "small_business"].reset_index(drop=True)
    b_m = hot_deck(size_pct, pct(lcs["loan_amnt"]), lc_bureau_block(lcs, fx))
    ctx_m = hh.set_index("hhcode").reindex(e_m["hhcode"]).reset_index()
    ctx = pd.DataFrame({"province": ctx_m["province"].map(PROVINCE), "region": ctx_m["region"].map(REGION),
                        "household_size": ctx_m["household_size"]})
    df = pd.concat([
        pd.DataFrame({"record_id": "SBA-" + d["LoanNr_ChkDgt"].astype(str), "use_case": "sme_lending",
                      "source_dataset": "sba_national_7a",
                      "target_default": (d["MIS_Status"] == "CHGOFF").astype(int)}),
        prefix(ctx, "pk_context"), prefix(banking, "banking"), prefix(fbr, "fbr"), prefix(b_m, "bureau"),
        prefix(util, "utility"), prefix(ecomm, "ecommerce")], axis=1)
    df["banking__provenance"] = (f"native:sba_national (USD x {USD_TO_PKR:.0f} -> PKR)"
                                 "+matched:pbs_hies_2024_25(enterprise financials)")
    df["fbr__provenance"] = "native:sba_national(NAICS, NewExist, NoEmp)+matched:pbs_hies_2024_25(taxes & fees)"
    df["bureau__provenance"] = "matched:lending_club(small_business borrowers; no Pakistani public source)"
    df["utility__provenance"] = "matched:pbs_hies_2024_25(business utility charges)"
    df["ecommerce__provenance"] = "matched:pk_ecommerce(vendor storefronts)+matched:pbs_hies_2024_25(digital platform)"
    df["pk_context__provenance"] = "matched:pbs_hies_2024_25"
    df["derived__profit_margin"] = e_m["profit_margin"]
    df["derived__credit_history_length"] = b_m["credit_history_months"]
    df["derived__credit_utilization"] = b_m["revolving_utilization"]
    return df


# ---------------------------------------------------------------------------
USE_CASE_DOMAINS = {
    "bnpl": ["banking", "wallet", "bureau", "telco"],
    "car_loan": ["banking", "bureau", "fbr"],
    "home_loan": ["banking", "bureau", "fbr", "utility", "investment"],
    "sme_lending": ["banking", "bureau", "fbr", "ecommerce", "utility"],
}
META = ["record_id", "use_case", "source_dataset", "target_default"]


def finalize(df, use_case):
    keep = META + [c for c in df.columns
                   if c.split("__")[0] in USE_CASE_DOMAINS[use_case] + ["derived", "pk_context"]]
    df = df[keep].replace([np.inf, -np.inf], np.nan)
    num = df.select_dtypes("number").columns
    df[num] = df[num].round(4)
    return df


def main():
    hh, ent = donor_pk_households(), donor_pk_enterprises()
    pk_cust, pk_vend = donor_pk_ecommerce(_pk_ecom())
    lc = load_lending_club()
    parts = {
        "bnpl": build_bnpl(hh, pk_cust),
        "car_loan": build_car(hh),
        "home_loan": build_home(lc, hh),
        "sme_lending": build_sme(lc, ent, pk_vend, hh),
    }
    summary = []
    for uc, df in parts.items():
        df = finalize(df, uc)
        parts[uc] = df
        df.to_csv(os.path.join(OUT, f"gallios_{uc}_dataset.csv"), index=False)
        summary.append((uc, len(df), df.shape[1], round(df["target_default"].mean(), 4)))
        print(f"  wrote {uc}: rows={len(df):,} cols={df.shape[1]} default_rate={df['target_default'].mean():.4f}")
    master = pd.concat(parts.values(), ignore_index=True, sort=False)
    master = master[META + sorted(c for c in master.columns if c not in META)]
    master.to_csv(os.path.join(OUT, "gallios_master_dataset.csv"), index=False)
    print(f"  wrote master rows={len(master):,} cols={master.shape[1]}")
    pd.DataFrame(summary, columns=["use_case", "rows", "columns", "default_rate"]).to_csv(
        os.path.join(OUT, "dataset_summary.csv"), index=False)
    dd = []
    for c in master.columns:
        prov = ""
        dom = c.split("__")[0] if "__" in c else "meta"
        if f"{dom}__provenance" in master.columns:
            prov = ";".join(sorted(master[f"{dom}__provenance"].dropna().unique()))
        dd.append({"column": c, "domain": dom, "dtype": str(master[c].dtype),
                   "non_null_share": round(master[c].notna().mean(), 4),
                   "use_cases": ";".join(uc for uc, df in parts.items() if c in df.columns),
                   "provenance": prov})
    pd.DataFrame(dd).to_csv(os.path.join(OUT, "data_dictionary.csv"), index=False)
    # small previews that open in any editor / Excel
    os.makedirs(os.path.join(OUT, "samples"), exist_ok=True)
    for uc, df in parts.items():
        df.sample(5000, random_state=0).to_csv(os.path.join(OUT, "samples", f"gallios_{uc}_sample.csv"), index=False)
    master.groupby("use_case", group_keys=False).sample(2000, random_state=0).to_csv(
        os.path.join(OUT, "samples", "gallios_master_sample.csv"), index=False)


if __name__ == "__main__":
    main()
