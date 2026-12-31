"""
Wide credit-history aggregates for Home Credit (BNPL research set, v4 experiment)
================================================================================
home_credit_history.py builds ~60 hand-picked history features. This script builds a much wider set from the same six
relational tables, the way strong public solutions on this data set do: per numeric column mean / max / min / sum
(and variance for payment behaviour), over all history and over the last 12 months, split by status (approved vs
refused applications, active vs closed bureau credits), plus derived payment features (days past due, days paid
early, paid share of each instalment).

Every table describes the client's history *before* the application (all DAYS_* / MONTHS_* are relative to the
application date and negative), so nothing here looks into the outcome. Tables are read one at a time, only the
needed columns, as float32, to stay within a small memory budget.

Usage:  python -I hc_wide.py <data/external/raw/home_credit> <out.csv>
"""
import gc
import glob
import os
import sys

import numpy as np
import pandas as pd
import pyarrow.parquet as pq

SRC = None


def read(table, cols):
    files = sorted(glob.glob(os.path.join(SRC, table, "*.parquet")))
    parts = [pq.read_table(f, columns=cols).to_pandas() for f in files]
    df = pd.concat(parts, ignore_index=True)
    for c in df.columns:
        if df[c].dtype == np.float64 or (df[c].dtype == np.int64 and not c.startswith("SK_ID")):
            df[c] = df[c].astype(np.float32)
    return df


def agg(df, key, cols, funcs, prefix):
    g = df.groupby(key)[cols].agg(funcs)
    g.columns = [f"{prefix}_{c}_{f}" for c, f in g.columns]
    return g.astype(np.float32)


def bureau():
    bb = read("bureau_balance", ["SK_ID_BUREAU", "MONTHS_BALANCE", "STATUS"])
    bb["late"] = bb["STATUS"].isin(["1", "2", "3", "4", "5"]).astype(np.float32)
    bb["late_bad"] = bb["STATUS"].isin(["3", "4", "5"]).astype(np.float32)
    bbg = bb.groupby("SK_ID_BUREAU").agg(bb_months=("MONTHS_BALANCE", "size"), bb_oldest=("MONTHS_BALANCE", "min"),
                                         bb_late_share=("late", "mean"), bb_late_bad=("late_bad", "max"))
    del bb; gc.collect()
    b = read("bureau", ["SK_ID_CURR", "SK_ID_BUREAU", "CREDIT_ACTIVE", "CREDIT_TYPE", "DAYS_CREDIT", "CREDIT_DAY_OVERDUE",
                        "DAYS_CREDIT_ENDDATE", "DAYS_ENDDATE_FACT", "AMT_CREDIT_MAX_OVERDUE", "CNT_CREDIT_PROLONG",
                        "AMT_CREDIT_SUM", "AMT_CREDIT_SUM_DEBT", "AMT_CREDIT_SUM_LIMIT", "AMT_CREDIT_SUM_OVERDUE",
                        "DAYS_CREDIT_UPDATE", "AMT_ANNUITY"])
    b = b.join(bbg.astype(np.float32), on="SK_ID_BUREAU")
    b["debt_ratio"] = (b["AMT_CREDIT_SUM_DEBT"] / b["AMT_CREDIT_SUM"].replace(0, np.nan)).astype(np.float32)
    b["overdue_ratio"] = (b["AMT_CREDIT_SUM_OVERDUE"] / b["AMT_CREDIT_SUM_DEBT"].replace(0, np.nan)).astype(np.float32)
    num = [c for c in b.columns if c not in ("SK_ID_CURR", "SK_ID_BUREAU", "CREDIT_ACTIVE", "CREDIT_TYPE")]
    out = [agg(b, "SK_ID_CURR", num, ["mean", "max", "min", "sum"], "bur")]
    for status in ("Active", "Closed"):
        s = b[b["CREDIT_ACTIVE"] == status]
        out.append(agg(s, "SK_ID_CURR", ["DAYS_CREDIT", "AMT_CREDIT_SUM", "AMT_CREDIT_SUM_DEBT", "debt_ratio",
                                         "AMT_CREDIT_MAX_OVERDUE", "bb_late_share", "DAYS_CREDIT_ENDDATE"],
                       ["mean", "max", "sum"], f"bur_{status.lower()}"))
    recent = b[b["DAYS_CREDIT"] > -365]
    out.append(agg(recent, "SK_ID_CURR", ["AMT_CREDIT_SUM", "debt_ratio"], ["count", "sum", "mean"], "bur_1y"))
    types = pd.crosstab(b["SK_ID_CURR"], b["CREDIT_TYPE"])
    keep = [t for t in ("Consumer credit", "Credit card", "Car loan", "Mortgage", "Microloan", "Loan for business development") if t in types]
    types = types[keep].astype(np.float32)
    types.columns = ["bur_type_" + t.lower().replace(" ", "_") for t in keep]
    out.append(types)
    del b; gc.collect()
    return pd.concat(out, axis=1)


