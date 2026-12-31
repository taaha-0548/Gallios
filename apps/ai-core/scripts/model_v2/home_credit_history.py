"""Aggregate the Home Credit relational tables (credit history BEFORE each application) to one row per applicant.

Usage (repository root):
    python -I apps/ai-core/scripts/model_v2/home_credit_history.py data/external/raw/home_credit data/model_ready/history/home_credit_history.csv

Tables (Home Credit Default Risk, Kaggle 2018; all records precede the application, DAYS_* are relative to it):
  bureau / bureau_balance      other lenders' credits reported to the credit bureau, and their monthly status
  previous_application         earlier applications at Home Credit (approved, refused, cancelled)
  installments_payments        repayment record of earlier Home Credit loans
  POS_CASH_balance             monthly status of earlier POS / cash loans
  credit_card_balance          monthly status of earlier Home Credit cards
Output columns are prefixed hcb_ (bureau), hcbb_ (bureau balance), hcp_ (previous), hci_ (instalments),
hcpos_ (POS/cash) and hcc_ (cards). Applicants with no records in a table get missing values (no history),
never zeros. Only a fixed, documented set of aggregates is computed (no automated feature search).
"""
from __future__ import annotations

import glob
import os
import sys

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

SRC, OUT = sys.argv[1:3]


def read(table, cols, dict_cols=()):
    files = sorted(glob.glob(os.path.join(SRC, table, "*.parquet")))
    parts = [pq.read_table(f, columns=cols, read_dictionary=list(dict_cols)).to_pandas() for f in files]
    df = pd.concat(parts, ignore_index=True)
    for c in df.columns:
        if df[c].dtype == np.float64:
            df[c] = df[c].astype(np.float32)
    print(f"{table}: {len(df):,} rows", flush=True)
    return df


def div(a, b):
    with np.errstate(divide="ignore", invalid="ignore"):
        r = a / b.where(b > 0)
    return r.replace([np.inf, -np.inf], np.nan)


def bureau():
    b = read("bureau", ["SK_ID_CURR", "SK_ID_BUREAU", "CREDIT_ACTIVE", "DAYS_CREDIT", "CREDIT_DAY_OVERDUE",
                        "DAYS_CREDIT_ENDDATE", "AMT_CREDIT_MAX_OVERDUE", "CNT_CREDIT_PROLONG", "AMT_CREDIT_SUM",
                        "AMT_CREDIT_SUM_DEBT", "AMT_CREDIT_SUM_OVERDUE", "CREDIT_TYPE"], ["CREDIT_ACTIVE", "CREDIT_TYPE"])
    act = b["CREDIT_ACTIVE"].astype(str)
    b["active"] = (act == "Active").astype(np.float32)
    b["bad"] = act.isin(["Bad debt", "Sold"]).astype(np.float32)
    b["overdue_now"] = ((b["CREDIT_DAY_OVERDUE"] > 0) | (b["AMT_CREDIT_SUM_OVERDUE"] > 0)).astype(np.float32)
    b["card_active"] = ((b["CREDIT_TYPE"].astype(str) == "Credit card") & (act == "Active")).astype(np.float32)
    b["debt_active"] = b["AMT_CREDIT_SUM_DEBT"].clip(lower=0).where(act == "Active")
    b["sum_active"] = b["AMT_CREDIT_SUM"].where(act == "Active")
    g = b.groupby("SK_ID_CURR")
    out = pd.DataFrame({
        "hcb_n_credits": g.size(),
        "hcb_n_active": g["active"].sum(),
        "hcb_n_bad_debt": g["bad"].sum(),
        "hcb_n_overdue_now": g["overdue_now"].sum(),
        "hcb_n_card_active": g["card_active"].sum(),
        "hcb_days_overdue_max": g["CREDIT_DAY_OVERDUE"].max(),
        "hcb_amt_max_overdue_max": g["AMT_CREDIT_MAX_OVERDUE"].max(),
        "hcb_overdue_sum": g["AMT_CREDIT_SUM_OVERDUE"].sum(),
        "hcb_prolong_sum": g["CNT_CREDIT_PROLONG"].sum(),
        "hcb_oldest_credit_years": -g["DAYS_CREDIT"].min() / 365.25,
        "hcb_newest_credit_years": -g["DAYS_CREDIT"].max() / 365.25,
        "hcb_n_credits_last_year": g["DAYS_CREDIT"].apply(lambda s: float((s >= -365).sum())),
        "hcb_debt_active_sum": g["debt_active"].sum(min_count=1),
        "hcb_credit_active_sum": g["sum_active"].sum(min_count=1),
        "hcb_remaining_term_mean_years": g["DAYS_CREDIT_ENDDATE"].apply(lambda s: s[s > 0].mean()) / 365.25,
    })
    out["hcb_active_utilization"] = div(out["hcb_debt_active_sum"], out["hcb_credit_active_sum"])
    out["hcb_active_share"] = div(out["hcb_n_active"], out["hcb_n_credits"])

    bb = read("bureau_balance", ["SK_ID_BUREAU", "MONTHS_BALANCE", "STATUS"], ["STATUS"])
    status = bb["STATUS"].astype(str)
    bucket = pd.to_numeric(status.where(status.isin(list("012345"))), errors="coerce")  # 1..5: 1-30 ... 120+ dpd
    bb = pd.DataFrame({"SK_ID_BUREAU": bb["SK_ID_BUREAU"], "bucket": bucket.astype(np.float32),
                       "late": (bucket >= 1).astype(np.float32), "recent": (bb["MONTHS_BALANCE"] >= -12)})
    bb["late_recent"] = bb["late"] * bb["recent"]
    gb = bb.groupby("SK_ID_BUREAU").agg(worst=("bucket", "max"), late=("late", "sum"), months=("late", "size"),
                                        late_recent=("late_recent", "sum"))
    del bb
    gb = gb.join(b.set_index("SK_ID_BUREAU")["SK_ID_CURR"], how="inner")
    gc = gb.groupby("SK_ID_CURR")
    out["hcbb_worst_status"] = gc["worst"].max()
    out["hcbb_late_months"] = gc["late"].sum()
    out["hcbb_months"] = gc["months"].sum()
    out["hcbb_late_share"] = div(out["hcbb_late_months"], out["hcbb_months"])
    out["hcbb_late_months_last_year"] = gc["late_recent"].sum()
    # days past due implied by the worst monthly status (bucket midpoints), used for the deployable max DPD
    out["hcbb_worst_dpd_days"] = out["hcbb_worst_status"].map({0: 0.0, 1: 15.0, 2: 45.0, 3: 75.0, 4: 105.0, 5: 135.0})
    return out


