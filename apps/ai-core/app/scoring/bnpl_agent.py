"""
BNPL Credit Scoring Agent (ML-Powered Engine)
==============================================
Domains:  banking, wallet, bureau, telco
Output:   creditScore (300-900), recommendedCreditLimit, riskSegment, defaultProbability, flags
"""

from typing import Dict, Any
from app.ml.inference import diagnostic_flags, predict_risk_and_score

# Hard-stop thresholds
HARD_STOP_DTI            = 0.65
HARD_STOP_DELINQ_90      = 1
HARD_STOP_ACTIVE_DEFAULT = 1

# Soft-flag thresholds
FLAG_DTI_HIGH            = 0.45
FLAG_UTIL_HIGH           = 0.65
FLAG_DELINQ_30           = 1
FLAG_LOW_TELCO_TENURE    = 6


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _get_bureau(agg: dict) -> dict:
    insts = agg.get("bureau", {}).get("institutions", [])
    for i in insts:
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def _get_telco(agg: dict) -> dict:
    insts = agg.get("telco", {}).get("institutions", [])
    for i in insts:
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def run_bnpl_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    loan_ctx         = aggregated_data.get("loanContext") or {}
    declared_income  = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure = loan_ctx.get("requestedTenureMonths", 12)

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

    emi = _safe_div(requested_amount, requested_tenure) if requested_amount > 0 else 0
    dbr = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)

    bureau = _get_bureau(aggregated_data)
    delinq_90       = bureau.get("delinquencies90d", 0)
    active_defaults = bureau.get("activeDefaults", 0)
    utilization     = bureau.get("utilizationRatio", 0)
    delinq_30       = bureau.get("delinquencies30d", 0)
    thin_file       = bureau.get("thinFile", False)

    telco        = _get_telco(aggregated_data)
    telco_tenure = telco.get("tenureMonths", 0)

    if dbr >= HARD_STOP_DTI:
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop"])
    if delinq_90 >= HARD_STOP_DELINQ_90:
        return _declined("bureau_90d_delinquency", ["delinquency_90d"])
    if active_defaults >= HARD_STOP_ACTIVE_DEFAULT:
        return _declined("active_default_present", ["active_default"])

    # 2. ML Inference Engine
    ml_res = predict_risk_and_score("bnpl", aggregated_data)
    credit_score = ml_res["creditScore"]
    p_default = ml_res["defaultProbability"]
    risk_segment = ml_res["riskSegment"]

    flags.extend(ml_res["riskIncreasingFactors"])
    flags.extend(diagnostic_flags(ml_res))

    # Domain Soft Flags
    if dbr > FLAG_DTI_HIGH:
        flags.append("high_dti")
    if utilization > FLAG_UTIL_HIGH:
        flags.append("high_bureau_utilization")
    if delinq_30 >= FLAG_DELINQ_30:
        flags.append("recent_30d_delinquency")
    if thin_file:
        flags.append("thin_credit_file")
    if telco_tenure < FLAG_LOW_TELCO_TENURE:
        flags.append("low_telco_tenure")

    # Shariah / Wallet domain flags
    for inst in aggregated_data.get("wallet", {}).get("institutions", []):
        if inst.get("holderStatus", {}).get("sharingAllowed"):
            for w in inst.get("features", {}).get("wallets", []):
                if w.get("p2pShare", 0) > 0.80:
                    flags.append("high_p2p_transfer_velocity")

    if utilization > 0.70:
        flags.append("high_interest_riba_exposure")

    # 3. Credit Limit Calculation
    if credit_score >= 700:
        dbr_headroom = max(0.0, 0.40 - dbr)
        base_limit   = monthly_income * 0.15
        recommended_limit = round(base_limit * (1 + dbr_headroom * 2) / 1000) * 1000
    elif credit_score >= 560:
        recommended_limit = round(monthly_income * 0.07 / 1000) * 1000
    else:
        recommended_limit = None

    return {
        "hybrid_score": {
            "creditScore":            credit_score,
            "defaultProbability":     p_default,
            "recommendedCreditLimit": recommended_limit,
            "debtBurdenRatio":        round(dbr, 3),
            "riskSegment":            risk_segment,
            "flags":                  flags,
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
            "creditScore":            0,
            "defaultProbability":     1.0,
            "recommendedCreditLimit": None,
            "riskSegment":            "declined",
            "flags":                  flags,
        },
        "reason": reason,
    }
