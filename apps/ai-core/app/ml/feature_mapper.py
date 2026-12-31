"""Map a runtime ``aggregatedData`` payload onto the model features of the live (v3) credit models.

The use-case models are trained on ``data/model_ready/<use_case>_model_ready.csv`` (built by
scripts/model_v2/build_model_datasets.py from the cleaned v2 loan books). A connector payload does not
carry every source field, so each live model uses ONLY the "deployable" features in ``SERVING_FEATURES``.
Each has a counterpart in the payload, defined here; training asserts that the dataset's deployable
columns equal this list, so training and serving cannot drift apart.

Rules:
* Unit-free only. The training books are in INR, USD or an undisclosed currency; the platform's amounts
  are PKR. Only ratios, counts, scores, durations and categories are used, never an absolute amount.
* Documented approximations (dataset report, Table "deployable features"):
  - BNPL: bureau score (300-900) -> Home Credit mean external score (0-1): (score - 300) / 600;
  - car: Pakistani bureau score used on the L&T CIBIL scale (300-900 vs 300-890);
  - home: bureau inquiries in the last 90 days stand in for LendingClub's 6-month count.
* Fields that are absent or not consented become NaN; every base learner handles missing values.
"""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd

NAN = float("nan")

SERVING_FEATURES: dict[str, list[str]] = {
    "bnpl": ["d_bureau_score_norm", "d_payment_to_income", "d_employment_years", "d_inquiries_3m",
             "d_employment_type", "d_open_tradelines", "d_utilization", "d_max_dpd", "d_delinquent_accounts"],
    "car_loan": ["d_ltv", "d_bureau_score", "d_active_accounts", "d_overdue_accounts", "d_delinquent_accounts_6m",
                 "d_inquiries", "d_utilization", "d_employment_type"],
    "home_loan": ["d_dti", "d_instalment_to_income", "d_revolving_utilization", "d_open_accounts",
                  "d_delinquencies_2y", "d_inquiries_6m", "d_accounts_now_delinquent", "d_employment_years",
                  "d_outstanding_to_income"],
    "sme_lending": ["d_sector_naics2", "d_business_age_years", "d_business_type", "d_fixed_rate"],
}

# Monotone constraints (+1: PD can only rise with the feature, -1: only fall). Credit policy and
# explainability require them; they are enforced in all three base learners and by non-negative stacking.
SERVING_MONOTONE: dict[str, dict[str, int]] = {
    "bnpl": {"d_bureau_score_norm": -1, "d_payment_to_income": 1, "d_inquiries_3m": 1, "d_utilization": 1,
             "d_max_dpd": 1, "d_delinquent_accounts": 1},
    "car_loan": {"d_ltv": 1, "d_bureau_score": -1, "d_overdue_accounts": 1, "d_delinquent_accounts_6m": 1,
                 "d_inquiries": 1},
    "home_loan": {"d_dti": 1, "d_instalment_to_income": 1, "d_revolving_utilization": 1, "d_delinquencies_2y": 1,
                  "d_accounts_now_delinquent": 1, "d_inquiries_6m": 1},
    "sme_lending": {"d_business_age_years": -1},
}

FEATURE_LABELS: dict[str, str] = {
    "d_bureau_score_norm": "Bureau score",
    "d_bureau_score": "Bureau score",
    "d_payment_to_income": "Instalment-to-income ratio",
    "d_instalment_to_income": "Instalment-to-income ratio",
    "d_employment_years": "Employment length",
    "d_employment_type": "Employment type",
    "d_inquiries_3m": "Credit inquiries (90 days)",
    "d_inquiries": "Credit inquiries",
    "d_inquiries_6m": "Credit inquiries",
    "d_ltv": "Vehicle loan-to-value (LTV)",
    "d_active_accounts": "Active credit lines",
    "d_overdue_accounts": "Overdue credit lines",
    "d_delinquent_accounts_6m": "Recent delinquent accounts",
    "d_utilization": "Credit utilisation",
    "d_open_tradelines": "Active credit lines",
    "d_max_dpd": "Worst days past due",
    "d_delinquent_accounts": "Accounts overdue",
    "d_dti": "Debt-to-income ratio (DTI)",
    "d_revolving_utilization": "Revolving credit utilisation",
    "d_open_accounts": "Open credit accounts",
    "d_delinquencies_2y": "Delinquencies",
    "d_accounts_now_delinquent": "Accounts currently delinquent",
    "d_outstanding_to_income": "Outstanding debt relative to income",
    "d_sector_naics2": "Industry sector",
    "d_business_age_years": "Business age",
    "d_business_type": "Legal structure",
    "d_fixed_rate": "Fixed-rate pricing",
}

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



def _employment_type(agg: dict) -> str | None:
    etype = str((_first(agg, "banking").get("customerProfile") or {}).get("employmentType") or "").lower()
    if not etype:
        return None
    if etype.startswith("salar"):
        return "salaried"
    if etype.startswith(("self", "business", "freelan")):
        return "self_employed"
    return "other"


def _tenure(agg: dict) -> float:
    t = _num((agg.get("loanContext") or {}).get("requestedTenureMonths"))
    return t if np.isfinite(t) and t > 0 else NAN