def previous():
    p = read("previous_application", ["SK_ID_CURR", "NAME_CONTRACT_STATUS", "NAME_CONTRACT_TYPE", "NAME_YIELD_GROUP",
                                      "AMT_ANNUITY", "AMT_APPLICATION", "AMT_CREDIT", "AMT_DOWN_PAYMENT", "AMT_GOODS_PRICE",
                                      "HOUR_APPR_PROCESS_START", "RATE_DOWN_PAYMENT", "DAYS_DECISION", "CNT_PAYMENT",
                                      "DAYS_FIRST_DUE", "DAYS_LAST_DUE_1ST_VERSION", "DAYS_LAST_DUE", "DAYS_TERMINATION",
                                      "NFLAG_INSURED_ON_APPROVAL"])
    for c in ("DAYS_FIRST_DUE", "DAYS_LAST_DUE_1ST_VERSION", "DAYS_LAST_DUE", "DAYS_TERMINATION"):
        p.loc[p[c] == 365243, c] = np.nan                                   # the data set's "not applicable" code
    p["app_credit_ratio"] = (p["AMT_APPLICATION"] / p["AMT_CREDIT"].replace(0, np.nan)).astype(np.float32)
    p["credit_goods_ratio"] = (p["AMT_CREDIT"] / p["AMT_GOODS_PRICE"].replace(0, np.nan)).astype(np.float32)
    p["annuity_credit_ratio"] = (p["AMT_ANNUITY"] / p["AMT_CREDIT"].replace(0, np.nan)).astype(np.float32)
    p["planned_vs_actual_end"] = (p["DAYS_LAST_DUE_1ST_VERSION"] - p["DAYS_LAST_DUE"]).astype(np.float32)
    num = [c for c in p.columns if c not in ("SK_ID_CURR", "NAME_CONTRACT_STATUS", "NAME_CONTRACT_TYPE", "NAME_YIELD_GROUP")]
    out = [agg(p, "SK_ID_CURR", num, ["mean", "max", "min"], "prev")]
    for status in ("Approved", "Refused"):
        s = p[p["NAME_CONTRACT_STATUS"] == status]
        out.append(agg(s, "SK_ID_CURR", ["AMT_CREDIT", "AMT_ANNUITY", "app_credit_ratio", "DAYS_DECISION", "CNT_PAYMENT"],
                       ["count", "mean", "max"], f"prev_{status.lower()}"))
    recent = p[p["DAYS_DECISION"] > -365]
    out.append(agg(recent, "SK_ID_CURR", ["AMT_CREDIT", "app_credit_ratio"], ["count", "mean"], "prev_1y"))
    for col, vals in (("NAME_CONTRACT_STATUS", ("Approved", "Refused", "Canceled")), ("NAME_YIELD_GROUP", ("high", "low_normal", "middle")),
                      ("NAME_CONTRACT_TYPE", ("Cash loans", "Consumer loans", "Revolving loans"))):
        share = pd.crosstab(p["SK_ID_CURR"], p[col], normalize="index")
        share = share[[v for v in vals if v in share]].astype(np.float32)
        share.columns = [f"prev_share_{col.lower()}_{v.lower().replace(' ', '_')}" for v in share.columns]
        out.append(share)
    last = p.sort_values("DAYS_DECISION").groupby("SK_ID_CURR").tail(1).set_index("SK_ID_CURR")
    last = last[["AMT_CREDIT", "app_credit_ratio", "CNT_PAYMENT", "DAYS_DECISION"]].add_prefix("prev_last_")
    last["prev_last_refused"] = (p.sort_values("DAYS_DECISION").groupby("SK_ID_CURR")["NAME_CONTRACT_STATUS"].last() == "Refused").astype(np.float32)
    out.append(last.astype(np.float32))
    del p; gc.collect()
    return pd.concat(out, axis=1)


