"""Map a runtime ``aggregatedData`` payload onto the Gallios training-dataset columns.

The use-case models are trained on ``data/final/gallios_<use_case>_dataset.csv``. A connector payload
does not carry every dataset column, so each live model is trained ONLY on the columns listed in
``SERVING_FEATURES``. Each of them has a counterpart in the payload, defined here. Training
(scripts/train_real) imports this list, so training and serving cannot drift apart.

Unit harmonisation rules:
* All money is PKR. Absolute loan amounts are NOT used for car and home loans: the anchor books
  are two-wheeler (L&T) and unsecured personal (Lending Club) loans, so a Pakistani car or mortgage
  amount would be out of range. Dimensionless ratios (LTV, payment-to-income, DTI) are used instead.
* Bureau score (300-900 scale) -> Home Credit external score (0-1): (score - 300) / 600.
* Matched columns (provenance P/F in the dataset report) are excluded. They carry no
  same-borrower default signal.
* Fields that are absent or not consented become NaN. The tree models were trained with missing values.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd

NAN = float("nan")

SERVING_FEATURES: dict[str, list[str]] = {
    "bnpl": [
        "banking__monthly_income", "banking__employment_years",
        "banking__card_credit_limit", "banking__card_avg_balance_12m", "banking__card_avg_utilization_12m",
        "banking__card_min_due_avg",
        "bureau__tradelines_active", "bureau__max_days_overdue", "bureau__late_months_24m",
        "bureau__bad_debt_accounts", "bureau__active_utilization", "bureau__active_outstanding",
        "bureau__inquiries_3m",
        "wallet__has_mobile_money_account", "wallet__has_bank_account",
        "fe__ext_score_mean", "fe__credit_term", "fe__payment_to_income",
        "fe__card_balance_to_income", "fe__bureau_outstanding_to_income",
    ],
    "car_loan": [
        "banking__employment_type", "banking__loan_to_value",
        "bureau__bureau_score", "bureau__tradelines_active", "bureau__tradelines_overdue",
        "bureau__secured_tradelines_total", "bureau__outstanding_balance", "bureau__monthly_instalments",
        "bureau__delinquent_accounts_6m", "bureau__inquiries_total", "bureau__utilization",
        "fbr__ntn_registered",
    ],
    "home_loan": [
        "banking__monthly_income", "banking__employment_years", "banking__instalment_to_income",
        "bureau__revolving_utilization", "bureau__open_credit_accounts", "bureau__total_outstanding_balance",
        "bureau__delinquencies_2y", "bureau__accounts_now_delinquent", "bureau__inquiries_6m",
        "bureau__debt_to_income_ratio", "fbr__income_verified", "derived__dbr",
        "fe__outstanding_to_income",
    ],
    "sme_lending": [
        "banking__loan_amount_approved", "fbr__industry_sector_naics2", "fbr__sector_group",
        "fbr__business_status", "fbr__business_age_over_2y",
    ],
}

# Monotone constraints for the live models (+1: risk can only rise with the feature, -1: only fall).
# Credit policy and explainability require that, e.g., a higher LTV never lowers the PD; without them the
# trees can learn noise in sparse tails (L&T loans above 0.90 LTV: 883 rows).
SERVING_MONOTONE: dict[str, dict[str, int]] = {
    "bnpl": {"fe__ext_score_mean": -1, "bureau__max_days_overdue": 1, "bureau__late_months_24m": 1,
             "bureau__bad_debt_accounts": 1, "bureau__active_utilization": 1,
             "banking__card_avg_utilization_12m": 1, "fe__payment_to_income": 1, "bureau__inquiries_3m": 1},
    "car_loan": {"banking__loan_to_value": 1, "bureau__tradelines_overdue": 1,
                 "bureau__delinquent_accounts_6m": 1, "bureau__inquiries_total": 1},
    "home_loan": {"derived__dbr": 1, "banking__instalment_to_income": 1, "bureau__debt_to_income_ratio": 1,
                  "bureau__revolving_utilization": 1, "bureau__delinquencies_2y": 1,
                  "bureau__accounts_now_delinquent": 1, "bureau__inquiries_6m": 1},
    "sme_lending": {},
}

FEATURE_LABELS: dict[str, str] = {
    "banking__monthly_income": "Monthly income",
    "banking__employment_years": "Employment length",
    "banking__employment_type": "Employment type",
    "banking__card_credit_limit": "Credit card limit",
    "banking__card_avg_balance_12m": "Credit card balance",
    "banking__card_avg_utilization_12m": "Credit card utilisation",
    "banking__card_min_due_avg": "Credit card minimum due",
    "banking__loan_to_value": "Vehicle loan-to-value (LTV)",
    "banking__instalment_to_income": "Instalment-to-income ratio",
    "banking__loan_amount_approved": "Requested loan amount",
    "bureau__tradelines_active": "Active credit lines",
    "bureau__max_days_overdue": "Maximum days past due",
    "bureau__late_months_24m": "Recent 30-day delinquencies",
    "bureau__bad_debt_accounts": "Accounts in default",
    "bureau__active_utilization": "Bureau credit utilisation",
    "bureau__active_outstanding": "Bureau outstanding balance",
    "bureau__inquiries_3m": "Credit inquiries (90 days)",
    "bureau__bureau_score": "Bureau score",
    "bureau__tradelines_overdue": "Overdue credit lines",
    "bureau__secured_tradelines_total": "Secured auto-loan history",
    "bureau__outstanding_balance": "Bureau outstanding balance",
    "bureau__monthly_instalments": "Existing monthly instalments",
    "bureau__delinquent_accounts_6m": "Recent delinquent accounts",
    "bureau__inquiries_total": "Credit inquiries",
    "bureau__utilization": "Bureau credit utilisation",
    "bureau__revolving_utilization": "Revolving credit utilisation",
    "bureau__open_credit_accounts": "Open credit accounts",
    "bureau__total_outstanding_balance": "Bureau outstanding balance",
    "bureau__delinquencies_2y": "Delinquencies",
    "bureau__accounts_now_delinquent": "Accounts currently delinquent",
    "bureau__inquiries_6m": "Credit inquiries",
    "bureau__debt_to_income_ratio": "Debt-to-income ratio (DTI)",
    "fbr__income_verified": "Income verified by FBR",
    "fbr__ntn_registered": "FBR tax registration",
    "fbr__industry_sector_naics2": "Industry sector",
    "fbr__sector_group": "Sector group",
    "fbr__business_status": "Business status (new / existing)",
    "fbr__business_age_over_2y": "Business older than 2 years",
    "wallet__has_mobile_money_account": "Mobile wallet account",
    "wallet__has_bank_account": "Bank account",
    "derived__dbr": "Debt burden ratio (DBR)",
    "fe__ext_score_mean": "Bureau score",
    "fe__credit_term": "Requested tenure",
    "fe__payment_to_income": "Instalment-to-income ratio",
    "fe__card_balance_to_income": "Card balance relative to income",
    "fe__bureau_outstanding_to_income": "Outstanding debt relative to income",
    "fe__outstanding_to_income": "Outstanding debt relative to income",
}

# payload sector text -> (NAICS 2-digit, dataset sector group)
SECTOR_MAP: dict[str, tuple[int, str]] = {
    "retail": (44, "trade"), "wholesale": (42, "trade"), "trade": (44, "trade"), "trading": (44, "trade"),
    "ecommerce": (45, "trade"), "e-commerce": (45, "trade"),
    "manufacturing": (33, "manufacturing"), "textile": (31, "manufacturing"), "textiles": (31, "manufacturing"),
    "construction": (23, "construction"), "real_estate": (53, "services"),
    "transport": (48, "transport"), "logistics": (48, "transport"),
    "food": (72, "food"), "restaurant": (72, "food"), "hospitality": (72, "food"),
    "agriculture": (11, "agri"), "agri": (11, "agri"), "livestock": (11, "agri"),
    "it": (54, "services"), "technology": (51, "services"), "software": (51, "services"),
    "professional_services": (54, "services"), "services": (81, "services"),
    "healthcare": (62, "services"), "education": (61, "services"), "finance": (52, "services"),
}


# --------------------------------------------------------------------------------------------
def _num(v: Any) -> float:
    try:
        f = float(v)
        return f if np.isfinite(f) else NAN
    except (TypeError, ValueError):
        return NAN


def _div(a: float, b: float) -> float:
    return a / b if np.isfinite(a) and np.isfinite(b) and b > 0 else NAN


def _consented(agg: dict, domain: str) -> list[dict]:
    return [i.get("features") or {} for i in (agg.get(domain) or {}).get("institutions", [])
            if (i.get("holderStatus") or {}).get("sharingAllowed") is True]


def _first(agg: dict, domain: str) -> dict:
    feats = _consented(agg, domain)
    return feats[0] if feats else {}


def _years_since(value: Any, today: date | None = None) -> float:
    if not value:
        return NAN
    try:
        d = datetime.fromisoformat(str(value)[:10]).date()
    except ValueError:
        return NAN
    return max(0.0, ((today or date.today()) - d).days / 365.25)


def _income(agg: dict) -> float:
    loan = agg.get("loanContext") or {}
    declared = _num(loan.get("declaredMonthlyIncomePKR"))
    bank = _first(agg, "banking")
    roll = (agg.get("banking") or {}).get("rollup") or {}
    estimate = _num(bank.get("monthlyIncomeEstimate"))
    if not np.isfinite(estimate):
        estimate = _num(roll.get("monthlyIncomeEstimate"))
    if not np.isfinite(estimate):
        accts = bank.get("accounts") or []
        estimate = _num(accts[0].get("avgMonthlyInflow")) if accts else NAN
    if np.isfinite(declared) and declared > 0 and np.isfinite(estimate) and estimate > 0:
        return 0.5 * declared + 0.5 * estimate  # same blend as the rule layer
    for v in (declared, estimate):
        if np.isfinite(v) and v > 0:
            return v
    return NAN


def _debt_service(agg: dict) -> float:
    bank = _first(agg, "banking")
    roll = (agg.get("banking") or {}).get("rollup") or {}
    v = _num(bank.get("monthlyDebtService"))
    return v if np.isfinite(v) else _num(roll.get("monthlyDebtService"))


def _emi(agg: dict) -> tuple[float, float]:
    loan = agg.get("loanContext") or {}
    amount, tenure = _num(loan.get("requestedAmountPKR")), _num(loan.get("requestedTenureMonths"))
    if not np.isfinite(tenure) or tenure <= 0:
        tenure = 12.0
    return _div(amount, tenure), tenure


def _employment_years(agg: dict, cap: float | None = None) -> float:
    profile = _first(agg, "banking").get("customerProfile") or {}
    y = _years_since(profile.get("employmentStartDate"))
    return min(y, cap) if cap is not None and np.isfinite(y) else y


def _bureau(agg: dict) -> dict:
    b = _first(agg, "bureau")
    return {
        "score": _num(b.get("score") if b.get("score") is not None else b.get("bureauScore")),
        "util": _num(b.get("utilizationRatio")),
        "d30": _num(b.get("delinquencies30d")),
        "d90": _num(b.get("delinquencies90d")),
        "maxdpd": _num(b.get("maxDaysPastDue")),
        "open": _num(b.get("openTradelines")),
        "inq": _num(b.get("inquiriesLast90d")),
        "defaults": _num(b.get("activeDefaults")),
        "outstanding": _num(b.get("totalOutstanding")),
        "auto": b.get("securedAutoLoanPresent"),
        "present": bool(b),
    }


def _nansum(*vals: float) -> float:
    vals = [v for v in vals if np.isfinite(v)]
    return float(sum(vals)) if vals else NAN


# --------------------------------------------------------------------------------------------
def _bnpl(agg: dict) -> dict:
    inc = _income(agg)
    emi, tenure = _emi(agg)
    cards = [c for f in _consented(agg, "banking") for c in (f.get("cards") or [])]
    limit = _nansum(*[_num(c.get("creditLimit")) for c in cards]) if cards else NAN
    bal = _nansum(*[_num(c.get("outstandingBalance")) for c in cards]) if cards else NAN
    mindue = _nansum(*[_num(c.get("minimumDue")) for c in cards]) if cards else NAN
    b = _bureau(agg)
    wallets = _consented(agg, "wallet")
    score_norm = float(np.clip((b["score"] - 300.0) / 600.0, 0.0, 1.0)) if np.isfinite(b["score"]) else NAN
    return {
        "banking__monthly_income": inc,
        "banking__employment_years": _employment_years(agg),
        "banking__card_credit_limit": limit,
        "banking__card_avg_balance_12m": bal,
        "banking__card_avg_utilization_12m": _div(bal, limit),
        "banking__card_min_due_avg": mindue,
        "bureau__tradelines_active": b["open"],
        "bureau__max_days_overdue": b["maxdpd"],
        "bureau__late_months_24m": b["d30"],
        "bureau__bad_debt_accounts": b["defaults"],
        "bureau__active_utilization": b["util"],
        "bureau__active_outstanding": b["outstanding"],
        "bureau__inquiries_3m": b["inq"],
        "wallet__has_mobile_money_account": 1.0 if any(w.get("wallets") for w in wallets) else (0.0 if wallets else NAN),
        "wallet__has_bank_account": 1.0 if _consented(agg, "banking") else NAN,
        "bureau__external_score_2": score_norm,
        "fe__ext_score_mean": score_norm,
        "fe__credit_term": tenure,  # Home Credit credit/annuity ~ months
        "fe__payment_to_income": _div(emi, inc),  # Home Credit annuity/income ~ payment-to-income
        "fe__card_balance_to_income": _div(bal, inc),
        "fe__bureau_outstanding_to_income": _div(b["outstanding"], 12 * inc),
    }


def _car(agg: dict) -> dict:
    loan = agg.get("loanContext") or {}
    v = agg.get("vehicleDetails") or {}
    price = _num(v.get("vehiclePrice") if v.get("vehiclePrice") is not None else v.get("vehiclePricePKR"))
    down = _num(v.get("downPaymentAmount") if v.get("downPaymentAmount") is not None else v.get("downPaymentPKR"))
    amount = price - down if np.isfinite(price) and np.isfinite(down) else _num(loan.get("requestedAmountPKR"))
    profile = _first(agg, "banking").get("customerProfile") or {}
    etype = str(profile.get("employmentType") or "").lower()
    b = _bureau(agg)
    fbr = _consented(agg, "fbr")
    overdue = _nansum(b["d30"], b["d90"])
    if np.isfinite(b["maxdpd"]) and b["maxdpd"] > 0:
        overdue = max(overdue if np.isfinite(overdue) else 0.0, 1.0)
    return {
        "banking__employment_type": ("Salaried" if etype.startswith("salar") else
                                     "Self employed" if etype.startswith(("self", "business", "freelan")) else
                                     ("Unknown" if etype else None)),
        "banking__loan_to_value": float(np.clip(_div(amount, price), 0.0, 1.0)) if np.isfinite(_div(amount, price)) else NAN,
        "bureau__bureau_score": b["score"],
        "bureau__tradelines_active": b["open"],
        "bureau__tradelines_overdue": overdue,
        "bureau__secured_tradelines_total": (1.0 if b["auto"] else 0.0) if b["auto"] is not None else NAN,
        "bureau__outstanding_balance": b["outstanding"],
        "bureau__monthly_instalments": _debt_service(agg),
        "bureau__delinquent_accounts_6m": b["d30"],
        "bureau__inquiries_total": b["inq"],
        "bureau__utilization": b["util"],
        "fbr__ntn_registered": (1.0 if any(f.get("taxpayerType") or f.get("filingStatus") for f in fbr) else 0.0) if fbr else NAN,
    }


def _home(agg: dict) -> dict:
    inc = _income(agg)
    emi, _ = _emi(agg)
    debt = _debt_service(agg)
    b = _bureau(agg)
    fbr = _consented(agg, "fbr")
    dti = _div(debt, inc)
    iti = _div(emi, inc)
    return {
        "banking__monthly_income": inc,
        "banking__employment_years": _employment_years(agg, cap=10.0),  # Lending Club caps at 10
        "banking__instalment_to_income": iti,
        "bureau__revolving_utilization": b["util"],
        "bureau__open_credit_accounts": b["open"],
        "bureau__total_outstanding_balance": b["outstanding"],
        "bureau__delinquencies_2y": _nansum(b["d30"], b["d90"]),
        "bureau__accounts_now_delinquent": (1.0 if b["maxdpd"] > 30 or (b["defaults"] or 0) > 0 else 0.0)
        if np.isfinite(b["maxdpd"]) else NAN,
        "bureau__inquiries_6m": b["inq"],
        "bureau__debt_to_income_ratio": dti,
        "fbr__income_verified": (1.0 if any(_num(f.get("declaredAnnualIncome")) > 0 for f in fbr) else 0.0) if fbr else NAN,
        "derived__dbr": _nansum(dti, iti) if np.isfinite(dti) or np.isfinite(iti) else NAN,
        "fe__outstanding_to_income": _div(b["outstanding"], 12 * inc),
    }


def _sme(agg: dict) -> dict:
    loan = agg.get("loanContext") or {}
    bank = _first(agg, "banking")
    profile = bank.get("businessProfile") or {}
    fbr = _first(agg, "fbr")
    sector = str(fbr.get("industrySector") or profile.get("industry") or "").strip().lower().replace(" ", "_")
    naics, group = SECTOR_MAP.get(sector, (0, None)) if sector else (NAN, None)
    if sector and group is None:
        naics, group = 81, "services"
    age = _years_since(profile.get("incorporationDate"))
    if not np.isfinite(age):
        opened = [a.get("openedDate") for a in (bank.get("accounts") or []) if a.get("openedDate")]
        age = max((_years_since(o) for o in opened), default=NAN)
    return {
        "banking__loan_amount_approved": _num(loan.get("requestedAmountPKR")),
        "fbr__industry_sector_naics2": naics,
        "fbr__sector_group": group,
        "fbr__business_status": ("existing" if age > 2 else "new") if np.isfinite(age) else None,
        "fbr__business_age_over_2y": (1.0 if age > 2 else 0.0) if np.isfinite(age) else NAN,
    }


_MAPPERS = {"bnpl": _bnpl, "car_loan": _car, "home_loan": _home, "sme_lending": _sme}


def payload_to_row(aggregated_data: dict, use_case: str) -> pd.DataFrame:
    """One-row DataFrame in dataset-column space (unknowns NaN), ready for GalliosEnsemble."""
    agg = aggregated_data.get("aggregatedData", aggregated_data)
    row = _MAPPERS[use_case](agg)
    return pd.DataFrame([row])


def label(feature: str) -> str:
    if feature.startswith("pca__"):  # pca__<block>_<k>: principal component of a feature block
        from app.ml.ensemble import BLOCK_LABELS
        block, k = feature[5:].rsplit("_", 1)
        return BLOCK_LABELS.get(block, block.replace("_", " ").capitalize()) + ("" if k == "1" else f" (component {k})")
    return FEATURE_LABELS.get(feature, feature.split("__")[-1].replace("_", " ").capitalize())
