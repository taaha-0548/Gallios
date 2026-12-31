"""Model-ready datasets built ONLY from the Pakistani dataset (data/pakistan), with real Pakistani outcomes.

Usage (repository root):
    python -I apps/ai-core/scripts/model_pk/build_pk_model_data.py data/pakistan data/model_ready_pk

No Pakistani public source records loan repayment, so these tasks use real Pakistani outcomes that are related to,
but are NOT, credit default (stated in every output):

  pk_cod_nonpayment   Cash-on-delivery orders of a Pakistani e-commerce platform (2016-07 to 2018-08). Goods are
                      dispatched before payment, as in BNPL; target = 1 if the order was cancelled or refunded
                      (not paid / returned), 0 if completed. The closest Pakistani analogue of BNPL non-payment.
  pk_order_failure    All orders of the same platform (any payment method); target = 1 if cancelled or refunded.
  pk_credit_access    PBS HIES 2024-25 households; target = 1 if the household currently owes a loan
                      (credit participation / borrowing need, NOT default). Survey weights are kept for evaluation.

Feature sets per task:
  research   order (or household) attributes known at order (or interview) time, plus the customer's history from
             strictly EARLIER dates only (no information from the order itself or later orders)
  pca        the categorical features plus principal components of the standardised numeric features
             (PCA fitted on the training split only, components explaining 95% of the variance)
Splits: e-commerce = out-of-time (the latest 20% of orders by date form the test split); HIES = stratified 80/20.
Excluded: identifiers, protected attributes (sex of household head), every loan field of HIES (they define the target).
"""
from __future__ import annotations

import hashlib
import json
import os
import sys

import numpy as np
import pandas as pd
from sklearn.decomposition import PCA
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

SRC, OUT = sys.argv[1:3]
os.makedirs(OUT, exist_ok=True)
SEED = 42


def slog(x):
    x = pd.to_numeric(x, errors="coerce")
    return np.sign(x) * np.log1p(np.abs(x))


def div(a, b):
    with np.errstate(divide="ignore", invalid="ignore"):
        r = a / b.where(b > 0)
    return r.replace([np.inf, -np.inf], np.nan)


# ------------------------------------------------------------------------------------------ e-commerce
def ecommerce_orders():
    o = pd.read_csv(os.path.join(SRC, "pk_ecommerce_orders_clean.csv"), low_memory=False)
    o = o[o["status_group"].isin(["completed", "cancelled", "refunded"])].copy()
    o["order_date"] = pd.to_datetime(o["order_date"])
    o["line_value"] = pd.to_numeric(o["grand_total_pkr"], errors="coerce")
    o["disc"] = pd.to_numeric(o["discount_amount_pkr"], errors="coerce").abs()
    o["price"] = pd.to_numeric(o["price_pkr"], errors="coerce")
    o["qty"] = pd.to_numeric(o["qty_ordered"], errors="coerce")
    main_cat = (o.sort_values("line_value", ascending=False).drop_duplicates("order_id").set_index("order_id")["category"])
    g = o.groupby("order_id")
    d = pd.DataFrame({
        "customer_id": g["customer_id"].first(),
        "order_date": g["order_date"].first(),
        "status": g["status_group"].first(),  # every order has one status (checked: no mixed orders)
        "payment_group": g["payment_group"].first(),
        "payment_method": g["payment_method"].first(),
        "customer_since": g["customer_since"].first(),
        "n_lines": g.size().astype(float),
        "n_items": g["qty"].sum(),
        "n_categories": g["category"].nunique().astype(float),
        "order_value": g["line_value"].sum(),
        "discount": g["disc"].sum(),
        "max_unit_price": g["price"].max(),
    })
    d["main_category"] = main_cat.reindex(d.index)
    d["target_default"] = d["status"].isin(["cancelled", "refunded"]).astype(int)
    d = d.reset_index().sort_values(["order_date", "order_id"]).reset_index(drop=True)
    return d


