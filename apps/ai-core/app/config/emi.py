"""Monthly instalment estimate used for the debt-burden ratio.

SBP's DBR caps are on monthly *amortisation* payments, which include markup. Dividing the loan by the tenor
(the previous behaviour) understates the instalment by roughly a third for a 5-year car loan at ~15%. The markup is
an assumption per product (``markup`` in packages/use-case-config/sbp_limits.json): policy rate plus a spread,
and 0% for BNPL, which keeps the old principal / tenor result.
"""
from __future__ import annotations

from app.config.sbp_limits import SBP_LIMITS


def annual_markup(use_case: str) -> float:
    m = SBP_LIMITS.get("markup", {})
    spread = (m.get("spread_over_policy_rate") or {}).get(use_case)
    if spread is None:
        return 0.0
    return float(m.get("policy_rate", 0.0)) + float(spread)


def estimate_emi(amount: float, tenure_months: float, use_case: str) -> float:
    """Level monthly payment on ``amount`` over ``tenure_months`` at the product's assumed markup."""
    if not amount or amount <= 0 or not tenure_months or tenure_months <= 0:
        return 0.0
    r = annual_markup(use_case) / 12.0
    if r <= 0:
        return amount / tenure_months
    return amount * r / (1.0 - (1.0 + r) ** (-tenure_months))