def _monthly_instalment(agg: dict) -> float:
    amount = _num((agg.get("loanContext") or {}).get("requestedAmountPKR"))
    return _div(amount, _tenure(agg))


# --------------------------------------------------------------------------------------------
def _bnpl(agg: dict) -> dict:
    b = _bureau(agg)
    return {
        "d_bureau_score_norm": float(np.clip((b["score"] - 300.0) / 600.0, 0.0, 1.0)) if np.isfinite(b["score"]) else NAN,
        "d_payment_to_income": _div(_monthly_instalment(agg), _income(agg)),
        "d_employment_years": _employment_years(agg),
        "d_inquiries_3m": b["inq"],
        "d_employment_type": _employment_type(agg),
        "d_open_tradelines": b["open"],
        "d_utilization": b["util"],
        "d_max_dpd": b["maxdpd"],
        "d_delinquent_accounts": _nansum(b["d30"], b["d90"]),
    }


def _car(agg: dict) -> dict:
    loan = agg.get("loanContext") or {}
    v = agg.get("vehicleDetails") or {}
    price = _num(v.get("vehiclePrice") if v.get("vehiclePrice") is not None else v.get("vehiclePricePKR"))
    down = _num(v.get("downPaymentAmount") if v.get("downPaymentAmount") is not None else v.get("downPaymentPKR"))
    amount = price - down if np.isfinite(price) and np.isfinite(down) else _num(loan.get("requestedAmountPKR"))
    ltv = _div(amount, price)
    b = _bureau(agg)
    overdue = _nansum(b["d30"], b["d90"])
    if np.isfinite(b["maxdpd"]) and b["maxdpd"] > 0:
        overdue = max(overdue if np.isfinite(overdue) else 0.0, 1.0)
    et = _employment_type(agg)
    return {
        "d_ltv": float(np.clip(ltv, 0.0, 1.0)) if np.isfinite(ltv) else NAN,
        "d_bureau_score": b["score"],
        "d_active_accounts": b["open"],
        "d_overdue_accounts": overdue,
        "d_delinquent_accounts_6m": b["d30"],
        "d_inquiries": b["inq"],
        "d_utilization": b["util"],
        "d_employment_type": et if et in ("salaried", "self_employed") else None,
    }


def _home(agg: dict) -> dict:
    inc = _income(agg)
    b = _bureau(agg)
    return {
        "d_dti": _div(_debt_service(agg), inc),
        "d_instalment_to_income": _div(_monthly_instalment(agg), inc),
        "d_revolving_utilization": b["util"],
        "d_open_accounts": b["open"],
        "d_delinquencies_2y": _nansum(b["d30"], b["d90"]),
        "d_inquiries_6m": b["inq"],
        "d_accounts_now_delinquent": (1.0 if b["maxdpd"] > 30 or (b["defaults"] or 0) > 0 else 0.0)
        if np.isfinite(b["maxdpd"]) else NAN,
        "d_employment_years": _employment_years(agg, cap=10.0),  # LendingClub caps employment length at 10
        "d_outstanding_to_income": _div(b["outstanding"], 12 * inc),
    }


LEGAL_STRUCTURE = {"private_limited": "corporation", "public_limited": "corporation", "company": "corporation",
                   "corporation": "corporation", "sole_proprietorship": "individual", "sole_proprietor": "individual",
                   "individual": "individual", "partnership": "partnership", "aop": "partnership"}


def _sme(agg: dict) -> dict:
    loan = agg.get("loanContext") or {}
    bank = _first(agg, "banking")
    profile = bank.get("businessProfile") or {}
    fbr = _first(agg, "fbr")
    sector = str(fbr.get("industrySector") or profile.get("industry") or "").strip().lower().replace(" ", "_")
    naics = (SECTOR_MAP.get(sector, (81, "services"))[0] if sector else None)
    age = _years_since(profile.get("incorporationDate"))
    if not np.isfinite(age):
        opened = [a.get("openedDate") for a in (bank.get("accounts") or []) if a.get("openedDate")]
        age = max((_years_since(o) for o in opened), default=NAN)
    legal = str(profile.get("legalStructure") or fbr.get("businessType") or "").strip().lower().replace(" ", "_")
    pricing = str(loan.get("pricingType") or "").lower()
    return {
        "d_sector_naics2": str(naics) if naics is not None else None,
        "d_business_age_years": min(age, 6.0) if np.isfinite(age) else NAN,  # SBA bands top out at "5 or more years"
        "d_business_type": LEGAL_STRUCTURE.get(legal),
        "d_fixed_rate": 1.0 if pricing == "fixed" else (0.0 if pricing in ("floating", "variable") else NAN),
    }


_MAPPERS = {"bnpl": _bnpl, "car_loan": _car, "home_loan": _home, "sme_lending": _sme}


def payload_to_row(aggregated_data: dict, use_case: str) -> pd.DataFrame:
    """One-row DataFrame of the use case's serving features (unknowns NaN), ready for GalliosStack."""
    agg = aggregated_data.get("aggregatedData", aggregated_data)
    return pd.DataFrame([_MAPPERS[use_case](agg)])


def label(feature: str) -> str:
    return FEATURE_LABELS.get(feature, feature.removeprefix("d_").replace("_", " ").capitalize())
