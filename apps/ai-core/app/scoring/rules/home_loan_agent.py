"""
Home Loan / Mortgage Scoring Agent
====================================
Domains:  banking, bureau, fbr, utility, investment
Chapter 12C passthrough: propertyDetails (propertyValue, ownershipType…)
Output:   creditScore (300-900), debtBurdenRatio, loanToValueRatio,
          explainableDecisionFactors, riskSegment, flags

This is the strictest use case: long tenure, large exposure, deep underwriting.

Weights:
  DBR / DTI              35%   (repayment sustainability over 20 years)
  Bureau quality         20%   (full credit file depth)
  Employment stability   15%   (tenure + salary continuity)
  Asset coverage         15%   (savings + FD + investments vs loan)
  FBR consistency        10%   (income + compliance)
  Utility stability       5%   (address stability, bill discipline)

Hard-stop thresholds:
  banking degraded         → declined
  bureau.activeDefaults ≥ 1 → declined
  DTI ≥ 0.50               → declined (strictest threshold)
  LTV > 0.85               → declined

Segment thresholds:
  score ≥ 720  → low_risk     (20-year tenure eligible)
  600-719      → medium_risk  (15-year, flag for manual review)
  < 600        → high_risk    (decline or refer to branch)
"""

from typing import Dict, Any
from datetime import date, datetime

from app.config.sbp_limits import SBP_LIMITS
from app.config.emi import estimate_emi

W_DBR         = 0.35
W_BUREAU      = 0.20
W_EMPLOYMENT  = 0.15
W_ASSETS      = 0.15
W_FBR         = 0.10
W_UTILITY     = 0.05

SCORE_BASE  = 500
SCORE_RANGE = 400

HARD_STOP_DTI      = 0.50
HARD_STOP_DEFAULTS = 1
HARD_STOP_LTV      = 0.85

# SBP housing finance ceilings (packages/use-case-config/sbp_limits.json): LTV 90:10 (HF-5), DBR 65% (HF-6).
# Effective decline boundary is min(lender policy above, regulation): the platform's policy is the stricter one,
# so behaviour is unchanged; if the config is ever tightened below policy, the regulation takes over.
SBP_DBR_CAP       = SBP_LIMITS["housing"]["dbr_cap"]
SBP_MAX_LTV       = SBP_LIMITS["housing"]["max_ltv"]
SBP_MAX_TENOR     = SBP_LIMITS["housing"]["max_tenor_months"]
DBR_DECLINE_AT    = min(HARD_STOP_DTI, SBP_DBR_CAP)
LTV_DECLINE_ABOVE = min(HARD_STOP_LTV, SBP_MAX_LTV)

FLAG_DTI_ELEVATED          = 0.35
FLAG_EMPLOYMENT_MIN_MONTHS = 24
FLAG_INCOME_MISMATCH_RATIO = 0.70


def _safe_div(a: float, b: float, fallback: float = 0.0) -> float:
    return a / b if b and b > 0 else fallback


