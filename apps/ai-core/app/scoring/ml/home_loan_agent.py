"""
Home Loan / Mortgage Scoring Agent (ML-Powered Engine)
Domains:  banking, bureau, fbr, utility, investment
Passthrough: propertyDetails (propertyValue, ownershipType)
Output:   creditScore (300-900), defaultProbability, debtBurdenRatio, loanToValueRatio,
          explainableDecisionFactors, riskSegment, flags
"""

from typing import Dict, Any
from app.ml.inference import diagnostic_flags, predict_risk_and_score
from app.config.emi import estimate_emi

HARD_STOP_DTI      = 0.50
HARD_STOP_DEFAULTS = 1
HARD_STOP_LTV      = 0.85

FLAG_DTI_ELEVATED  = 0.35


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _get_domain_features(agg: dict, domain: str) -> dict:
    for i in agg.get(domain, {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def run_home_loan_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    factors: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 240)

    # 1. Hard stops
    if "banking" in degraded:
        return _declined("banking_data_unavailable", ["banking_degraded"])

    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income    = banking_rollup.get("monthlyIncomeEstimate", 0)
    monthly_debt   = banking_rollup.get("monthlyDebtService", 0)

    declared_lower_than_bank = 0 < declared_income < bank_income
    if declared_income > 0 and bank_income > 0:
        monthly_income = 0.5 * bank_income + 0.5 * declared_income
    else:
        monthly_income = declared_income if declared_income > 0 else bank_income

    if declared_lower_than_bank:
        flags.append("declared_income_below_bank_estimate")

    emi            = estimate_emi(requested_amount, requested_tenure, "home_loan")
    dbr            = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)

    bureau = _get_domain_features(aggregated_data, "bureau")
    defaults = bureau.get("activeDefaults", 0)

    property_d = aggregated_data.get("propertyDetails", {})
    prop_value = property_d.get("propertyValue", 0)
    # LTV from the real request (amount asked / property value), as in the rules agent. It was fixed at 0.80
    # (an assumed 20% down payment), which raised "high_ltv" for every applicant and made the LTV stop dead.
    if prop_value and requested_amount > 0:
        loan_amt = requested_amount
    else:
        loan_amt = prop_value * 0.80 if prop_value else 0
    ltv        = _safe_div(loan_amt, prop_value) if prop_value else 0.0

    if dbr >= HARD_STOP_DTI:
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop"])
    if defaults >= HARD_STOP_DEFAULTS:
        return _declined("active_default_present", ["active_default"])
    if ltv > HARD_STOP_LTV and prop_value > 0:
        return _declined("ltv_exceeds_policy", ["ltv_too_high"])

    # 2. ML Model Scoring Engine
    ml_res = predict_risk_and_score("home_loan", aggregated_data)
    credit_score = ml_res["creditScore"]
    p_default = ml_res["defaultProbability"]
    risk_segment = ml_res["riskSegment"]

    flags.extend(ml_res["riskIncreasingFactors"])
    flags.extend(diagnostic_flags(ml_res))

    # Domain Soft Flags
    if dbr > FLAG_DTI_ELEVATED:
        flags.append("elevated_dti")
    if ltv > 0.75:
        flags.append("high_ltv")

    invest = _get_domain_features(aggregated_data, "investment")
    if invest.get("dividendIncome12m", 0) > 0:
        flags.append("productive_dividend_income_detected")

    util_conn = []
    for inst in aggregated_data.get("utility", {}).get("institutions", []):
        if inst.get("holderStatus", {}).get("sharingAllowed"):
            util_conn.extend(inst.get("features", {}).get("connections", []))

    if len(util_conn) > 1 or len(aggregated_data.get("utility", {}).get("institutions", [])) > 1:
        flags.append("stable_residency_multiple_utilities")

    # Decision factors
    factors.append(f"ML Default Risk Probability: {p_default:.2%}")
    factors.append(f"DBR: {dbr:.1%} ({'acceptable' if dbr < 0.40 else 'elevated'})")
    if ltv > 0:
        factors.append(f"LTV Ratio: {ltv:.1%}")

    for f in ml_res["riskReducingFactors"]:
        factors.append(f"Favorable Signal: {f}")

    if credit_score >= 700:          # same cut-offs as the risk segments (low >= 700, medium >= 560)
        recommended_tenure = "240_months"
    elif credit_score >= 560:
        recommended_tenure = "180_months"
        flags.append("recommend_manual_review")
    else:
        recommended_tenure = None

    return {
        "hybrid_score": {
            "creditScore":                credit_score,
            "defaultProbability":         p_default,
            "recommendedLoanTenure":      recommended_tenure,
            "loanToValueRatio":           round(ltv, 3),
            "debtBurdenRatio":            round(dbr, 3),
            "explainableDecisionFactors": factors,
            "riskSegment":                risk_segment,
            "flags":                      flags,
            "modelDiagnostics":       ml_res.get("modelDiagnostics"),
            "_ml_explainability": {
                "risk_increasing": ml_res["riskIncreasingFactors"],
                "risk_reducing":   ml_res["riskReducingFactors"],
            },
        },
        "reason": "ml_model_assessment",
    }


def _declined(reason: str, flags: list) -> dict:
    return {
        "hybrid_score": {
            "creditScore":                0,
            "defaultProbability":         1.0,
            "recommendedLoanTenure":      None,
            "loanToValueRatio":           None,
            "debtBurdenRatio":            None,
            "explainableDecisionFactors": [],
            "riskSegment":                "declined",
            "flags":                      flags,
        },
        "reason": reason,
    }
