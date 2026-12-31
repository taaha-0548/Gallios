"""
Car Loan Credit Scoring Agent
==============================
Domains:  banking, bureau, fbr
Chapter 12B passthrough: vehicleDetails  (vehiclePrice, downPaymentAmount)
Output:   creditScore (300-900), recommendedLoanTenure, loanToValueRatio,
          debtBurdenRatio, riskSegment, flags

Scoring model: weighted additive, 500-point base.

Weights:
  DTI / DBR          35%   (repayment capacity — most important for car loan)
  Bureau quality     25%   (tradeline history + delinquency)
  LTV                20%   (collateral coverage)
  FBR consistency    10%   (declared vs observed income match)
  Employment tenure  10%   (banking history months)

Hard-stop thresholds:
  banking OR fbr degraded  → declined (income + compliance mandatory)
  DTI ≥ 0.55               → declined
  bureau.delinquencies90d ≥ 1 → declined
  bureau.activeDefaults ≥ 1   → declined
  LTV > 0.90               → declined (lender policy)

Segment thresholds:
  score ≥ 700  → low_risk     (5-year tenure eligible)
  560-699      → medium_risk  (3-year max, flag for review)
  < 560        → high_risk    (decline)
"""

from typing import Dict, Any
from datetime import date, datetime

from app.config.sbp_limits import SBP_LIMITS
from app.config.emi import estimate_emi

W_DTI       = 0.35
W_BUREAU     = 0.25
W_LTV        = 0.20
W_FBR        = 0.10
W_EMPLOYMENT = 0.10

SCORE_BASE  = 500
SCORE_RANGE = 400

HARD_STOP_DTI      = 0.55
HARD_STOP_DELINQ90 = 1
HARD_STOP_DEFAULTS = 1
HARD_STOP_LTV      = 0.90

# SBP ceilings (packages/use-case-config/sbp_limits.json). The effective decline boundary is
# min(lender policy above, regulation): DBR 40% (PRCF R-3) and LTV 70% = 30% minimum down payment (R-12).
# HARD_STOP_DTI / HARD_STOP_LTV stay as the scoring-curve scales so compliant applicants' scores do not move.
SBP_DBR_CAP     = SBP_LIMITS["consumer"]["dbr_cap"]
SBP_MAX_LTV     = SBP_LIMITS["auto"]["max_ltv"]
SBP_MAX_TENOR   = SBP_LIMITS["auto"]["max_tenor_months"]
SBP_MAX_TENOR_LARGE = SBP_LIMITS["auto"]["max_tenor_months_above_1000cc"]
LARGE_ENGINE_CC = 1000
SBP_AUTO_LIMIT  = SBP_LIMITS["auto"]["aggregate_limit_pkr"]
DBR_DECLINE_AT  = min(HARD_STOP_DTI, SBP_DBR_CAP)
LTV_DECLINE_ABOVE = min(HARD_STOP_LTV, SBP_MAX_LTV)