def previous():
    p = read("previous_application", ["SK_ID_CURR", "NAME_CONTRACT_STATUS", "AMT_APPLICATION", "AMT_CREDIT",
                                      "DAYS_DECISION", "CNT_PAYMENT", "RATE_DOWN_PAYMENT", "NAME_YIELD_GROUP",
                                      "NAME_CONTRACT_TYPE", "DAYS_LAST_DUE_1ST_VERSION"],
             ["NAME_CONTRACT_STATUS", "NAME_YIELD_GROUP", "NAME_CONTRACT_TYPE"])
    st = p["NAME_CONTRACT_STATUS"].astype(str)
    p["approved"] = (st == "Approved").astype(np.float32)
    p["refused"] = (st == "Refused").astype(np.float32)
    p["canceled"] = (st == "Canceled").astype(np.float32)
    p["high_yield"] = (p["NAME_YIELD_GROUP"].astype(str) == "high").astype(np.float32)
    p["app_to_credit"] = div(p["AMT_APPLICATION"], p["AMT_CREDIT"])
    p["recent_refused"] = p["refused"] * (p["DAYS_DECISION"] >= -365)
    p["still_running"] = (p["approved"] * (p["DAYS_LAST_DUE_1ST_VERSION"] > 0)).astype(np.float32)
    g = p.groupby("SK_ID_CURR")
    out = pd.DataFrame({
        "hcp_n_applications": g.size(),
        "hcp_n_approved": g["approved"].sum(),
        "hcp_n_refused": g["refused"].sum(),
        "hcp_n_canceled": g["canceled"].sum(),
        "hcp_n_refused_last_year": g["recent_refused"].sum(),
        "hcp_n_running": g["still_running"].sum(),
        "hcp_last_decision_years": -g["DAYS_DECISION"].max() / 365.25,
        "hcp_app_to_credit_mean": g["app_to_credit"].mean(),
        "hcp_term_mean": g["CNT_PAYMENT"].mean(),
        "hcp_down_payment_rate_mean": g["RATE_DOWN_PAYMENT"].mean(),
        "hcp_high_yield_share": g["high_yield"].mean(),
    })
    out["hcp_refused_share"] = div(out["hcp_n_refused"], out["hcp_n_applications"])
    return out


