"""
SME Lending Scoring Agent (ML-Powered Engine)
==============================================
Domains:  banking, bureau, fbr, ecommerce, utility
Passthrough: applicantFinancials
Output:   creditScore (300-900), smeCreditScore (300-900), businessHealthScore (0-100), defaultProbability,
          riskSegment, flags
"""

from typing import Dict, Any
from app.ml.inference import diagnostic_flags, predict_risk_and_score

HARD_STOP_DEFAULTS = 1
HARD_STOP_DE_RATIO = 3.0


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _get_domain_features(agg: dict, domain: str) -> dict:
    for i in agg.get(domain, {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def run_sme_lending_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 60)

    # 1. Hard stops
    if "banking" in degraded:
        return _declined("banking_data_unavailable", ["missing_critical_domain"])

    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_f = _get_domain_features(aggregated_data, "banking")
    accounts = bank_f.get("accounts", [{}])
    avg_monthly_inflow  = accounts[0].get("avgMonthlyInflow", 0) if accounts else 0
    monthly_debt_service= banking_rollup.get("monthlyDebtService", 0)

    emi            = _safe_div(requested_amount, requested_tenure) if requested_amount > 0 else 0
    if declared_income > 0 and avg_monthly_inflow > 0:
        dbr_income = 0.5 * avg_monthly_inflow + 0.5 * declared_income
    else:
        dbr_income = declared_income if declared_income > 0 else avg_monthly_inflow
    dbr            = _safe_div(monthly_debt_service + emi, dbr_income, fallback=0.0)

    bureau = _get_domain_features(aggregated_data, "bureau")
    defaults = bureau.get("activeDefaults", 0)
    if defaults >= HARD_STOP_DEFAULTS:
        return _declined("director_credit_active_default", ["active_default"])

    fbr = _get_domain_features(aggregated_data, "fbr")
    fbr_compliant = fbr.get("filingStatus", "") == "compliant"
    if "fbr" not in degraded and not fbr_compliant:
        return _declined("sme_fbr_non_compliant", ["fbr_non_compliant"])

    fin = aggregated_data.get("applicantFinancials", {})
    equity      = fin.get("shareholderEquity", 0)
    liabilities = fin.get("totalLiabilities", 0)
    op_cashflow = fin.get("operatingCashFlow", 0)

    if fin and op_cashflow < 0:
        return _declined("negative_operating_cash_flow", ["negative_operating_cashflow"])

    if equity > 0:
        de_ratio = _safe_div(liabilities, equity)
        if de_ratio > HARD_STOP_DE_RATIO:
            return _declined("debt_to_equity_exceeds_threshold", ["high_de_ratio"])

    # 2. ML Model Scoring Engine
    ml_res = predict_risk_and_score("sme_lending", aggregated_data)
    sme_credit_score = ml_res["creditScore"]
    p_default = ml_res["defaultProbability"]
    risk_segment = ml_res["riskSegment"]

    # 3. Operational Business Health Index (0 - 100)
    # Measures operational health independently from repayment credit risk
    de_ratio_val = _safe_div(liabilities, equity) if equity > 0 else 1.5
    de_health = max(0.0, min(1.0, 1.0 - (de_ratio_val / 3.0)))
    margin = _safe_div(fin.get("netProfit", 0), fin.get("totalRevenue", 1)) if fin.get("totalRevenue") else 0.10
    margin_health = max(0.0, min(1.0, margin / 0.20))
    cashflow_health = 1.0 if op_cashflow > 0 else 0.0
    fbr_health = 1.0 if fbr_compliant else 0.50

    business_health_score = round(
        (0.35 * de_health + 0.25 * margin_health + 0.25 * cashflow_health + 0.15 * fbr_health) * 100
    )

    # 4. SME Dual-Score Risk Segmentation
    # Evaluates riskSegment from the weaker of credit score and business health score per contract
    if business_health_score < 40 and risk_segment != "declined":
        risk_segment = "high_risk"
    elif business_health_score < 60 and risk_segment == "low_risk":
        risk_segment = "medium_risk"

    flags.extend(ml_res["riskIncreasingFactors"])
    flags.extend(diagnostic_flags(ml_res))

    # Domain Soft Flags
    if dbr > 0.40:
        flags.append("elevated_business_debt_burden")

    ap_aging = fin.get("apAging", {})
    if ap_aging.get("days90Plus", 0) > 0:
        flags.append("high_ap_supplier_overdue_delay")

    if fbr.get("salesTaxRegistered"):
        flags.append("gst_taxpayer_verified")

    return {
        "hybrid_score": {
            "creditScore":          sme_credit_score,
            "smeCreditScore":       sme_credit_score,
            "businessHealthScore":  business_health_score,
            "defaultProbability":   p_default,
            "debtBurdenRatio":      round(dbr, 3),
            "riskSegment":          risk_segment,
            "flags":                flags,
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
            "creditScore":          0,
            "smeCreditScore":      0,
            "businessHealthScore": 0,
            "defaultProbability":   1.0,
            "debtBurdenRatio":     None,
            "riskSegment":         "declined",
            "flags":               flags,
        },
        "reason": reason,
    }