FLAG_DTI_ELEVATED  = 0.40
FLAG_UTIL_HIGH     = 0.60
FLAG_INCOME_MISMATCH_RATIO = 0.70   # FBR declared < 70% of banking → flag


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _get_bureau(agg: dict) -> dict:
    for i in agg.get("bureau", {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def _get_fbr(agg: dict) -> dict:
    for i in agg.get("fbr", {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def _months_since(date_str: str) -> int:
    """Return months between a date string and today."""
    try:
        d = datetime.strptime(date_str[:10], "%Y-%m-%d").date()
        delta = date.today() - d
        return max(0, delta.days // 30)
    except Exception:
        return 0


def run_car_loan_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    # Applicant-declared loan parameters from the UI form
    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 48)

    # -----------------------------------------------------------------------
    # 1. Hard stops
    # -----------------------------------------------------------------------
    if "banking" in degraded or "fbr" in degraded:
        reason = "banking_data_unavailable" if "banking" in degraded else "fbr_data_unavailable"
        return _declined(reason, ["missing_critical_domain"])

    banking_rollup  = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income     = banking_rollup.get("monthlyIncomeEstimate", 0)
    monthly_debt    = banking_rollup.get("monthlyDebtService", 0)

    # Effective income: blend the verified bank estimate with the applicant's
    # declared income when both are present. Under-declared applicants get
    # flagged and scored more conservatively (lower effective income → higher
    # DBR). Falls back to whichever single source is available.
    declared_lower_than_bank = 0 < declared_income < bank_income
    if declared_income > 0 and bank_income > 0:
        monthly_income  = 0.5 * bank_income + 0.5 * declared_income
    else:
        monthly_income  = declared_income if declared_income > 0 else bank_income
    if declared_lower_than_bank:
        flags.append("declared_income_below_bank_estimate")

    # EMI on requested amount (flat-rate approx, no interest)
    emi             = estimate_emi(requested_amount, requested_tenure, "car_loan")
    dbr             = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)
    dti             = _safe_div(monthly_debt, monthly_income, fallback=1.0)

    bureau = _get_bureau(aggregated_data)
    delinq_90  = bureau.get("delinquencies90d", 0)
    defaults   = bureau.get("activeDefaults", 0)

    vehicle    = aggregated_data.get("vehicleDetails", {})
    v_price    = vehicle.get("vehiclePrice", 0)
    v_down     = vehicle.get("downPaymentAmount", 0)
    # No fallback to requested_amount here: substituting it as a fake v_price made
    # loan_amt == v_price whenever vehicleDetails was missing, forcing LTV to exactly
    # 100% and tripping HARD_STOP_LTV on every request lacking collateral data. When
    # it's genuinely missing, LTV degrades to 0.0 (skips the hard-stop, neutral 0.5
    # component score below) — same treatment home_loan_agent.py gives a missing
    # propertyValue.
    loan_amt   = max(0.0, v_price - v_down) if v_price else 0.0
    ltv        = _safe_div(loan_amt, v_price, fallback=0.0) if v_price else 0.0

    if dbr >= DBR_DECLINE_AT:
        extra = ["sbp_dbr_cap"] if dbr >= SBP_DBR_CAP else []
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop", *extra])
    if delinq_90 >= HARD_STOP_DELINQ90:
        return _declined("bureau_90d_delinquency", ["delinquency_90d"])
    if defaults >= HARD_STOP_DEFAULTS:
        return _declined("active_default_present", ["active_default"])
    if vehicle.get("isImported") is True:
        # PRCF O-7: new and used imported vehicles are not eligible for bank auto financing.
        return _declined("imported_vehicle_not_eligible", ["imported_vehicle", "sbp_imported_vehicle"])
    if ltv > LTV_DECLINE_ABOVE and v_price > 0:
        extra = ["sbp_min_down_payment"] if ltv > SBP_MAX_LTV else []
        return _declined("ltv_exceeds_policy", ["ltv_too_high", *extra])

    # -----------------------------------------------------------------------
    # 2. Feature extraction
    # -----------------------------------------------------------------------
    banking_insts   = [i for i in aggregated_data.get("banking", {}).get("institutions", []) if i.get("holderStatus", {}).get("sharingAllowed")]  # consented only
    bank_f          = banking_insts[0].get("features", {}) if banking_insts else {}
    accounts        = bank_f.get("accounts", [{}])
    months_history  = accounts[0].get("monthsOfHistory", 0) if accounts else 0
    employment_start= (bank_f.get("customerProfile") or {}).get("employmentStartDate", "")
    months_employed = _months_since(employment_start) if employment_start else months_history

    utilization     = bureau.get("utilizationRatio", 0)
    delinq_30       = bureau.get("delinquencies30d", 0)
    max_dpd         = bureau.get("maxDaysPastDue", 0)
    open_tradelines = bureau.get("openTradelines", 0)

    fbr             = _get_fbr(aggregated_data)
    fbr_declared_mo = _safe_div(fbr.get("declaredAnnualIncome", 0), 12)
    fbr_compliant   = fbr.get("filingStatus", "") == "compliant"
    income_ratio    = _safe_div(fbr_declared_mo, monthly_income)  # should be ~1.0

    # -----------------------------------------------------------------------
    # 3. Component scores  (0.0 → 1.0)
    # -----------------------------------------------------------------------
    # DTI: 1.0 at 0%, 0.0 at 55%.
    # Driven by DBR (existing debt + requested EMI vs effective income) so the
    # requested amount, tenure, and declared income move the score.
    c_dti = max(0.0, 1.0 - (dbr / HARD_STOP_DTI))

    # Bureau: utilisation + delinquency-free + tradeline depth
    c_bureau = (
        (1.0 - min(utilization, 1.0))           * 0.45 +
        (0.0 if delinq_30 > 0 else 1.0)         * 0.30 +
        (0.0 if max_dpd > 30 else 1.0)          * 0.15 +
        min(1.0, open_tradelines / 5)            * 0.10
    )

    # LTV: 1.0 at 0% LTV, 0.0 at 90% — lower LTV is better for lender
    c_ltv = max(0.0, 1.0 - (ltv / HARD_STOP_LTV)) if v_price > 0 else 0.5

    # FBR income consistency: penalise if declared << observed
    if not fbr_compliant:
        flags.append("fbr_non_compliant")
        c_fbr = 0.2
    elif income_ratio < FLAG_INCOME_MISMATCH_RATIO:
        flags.append("income_fbr_banking_mismatch")
        c_fbr = 0.4 + income_ratio * 0.3
    else:
        # Full credit for consistent income; small bonus for close match
        c_fbr = min(1.0, 0.7 + income_ratio * 0.3)

    # Employment tenure: max benefit at 60 months (5 years)
    c_employment = min(1.0, months_employed / 60)

    # -----------------------------------------------------------------------
    # 4. Weighted score
    # -----------------------------------------------------------------------
    weighted = (
        W_DTI        * c_dti        +
        W_BUREAU     * c_bureau     +
        W_LTV        * c_ltv        +
        W_FBR        * c_fbr        +
        W_EMPLOYMENT * c_employment
    )
    credit_score = round(SCORE_BASE + weighted * SCORE_RANGE)

    # -----------------------------------------------------------------------
    # 5. Derived ratios
    # -----------------------------------------------------------------------
    # DBR: total debt service including new EMI (requested amount / tenure)
    debt_burden_ratio = dbr

    # -----------------------------------------------------------------------
    # 6. Soft flags
    # -----------------------------------------------------------------------
    if dbr > FLAG_DTI_ELEVATED:
        flags.append("elevated_dti")
    if utilization > FLAG_UTIL_HIGH:
        flags.append("high_bureau_utilization")
    if delinq_30 > 0:
        flags.append("recent_30d_delinquency")
    if ltv > 0.80:
        flags.append("high_ltv")
    if months_employed < 24:
        flags.append("short_employment_tenure")
    if "bureau" in degraded:
        flags.append("bureau_data_unavailable")
    # SBP checks that cannot decline outright: the tenor cap depends on engine capacity (not in the payload;
    # 36 months above 1,000 cc) and the Rs 3M limit is aggregate across all banks (we only see this request).
    engine_cc = vehicle.get("engineCapacityCC")
    if isinstance(engine_cc, (int, float)) and engine_cc > 0:
        max_tenor = SBP_MAX_TENOR_LARGE if engine_cc > LARGE_ENGINE_CC else SBP_MAX_TENOR
    else:
        max_tenor = SBP_MAX_TENOR            # unknown: assume up to 1,000 cc, and ask for the field when it matters
        if requested_tenure > SBP_MAX_TENOR_LARGE:
            flags.append("engine_capacity_unknown")
    if requested_tenure > max_tenor:
        flags.append("tenure_exceeds_sbp_max")
    if max(requested_amount, loan_amt) > SBP_AUTO_LIMIT:
        flags.append("auto_limit_exceeds_sbp_cap")

    # -----------------------------------------------------------------------
    # 7. Segment + tenure recommendation
    # -----------------------------------------------------------------------
    if credit_score >= 700:
        risk_segment = "low_risk"
        recommended_tenure = f"{min(60, max_tenor)}_months"
    elif credit_score >= 560:
        risk_segment = "medium_risk"
        recommended_tenure = f"{min(36, max_tenor)}_months"
    else:
        risk_segment = "high_risk"
        recommended_tenure = None

    return {
        "hybrid_score": {
            "creditScore":          credit_score,
            "recommendedLoanTenure": recommended_tenure,
            "loanToValueRatio":     round(ltv, 3),
            "debtBurdenRatio":      round(dbr, 3),
            "riskSegment":          risk_segment,
            "flags":                flags,
            "_components": {
                "dti":        round(c_dti, 3),
                "bureau":     round(c_bureau, 3),
                "ltv":        round(c_ltv, 3),
                "fbr":        round(c_fbr, 3),
                "employment": round(c_employment, 3),
            },
        },
        "reason": "model_assessment",
    }


def _declined(reason: str, flags: list) -> dict:
    return {
        "hybrid_score": {
            "creditScore":           0,
            "recommendedLoanTenure": None,
            "loanToValueRatio":      None,
            "debtBurdenRatio":       None,
            "riskSegment":           "declined",
            "flags":                 flags,
        },
        "reason": reason,
    }
