"""
Car Loan Credit Scoring Agent (ML-Powered Engine)
==================================================
Domains:  banking, bureau, fbr
Passthrough: vehicleDetails (vehiclePrice, downPaymentAmount)
Output:   creditScore (300-900), defaultProbability, recommendedLoanTenure,
          loanToValueRatio, debtBurdenRatio, riskSegment, flags
"""

from typing import Dict, Any
from app.ml.inference import diagnostic_flags, predict_risk_and_score

HARD_STOP_DTI      = 0.55
HARD_STOP_DELINQ90 = 1
HARD_STOP_DEFAULTS = 1
HARD_STOP_LTV      = 0.90

FLAG_DTI_ELEVATED  = 0.40


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _get_bureau(agg: dict) -> dict:
    for i in agg.get("bureau", {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def run_car_loan_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 48)

    # 1. Hard stops
    if "banking" in degraded or "fbr" in degraded:
        reason = "banking_data_unavailable" if "banking" in degraded else "fbr_data_unavailable"
        return _declined(reason, ["missing_critical_domain"])

    banking_rollup  = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income     = banking_rollup.get("monthlyIncomeEstimate", 0)
    monthly_debt    = banking_rollup.get("monthlyDebtService", 0)

    declared_lower_than_bank = 0 < declared_income < bank_income
    if declared_income > 0 and bank_income > 0:
        monthly_income  = 0.5 * bank_income + 0.5 * declared_income
    else:
        monthly_income  = declared_income if declared_income > 0 else bank_income

    if declared_lower_than_bank:
        flags.append("declared_income_below_bank_estimate")

    emi             = _safe_div(requested_amount, requested_tenure) if requested_amount > 0 else 0
    dbr             = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)

    bureau = _get_bureau(aggregated_data)
    delinq_90  = bureau.get("delinquencies90d", 0)
    defaults   = bureau.get("activeDefaults", 0)

    vehicle    = aggregated_data.get("vehicleDetails", {})
    v_price    = vehicle.get("vehiclePrice", 0)
    v_down     = vehicle.get("downPaymentAmount", 0)
    loan_amt   = max(0.0, v_price - v_down) if v_price else 0.0
    ltv        = _safe_div(loan_amt, v_price, fallback=0.0) if v_price else 0.0

    if dbr >= HARD_STOP_DTI:
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop"])
    if delinq_90 >= HARD_STOP_DELINQ90:
        return _declined("bureau_90d_delinquency", ["delinquency_90d"])
    if defaults >= HARD_STOP_DEFAULTS:
        return _declined("active_default_present", ["active_default"])
    if ltv > HARD_STOP_LTV and v_price > 0:
        return _declined("ltv_exceeds_policy", ["ltv_too_high"])

    # 2. ML Model Scoring Engine
    ml_res = predict_risk_and_score("car_loan", aggregated_data)
    credit_score = ml_res["creditScore"]
    p_default = ml_res["defaultProbability"]
    risk_segment = ml_res["riskSegment"]

    flags.extend(ml_res["riskIncreasingFactors"])
    flags.extend(diagnostic_flags(ml_res))

    # Domain Soft Flags
    if dbr > FLAG_DTI_ELEVATED:
        flags.append("elevated_dti")
    if ltv > 0.80:
        flags.append("high_ltv")
    if bureau.get("securedAutoLoanPresent"):
        flags.append("auto_loan_experience_detected")

    banking_insts = aggregated_data.get("banking", {}).get("institutions", [])
    bank_f = {}
    for inst in banking_insts:
        if inst.get("holderStatus", {}).get("sharingAllowed"):
            bank_f = inst.get("features", {})
            break
    if bank_f.get("fixedDeposits"):
        flags.append("strong_liquid_collateral_reserve")

    if credit_score >= 700:
        recommended_tenure = "60_months"
    elif credit_score >= 560:
        recommended_tenure = "36_months"
    else:
        recommended_tenure = None

    return {
        "hybrid_score": {
            "creditScore":           credit_score,
            "defaultProbability":    p_default,
            "recommendedLoanTenure": recommended_tenure,
            "loanToValueRatio":      round(ltv, 3),
            "debtBurdenRatio":       round(dbr, 3),
            "riskSegment":           risk_segment,
            "flags":                 flags,
            "modelDiagnostics": ml_res.get("modelDiagnostics"),
            "modelVersion": ml_res.get("modelVersion"),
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
            "creditScore":           0,
            "defaultProbability":    1.0,
            "recommendedLoanTenure": None,
            "loanToValueRatio":      None,
            "debtBurdenRatio":       None,
            "riskSegment":           "declined",
            "flags":                 flags,
        },
        "reason": reason,
    }