def add_history(d):
    """Customer history from strictly earlier dates (orders placed the same day are not visible to each other)."""
    d["is_cod"] = (d["payment_group"] == "cash_on_delivery").astype(float)
    d["is_refund"] = (d["status"] == "refunded").astype(float)
    day = d.groupby(["customer_id", "order_date"]).agg(n=("order_id", "size"), fail=("target_default", "sum"),
                                                       cod=("is_cod", "sum"), refund=("is_refund", "sum"),
                                                       value=("order_value", "sum")).reset_index()
    day = day.sort_values(["customer_id", "order_date"])
    gc = day.groupby("customer_id")
    for c in ("n", "fail", "cod", "refund", "value"):
        day[f"prior_{c}"] = gc[c].cumsum() - day[c]
    day["prev_date"] = gc["order_date"].shift(1)
    d = d.merge(day[["customer_id", "order_date", "prior_n", "prior_fail", "prior_cod", "prior_refund", "prior_value", "prev_date"]],
                on=["customer_id", "order_date"], how="left")
    d["prior_orders"] = d["prior_n"]
    d["is_first_order"] = (d["prior_n"] == 0).astype(float)
    d["prior_failure_share"] = div(d["prior_fail"], d["prior_n"])
    d["prior_refund_share"] = div(d["prior_refund"], d["prior_n"])
    d["prior_cod_share"] = div(d["prior_cod"], d["prior_n"])
    d["prior_value_mean_log"] = slog(div(d["prior_value"], d["prior_n"]))
    d["days_since_prev_order"] = (d["order_date"] - d["prev_date"]).dt.days.astype(float)
    since = pd.to_datetime(d["customer_since"].astype(str) + "-1", format="%Y-%m-%d", errors="coerce")
    d["customer_tenure_months"] = ((d["order_date"] - since).dt.days / 30.44).clip(lower=0)
    return d


def order_features(d):
    X = pd.DataFrame(index=d.index)
    X["payment_group"] = d["payment_group"]
    X["payment_method"] = d["payment_method"]
    X["main_category"] = d["main_category"]
    X["order_value_log"] = slog(d["order_value"])
    X["max_unit_price_log"] = slog(d["max_unit_price"])
    X["discount_share"] = div(d["discount"], d["order_value"] + d["discount"])
    X["n_lines"] = d["n_lines"]
    X["n_items"] = d["n_items"]
    X["n_categories"] = d["n_categories"]
    X["order_month"] = d["order_date"].dt.month.astype(float)
    X["order_weekday"] = d["order_date"].dt.weekday.astype(float)
    X["order_day_of_month"] = d["order_date"].dt.day.astype(float)
    for c in ("prior_orders", "is_first_order", "prior_failure_share", "prior_refund_share", "prior_cod_share",
              "prior_value_mean_log", "days_since_prev_order", "customer_tenure_months"):
        X[c] = d[c]
    return X


def time_split(dates):
    cut = dates.quantile(0.8)
    return np.where(dates >= cut, "test", "train"), str(pd.Timestamp(cut).date())


# ------------------------------------------------------------------------------------------ HIES
def hies():
    h = pd.read_csv(os.path.join(SRC, "pk_hies_household_finance.csv"), low_memory=False)
    h = h[h["section_9b_reported"] == True].reset_index(drop=True)  # noqa: E712  (blank section = unknown, dropped)
    y = h["has_outstanding_loan"].astype(bool).astype(int)
    X = pd.DataFrame(index=h.index)
    X["province"] = h["province"]
    X["region"] = h["region"]
    X["survey_quarter"] = h["survey_quarter"].astype(float)
    X["household_size"] = h["household_size"]
    X["head_age"] = h["head_age"]
    earn = h["cash_earnings_annual_pkr"]
    X["earnings_log"] = slog(earn)
    X["earnings_per_member_log"] = slog(div(earn, h["household_size"]))
    X["main_job_share"] = div(h["earnings_main_job_annual_pkr"], earn)
    X["other_work_share"] = div(h["earnings_other_work_annual_pkr"], earn)
    X["pension_share"] = div(h["pension_benefits_annual_pkr"], earn)
    assets = ["savings_net_present_pkr", "savings_net_last_year_pkr", "profit_on_savings_last_year_pkr",
              "savings_withdrawn_for_consumption_pkr", "gold_jewellery_value_pkr", "gold_jewellery_sold_pkr",
              "gold_jewellery_purchased_pkr", "securities_value_pkr", "securities_sold_pkr", "securities_dividends_pkr",
              "securities_purchased_pkr", "provident_fund_received_pkr", "money_lent_last_year_pkr",
              "lending_received_back_pkr", "profit_received_on_lending_pkr", "group_insurance_received_pkr"]
    for c in assets:
        X[c.replace("_pkr", "_log")] = slog(h[c])
    X["savings_to_earnings"] = div(h["savings_net_present_pkr"], earn).clip(-20, 20)
    X["gold_to_earnings"] = div(h["gold_jewellery_value_pkr"], earn).clip(upper=50)
    return h, X, y