def instalments():
    i = read("installments_payments", ["SK_ID_CURR", "DAYS_INSTALMENT", "DAYS_ENTRY_PAYMENT", "AMT_INSTALMENT", "AMT_PAYMENT"])
    i["dpd"] = (i["DAYS_ENTRY_PAYMENT"] - i["DAYS_INSTALMENT"]).clip(lower=0)
    i["late"] = (i["dpd"] > 0).astype(np.float32)
    i["late30"] = (i["dpd"] > 30).astype(np.float32)
    i["underpaid"] = (i["AMT_PAYMENT"] < i["AMT_INSTALMENT"] - 1).astype(np.float32)
    i["pay_ratio"] = div(i["AMT_PAYMENT"], i["AMT_INSTALMENT"]).clip(upper=5)
    recent = i["DAYS_INSTALMENT"] >= -365
    i["dpd_recent"] = i["dpd"].where(recent)
    i["late_recent"] = i["late"].where(recent)
    g = i.groupby("SK_ID_CURR")
    return pd.DataFrame({
        "hci_n_instalments": g.size(),
        "hci_late_share": g["late"].mean(),
        "hci_late30_share": g["late30"].mean(),
        "hci_dpd_mean": g["dpd"].mean(),
        "hci_dpd_max": g["dpd"].max(),
        "hci_underpaid_share": g["underpaid"].mean(),
        "hci_pay_ratio_mean": g["pay_ratio"].mean(),
        "hci_dpd_mean_last_year": g["dpd_recent"].mean(),
        "hci_late_share_last_year": g["late_recent"].mean(),
    })


def pos():
    s = read("POS_CASH_balance", ["SK_ID_CURR", "MONTHS_BALANCE", "SK_DPD", "SK_DPD_DEF", "CNT_INSTALMENT_FUTURE"])
    s["dpd_any"] = (s["SK_DPD_DEF"] > 0).astype(np.float32)
    last = s.sort_values("MONTHS_BALANCE").groupby("SK_ID_CURR").tail(1).set_index("SK_ID_CURR")
    g = s.groupby("SK_ID_CURR")
    return pd.DataFrame({
        "hcpos_months": g.size(),
        "hcpos_dpd_max": g["SK_DPD_DEF"].max(),
        "hcpos_dpd_share": g["dpd_any"].mean(),
        "hcpos_future_instalments_last": last["CNT_INSTALMENT_FUTURE"],
    })


def cards():
    c = read("credit_card_balance", ["SK_ID_CURR", "MONTHS_BALANCE", "AMT_BALANCE", "AMT_CREDIT_LIMIT_ACTUAL",
                                     "AMT_DRAWINGS_CURRENT", "AMT_PAYMENT_TOTAL_CURRENT", "AMT_INST_MIN_REGULARITY", "SK_DPD_DEF"])
    c["util"] = div(c["AMT_BALANCE"].clip(lower=0), c["AMT_CREDIT_LIMIT_ACTUAL"]).clip(upper=3)
    c["below_min"] = (c["AMT_PAYMENT_TOTAL_CURRENT"] < c["AMT_INST_MIN_REGULARITY"]).astype(np.float32)
    c["dpd_any"] = (c["SK_DPD_DEF"] > 0).astype(np.float32)
    last = c.sort_values("MONTHS_BALANCE").groupby("SK_ID_CURR").tail(1).set_index("SK_ID_CURR")
    g = c.groupby("SK_ID_CURR")
    return pd.DataFrame({
        "hcc_months": g.size(),
        "hcc_util_mean": g["util"].mean(),
        "hcc_util_last": last["util"],
        "hcc_util_max": g["util"].max(),
        "hcc_below_min_share": g["below_min"].mean(),
        "hcc_dpd_share": g["dpd_any"].mean(),
        "hcc_drawings_mean": g["AMT_DRAWINGS_CURRENT"].mean(),
    })


def main():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    parts = []
    for fn in (bureau, previous, instalments, pos, cards):
        parts.append(fn())
    out = parts[0]
    for p in parts[1:]:
        out = out.join(p, how="outer")
    out.index.name = "SK_ID_CURR"
    out = out.astype(np.float32)
    out.to_csv(OUT)
    print(f"wrote {OUT}: {len(out):,} applicants, {out.shape[1]} features", flush=True)


if __name__ == "__main__":
    main()