def _months_since(date_str: str) -> int:
    try:
        d = datetime.strptime(date_str[:10], "%Y-%m-%d").date()
        return max(0, (date.today() - d).days // 30)
    except Exception:
        return 0


def _get_domain_features(agg: dict, domain: str) -> dict:
    for i in agg.get(domain, {}).get("institutions", []):
        if i.get("holderStatus", {}).get("sharingAllowed"):
            return i.get("features", {})
    return {}


def run_home_loan_scoring(aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    flags: list[str] = []
    factors: list[str] = []
    degraded = set(aggregated_data.get("degraded_domains", []))

    # Applicant-declared loan parameters from the UI form
    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 240)

    # -----------------------------------------------------------------------
    # 1. Hard stops
    # -----------------------------------------------------------------------
    if "banking" in degraded:
        return _declined("banking_data_unavailable", ["banking_degraded"])

    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income    = banking_rollup.get("monthlyIncomeEstimate", 0)
    monthly_debt   = banking_rollup.get("monthlyDebtService", 0)

    # Effective income: blend the verified bank estimate with the applicant's
    # declared income when both are present. Under-declared applicants get
    # flagged and scored more conservatively (lower effective income → higher
    # DBR). Falls back to whichever single source is available.
    declared_lower_than_bank = 0 < declared_income < bank_income
    if declared_income > 0 and bank_income > 0:
        monthly_income = 0.5 * bank_income + 0.5 * declared_income
    else:
        monthly_income = declared_income if declared_income > 0 else bank_income
    dti            = _safe_div(monthly_debt, monthly_income, fallback=1.0)
    if declared_lower_than_bank:
        flags.append("declared_income_below_bank_estimate")

    # EMI estimate on requested amount
    emi            = estimate_emi(requested_amount, requested_tenure, "home_loan")
    dbr            = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)

    bureau = _get_domain_features(aggregated_data, "bureau")
    defaults = bureau.get("activeDefaults", 0)

    property_d = aggregated_data.get("propertyDetails", {})
    prop_value = property_d.get("propertyValue", 0)
    # LTV from the real request (amount asked / property value). Previously this was fixed at 0.80 (an assumed 20%
    # down payment), so the LTV hard stop below could never fire. Fall back to that assumption only when the
    # amount or the property value is missing.
    if prop_value and requested_amount > 0:
        loan_amt = requested_amount
        ltv      = _safe_div(loan_amt, prop_value)
    else:
        loan_amt = prop_value * 0.80 if prop_value else 0
        ltv      = _safe_div(loan_amt, prop_value) if prop_value else 0.0

    if dbr >= DBR_DECLINE_AT:
        extra = ["sbp_dbr_cap"] if dbr >= SBP_DBR_CAP else []
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop", *extra])
    if defaults >= HARD_STOP_DEFAULTS:
        return _declined("active_default_present", ["active_default"])
    if ltv > LTV_DECLINE_ABOVE and prop_value > 0:
        extra = ["sbp_max_ltv"] if ltv > SBP_MAX_LTV else []
        return _declined("ltv_exceeds_policy", ["ltv_too_high", *extra])

    # -----------------------------------------------------------------------
    # 2. Feature extraction
    # -----------------------------------------------------------------------
    banking_insts  = [i for i in aggregated_data.get("banking", {}).get("institutions", []) if i.get("holderStatus", {}).get("sharingAllowed")]  # consented only
    bank_f         = banking_insts[0].get("features", {}) if banking_insts else {}
    accounts       = bank_f.get("accounts", [{}])
    months_history = accounts[0].get("monthsOfHistory", 0) if accounts else 0
    current_balance= banking_rollup.get("totalBalance", 0)

    cust_profile   = bank_f.get("customerProfile") or {}
    employment_start = cust_profile.get("employmentStartDate", "")
    months_employed  = _months_since(employment_start) if employment_start else months_history
    employment_type  = cust_profile.get("employmentType", "")

    fixed_deposits = bank_f.get("fixedDeposits", [])
    fd_total       = sum(fd.get("principalAmount", 0) for fd in fixed_deposits)

    bureau_util    = bureau.get("utilizationRatio", 0)
    bureau_delinq30= bureau.get("delinquencies30d", 0)
    bureau_delinq90= bureau.get("delinquencies90d", 0)
    max_dpd        = bureau.get("maxDaysPastDue", 0)
    open_tradelines= bureau.get("openTradelines", 0)
    inquiries_90d  = bureau.get("inquiriesLast90d", 0)

    fbr            = _get_domain_features(aggregated_data, "fbr")
    fbr_declared_mo= _safe_div(fbr.get("declaredAnnualIncome", 0), 12)
    fbr_compliant  = fbr.get("filingStatus", "") == "compliant"
    income_ratio   = _safe_div(fbr_declared_mo, monthly_income)

    invest         = _get_domain_features(aggregated_data, "investment")
    portfolio_val  = invest.get("totalPortfolioValue", 0)
    liquid_share   = invest.get("liquidAssetsShare", 0)
    liquid_assets  = portfolio_val * liquid_share

    util_connections = _get_domain_features(aggregated_data, "utility").get("connections", [])
    avg_util_ontime  = (
        sum(c.get("paymentOnTimeRate12m", 0) for c in util_connections) /
        len(util_connections)
    ) if util_connections else 0.0
    util_tenure      = max((c.get("tenureMonths", 0) for c in util_connections), default=0)

    # -----------------------------------------------------------------------
    # 3. Computed ratios
    # -----------------------------------------------------------------------
    # DBR includes estimated new mortgage EMI (requested amount / tenure)
    estimated_emi    = emi if requested_amount > 0 else 0
    actual_dbr       = dbr

    # Asset coverage ratio: (savings + FD + liquid investments) / loan amount
    total_assets     = current_balance + fd_total + liquid_assets
    asset_coverage   = _safe_div(total_assets, loan_amt) if loan_amt else 0.0

    # -----------------------------------------------------------------------
    # 4. Component scores  (0.0 → 1.0)
    # -----------------------------------------------------------------------
    # DBR: 1.0 at 0%, 0.0 at 50% — strictly penalise high debt burden.
    # Driven by DBR (existing debt + requested EMI vs effective income) so the
    # requested amount, tenure, and declared income move the score.
    c_dbr = max(0.0, 1.0 - (dbr / HARD_STOP_DTI))

    # Bureau: depth, recency, utilisation, inquiry discipline
    c_bureau = (
        (1.0 - min(bureau_util, 1.0))            * 0.35 +
        (0.0 if bureau_delinq30 > 0 else 1.0)   * 0.25 +
        (0.0 if max_dpd > 0 else 1.0)            * 0.20 +
        min(1.0, open_tradelines / 6)            * 0.10 +
        (1.0 if inquiries_90d <= 2 else max(0.0, 1.0 - (inquiries_90d - 2) * 0.2)) * 0.10
    )

    # Employment: tenure + type bonus
    c_employment = min(1.0, months_employed / 120)   # full score at 10yr
    if employment_type == "salaried":
        c_employment = min(1.0, c_employment + 0.10)  # salaried bonus

    # Asset coverage: 1.0 when assets ≥ 30% of loan
    c_assets = min(1.0, asset_coverage / 0.30)

    # FBR consistency
    if not fbr_compliant:
        flags.append("fbr_non_compliant")
        c_fbr = 0.1
    elif "fbr" in degraded:
        flags.append("fbr_data_unavailable")
        c_fbr = 0.3
    elif income_ratio < FLAG_INCOME_MISMATCH_RATIO:
        flags.append("income_fbr_banking_mismatch")
        c_fbr = 0.4
    else:
        c_fbr = min(1.0, 0.6 + income_ratio * 0.4)

    # Utility: on-time rate + tenure signal
    c_utility = avg_util_ontime * 0.70 + min(1.0, util_tenure / 36) * 0.30
    if "utility" in degraded:
        c_utility = 0.4     # assume neutral if unavailable
        flags.append("recommend_manual_review_partial_data")

    # -----------------------------------------------------------------------
    # 5. Weighted score
    # -----------------------------------------------------------------------
    weighted = (
        W_DBR        * c_dbr        +
        W_BUREAU     * c_bureau     +
        W_EMPLOYMENT * c_employment +
        W_ASSETS     * c_assets     +
        W_FBR        * c_fbr        +
        W_UTILITY    * c_utility
    )
    credit_score = round(SCORE_BASE + weighted * SCORE_RANGE)

    # -----------------------------------------------------------------------
    # 6. Soft flags
    # -----------------------------------------------------------------------
    if dbr > FLAG_DTI_ELEVATED:
        flags.append("elevated_dti")
    if months_employed < FLAG_EMPLOYMENT_MIN_MONTHS:
        flags.append("short_employment_tenure")
    if bureau_delinq30 > 0:
        flags.append("recent_30d_delinquency")
    if ltv > 0.75:
        flags.append("high_ltv")
    if requested_tenure > SBP_MAX_TENOR:
        flags.append("tenure_exceeds_sbp_max")
    if asset_coverage < 0.10:
        flags.append("low_asset_coverage")
    if "investment" in degraded:
        flags.append("investment_data_unavailable")

    # -----------------------------------------------------------------------
    # 7. Explainable decision factors (human-readable)
    # -----------------------------------------------------------------------
    factors.append(f"DBR: {actual_dbr:.1%} ({'acceptable' if actual_dbr < 0.40 else 'elevated'})")
    factors.append(f"Bureau utilisation: {bureau_util:.0%} ({'good' if bureau_util < 0.35 else 'high'})")
    factors.append(f"Employment tenure: {months_employed} months ({'stable' if months_employed >= 24 else 'short'})")
    factors.append(f"Asset coverage ratio: {asset_coverage:.2f} ({'strong' if asset_coverage >= 0.20 else 'weak'})")
    if fbr_compliant:
        factors.append(f"FBR: compliant, income consistency {income_ratio:.0%}")
    if util_connections:
        factors.append(f"Utility on-time rate: {avg_util_ontime:.0%}")

    # -----------------------------------------------------------------------
    # 8. Segment + tenure
    # -----------------------------------------------------------------------
    if credit_score >= 720:
        risk_segment = "low_risk"
        recommended_tenure = "240_months"   # 20 years
    elif credit_score >= 600:
        risk_segment = "medium_risk"
        recommended_tenure = "180_months"   # 15 years
        flags.append("recommend_manual_review")
    else:
        risk_segment = "high_risk"
        recommended_tenure = None

    return {
        "hybrid_score": {
            "creditScore":                  credit_score,
            "recommendedLoanTenure":        recommended_tenure,
            "loanToValueRatio":             round(ltv, 3),
            "debtBurdenRatio":              round(dbr, 3),
            "explainableDecisionFactors":   factors,
            "riskSegment":                  risk_segment,
            "flags":                        flags,
            "_components": {
                "dbr":        round(c_dbr, 3),
                "bureau":     round(c_bureau, 3),
                "employment": round(c_employment, 3),
                "assets":     round(c_assets, 3),
                "fbr":        round(c_fbr, 3),
                "utility":    round(c_utility, 3),
            },
        },
        "reason": "model_assessment",
    }


def _declined(reason: str, flags: list) -> dict:
    return {
        "hybrid_score": {
            "creditScore":                0,
            "recommendedLoanTenure":      None,
            "loanToValueRatio":           None,
            "debtBurdenRatio":            None,
            "explainableDecisionFactors": [],
            "riskSegment":                "declined",
            "flags":                      flags,
        },
        "reason": reason,
    }