# ------------------------------------------------------------------------------------------ write
def add_pca(X, split):
    num = [c for c in X.columns if pd.api.types.is_numeric_dtype(X[c])]
    tr = split == "train"
    pipe = make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True), StandardScaler(),
                         PCA(n_components=0.95, svd_solver="full", random_state=SEED))
    pipe.fit(X.loc[tr, num])
    Z = pipe.transform(X[num])
    cols = [f"pca_{i + 1}" for i in range(Z.shape[1])]
    pca = pipe[-1]
    info = {"n_numeric_inputs": len(num), "n_components": len(cols),
            "explained_variance_ratio": [round(float(v), 4) for v in pca.explained_variance_ratio_],
            "loadings_top": {cols[i]: dict(sorted(zip(num, map(float, pca.components_[i])), key=lambda kv: -abs(kv[1]))[:5])
                             for i in range(min(5, len(cols)))}}
    return pd.DataFrame(Z, columns=cols, index=X.index), info


def write(name, ids, X, y, split, target_def, extra_cols=None, notes=""):
    P, pinfo = add_pca(X, split)
    cats = [c for c in X.columns if not pd.api.types.is_numeric_dtype(X[c])]
    out = pd.concat([ids.reset_index(drop=True), pd.Series(y, name="target_default").reset_index(drop=True),
                     X.reset_index(drop=True), P.reset_index(drop=True)], axis=1)
    if extra_cols is not None:
        out = pd.concat([out, extra_cols.reset_index(drop=True)], axis=1)
    out["split"] = split
    out["target_definition"] = target_def
    path = os.path.join(OUT, f"{name}.csv")
    out.to_csv(path, index=False)
    sha = hashlib.sha256(open(path, "rb").read()).hexdigest()
    yy = np.asarray(y)
    print(f"{name}: {len(out):,} rows, positive rate {yy.mean():.4f}, train {np.sum(split == 'train'):,} / test {np.sum(split == 'test'):,}, "
          f"{len(X.columns)} features, PCA {pinfo['n_components']} components", flush=True)
    return {"file": f"{name}.csv", "sha256": sha, "rows": int(len(out)), "rows_train": int(np.sum(split == "train")),
            "rows_test": int(np.sum(split == "test")), "default_rate": round(float(yy.mean()), 5),
            "positive_rate_train": round(float(yy[split == "train"].mean()), 5),
            "positive_rate_test": round(float(yy[split == "test"].mean()), 5),
            "target_definition": target_def, "currency": "PKR", "notes": notes,
            "research_features": list(X.columns), "research_categorical": cats,
            "pca_features": cats + list(P.columns), "pca_categorical": cats, "pca": pinfo,
            "fill_rate": {c: round(float(X[c].notna().mean()), 4) for c in X.columns}}


def main():
    meta = {}
    d = add_history(ecommerce_orders())
    X = order_features(d)
    split, cut = time_split(d["order_date"])
    ids = d[["order_id", "customer_id"]].astype(str).assign(order_date=d["order_date"].dt.date.astype(str))
    meta["pk_order_failure"] = write(
        "pk_order_failure", ids, X, d["target_default"].to_numpy(), split,
        "Order cancelled or refunded = 1, completed = 0 (any payment method). NOT a credit default.",
        notes=f"Out-of-time split: test = orders on or after {cut}.")
    cod = (d["payment_group"] == "cash_on_delivery").to_numpy()
    Xc = X[cod].drop(columns=["payment_group", "payment_method"]).reset_index(drop=True)
    dc = d[cod].reset_index(drop=True)
    split_c, cut_c = time_split(dc["order_date"])
    meta["pk_cod_nonpayment"] = write(
        "pk_cod_nonpayment", ids[cod].reset_index(drop=True), Xc, dc["target_default"].to_numpy(), split_c,
        "Cash-on-delivery order cancelled or refunded (goods not paid for / returned) = 1, completed = 0. "
        "BNPL analogue (goods before payment); NOT a credit default.",
        notes=f"Out-of-time split: test = orders on or after {cut_c}.")
    h, Xh, yh = hies()
    split_h = np.full(len(h), "train", dtype=object)
    _, te = train_test_split(np.arange(len(h)), test_size=0.2, stratify=yh, random_state=SEED)
    split_h[te] = "test"
    meta["pk_credit_access"] = write(
        "pk_credit_access", h[["hhcode"]].astype(str), Xh, yh.to_numpy(), split_h.astype(str),
        "Household currently owes a loan (HIES 2024-25, Section 9-M code 963 > 0) = 1. Credit participation, NOT default.",
        extra_cols=h[["weight"]].rename(columns={"weight": "survey_weight"}),
        notes="Stratified 80/20 split; survey_weight for population-weighted evaluation; head_sex excluded (protected).")
    json.dump(meta, open(os.path.join(OUT, "feature_sets.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