def instalments():
    ins = read("installments_payments", ["SK_ID_CURR", "NUM_INSTALMENT_VERSION", "DAYS_INSTALMENT", "DAYS_ENTRY_PAYMENT",
                                         "AMT_INSTALMENT", "AMT_PAYMENT"])
    ins["paid_share"] = (ins["AMT_PAYMENT"] / ins["AMT_INSTALMENT"].replace(0, np.nan)).astype(np.float32)
    ins["unpaid"] = (ins["AMT_INSTALMENT"] - ins["AMT_PAYMENT"]).astype(np.float32)
    late = (ins["DAYS_ENTRY_PAYMENT"] - ins["DAYS_INSTALMENT"]).astype(np.float32)
    ins["dpd"] = late.clip(lower=0)
    ins["days_early"] = (-late).clip(lower=0)
    ins["late"] = (late > 0).astype(np.float32)
    ins["late30"] = (late > 30).astype(np.float32)
    cols = ["NUM_INSTALMENT_VERSION", "AMT_INSTALMENT", "AMT_PAYMENT", "paid_share", "unpaid", "dpd", "days_early", "late", "late30"]
    out = [agg(ins, "SK_ID_CURR", cols, ["mean", "max", "sum", "var"], "ins")]
    for days, tag in ((-365, "1y"), (-180, "6m")):
        r = ins[ins["DAYS_INSTALMENT"] > days]
        out.append(agg(r, "SK_ID_CURR", ["paid_share", "unpaid", "dpd", "days_early", "late"], ["mean", "max", "sum"], f"ins_{tag}"))
    del ins; gc.collect()
    return pd.concat(out, axis=1)


def pos():
    ps = read("POS_CASH_balance", ["SK_ID_CURR", "MONTHS_BALANCE", "CNT_INSTALMENT", "CNT_INSTALMENT_FUTURE",
                                   "NAME_CONTRACT_STATUS", "SK_DPD", "SK_DPD_DEF"])
    ps["completed"] = (ps["NAME_CONTRACT_STATUS"] == "Completed").astype(np.float32)
    ps["dpd_pos"] = (ps["SK_DPD"] > 0).astype(np.float32)
    cols = ["MONTHS_BALANCE", "CNT_INSTALMENT", "CNT_INSTALMENT_FUTURE", "SK_DPD", "SK_DPD_DEF", "completed", "dpd_pos"]
    out = [agg(ps, "SK_ID_CURR", cols, ["mean", "max", "min"], "pos"),
           agg(ps[ps["MONTHS_BALANCE"] > -12], "SK_ID_CURR", ["SK_DPD", "dpd_pos", "CNT_INSTALMENT_FUTURE"], ["mean", "max"], "pos_1y")]
    del ps; gc.collect()
    return pd.concat(out, axis=1)


def cards():
    cc = read("credit_card_balance", ["SK_ID_CURR", "MONTHS_BALANCE", "AMT_BALANCE", "AMT_CREDIT_LIMIT_ACTUAL",
                                      "AMT_DRAWINGS_ATM_CURRENT", "AMT_DRAWINGS_CURRENT", "AMT_INST_MIN_REGULARITY",
                                      "AMT_PAYMENT_CURRENT", "AMT_PAYMENT_TOTAL_CURRENT", "AMT_RECEIVABLE_PRINCIPAL",
                                      "AMT_TOTAL_RECEIVABLE", "CNT_DRAWINGS_ATM_CURRENT", "CNT_DRAWINGS_CURRENT",
                                      "CNT_INSTALMENT_MATURE_CUM", "SK_DPD", "SK_DPD_DEF"])
    cc["util"] = (cc["AMT_BALANCE"] / cc["AMT_CREDIT_LIMIT_ACTUAL"].replace(0, np.nan)).astype(np.float32)
    cc["pay_to_min"] = (cc["AMT_PAYMENT_CURRENT"] / cc["AMT_INST_MIN_REGULARITY"].replace(0, np.nan)).astype(np.float32)
    cols = [c for c in cc.columns if c != "SK_ID_CURR"]
    out = [agg(cc, "SK_ID_CURR", cols, ["mean", "max", "min", "var"], "cc"),
           agg(cc[cc["MONTHS_BALANCE"] > -12], "SK_ID_CURR", ["util", "pay_to_min", "SK_DPD", "AMT_DRAWINGS_CURRENT"], ["mean", "max"], "cc_1y")]
    del cc; gc.collect()
    return pd.concat(out, axis=1)


def main():
    global SRC
    SRC, out = sys.argv[1:3]
    parts = []
    for name, fn in (("bureau", bureau), ("previous", previous), ("instalments", instalments), ("pos", pos), ("cards", cards)):
        f = fn()
        print(f"{name}: {f.shape[1]} features for {f.shape[0]} clients", flush=True)
        parts.append(f)
        gc.collect()
    wide = pd.concat(parts, axis=1)
    wide.index.name = "SK_ID_CURR"
    wide = wide.replace([np.inf, -np.inf], np.nan)
    keep = wide.columns[wide.notna().mean() > 0.01]            # drop columns that are almost always empty
    wide[keep].to_csv(out, float_format="%.6g")
    print(f"wrote {out}: {len(keep)} features, {len(wide)} clients")


if __name__ == "__main__":
    main()
