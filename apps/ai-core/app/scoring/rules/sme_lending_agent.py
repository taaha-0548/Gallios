"""
SME Lending Scoring Agent
==========================
Domains:  banking, bureau, fbr, ecommerce, utility
Chapter 12A passthrough: applicantFinancials
Output:   smeCreditScore (300-900), businessHealthScore (0-100),
          riskSegment, flags

Business credit is fundamentally different from consumer credit.
Two parallel scores are computed:

  smeCreditScore  — traditional credit risk (repayment likelihood)
  businessHealthScore — operational health (cash flow, growth, stability)

Final riskSegment is driven by the lower of the two normalised scores.

smeCreditScore weights:
  DBR / cash-flow DTI   30%   (can the business service the debt?)
  Bureau (director)     20%   (personal guarantee quality)
  FBR tax compliance    20%   (regulatory risk + income corroboration)
  D/E ratio             15%   (balance sheet leverage)
  Utility continuity     5%   (operational premises stability)
  Banking tenure        10%   (longevity + track record)

businessHealthScore weights:
  Net profit margin     25%
  Operating cash flow   20%
  Revenue growth proxy  15%   (GMV vs declared turnover consistency)
  AR overdue            15%   (receivables health)
  Ecommerce performance 15%
  Working capital ratio 10%

Hard stops:
  banking degraded                → declined
  bureau.activeDefaults ≥ 1       → declined
  FBR non-compliant               → declined (tax compliance mandatory for SME)
  D/E ratio > 3.0                 → declined (over-leveraged)
  operatingCashFlow < 0           → declined (business losing cash)

Segment thresholds (based on combined score):
  ≥ 700 → low_risk
  560-699 → medium_risk
  < 560 → high_risk
"""

from typing import Dict, Any
from app.config.emi import estimate_emi
from app.config.sbp_limits import SBP_LIMITS

W_DBR        = 0.30
W_BUREAU     = 0.20
W_FBR        = 0.20
W_DE_RATIO   = 0.15
W_BANKING_AGE= 0.10
W_UTILITY    = 0.05

WH_MARGIN    = 0.25
WH_OCF       = 0.20
WH_REVENUE   = 0.15
WH_AR        = 0.15
WH_ECOMM     = 0.15
WH_WC        = 0.10

SCORE_BASE  = 500
SCORE_RANGE = 400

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

    # Applicant-declared loan parameters from the UI form
    loan_ctx          = aggregated_data.get("loanContext") or {}
    declared_income   = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount  = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure  = loan_ctx.get("requestedTenureMonths", 60)

    # -----------------------------------------------------------------------
    # 1. Hard stops
    # -----------------------------------------------------------------------
    if "banking" in degraded:
        return _declined("banking_data_unavailable", ["missing_critical_domain"])

    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    monthly_inflow = banking_rollup.get("monthlyDebtService", 0)   # re-used as debt proxy
    banking_insts  = [i for i in aggregated_data.get("banking", {}).get("institutions", []) if i.get("holderStatus", {}).get("sharingAllowed")]  # consented only
    bank_f         = banking_insts[0].get("features", {}) if banking_insts else {}
    accounts       = bank_f.get("accounts", [{}])
    avg_monthly_inflow  = accounts[0].get("avgMonthlyInflow", 0) if accounts else 0
    avg_monthly_outflow = accounts[0].get("avgMonthlyOutflow", 0) if accounts else 0
    banking_months      = accounts[0].get("monthsOfHistory", 0) if accounts else 0
    monthly_debt_service= banking_rollup.get("monthlyDebtService", 0)

    # EMI estimate on requested amount; blend verified bank inflow with declared
    # income when both are present (under-declared → higher DBR, conservative).
    # Falls back to whichever single source is available.
    emi            = estimate_emi(requested_amount, requested_tenure, "sme_lending")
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
    revenue     = fin.get("totalRevenue", 0)
    net_profit  = fin.get("netProfit", 0)
    op_cashflow = fin.get("operatingCashFlow", 0)
    curr_assets = fin.get("currentAssets", 0)
    curr_liab   = fin.get("currentLiabilities", 0)

    if fin and op_cashflow < 0:
        return _declined("negative_operating_cash_flow", ["negative_operating_cashflow"])

    if equity > 0:
        de_ratio = _safe_div(liabilities, equity)
        if de_ratio > HARD_STOP_DE_RATIO:
            return _declined("debt_to_equity_exceeds_threshold", ["high_de_ratio"])
    else:
        de_ratio = 99.0   # no equity → treat as maximum leverage

    # -----------------------------------------------------------------------
    # 2. Feature extraction
    # -----------------------------------------------------------------------
    bureau_util   = bureau.get("utilizationRatio", 0)
    bureau_delinq = bureau.get("maxDaysPastDue", 0)

    fbr_declared_annual = fbr.get("declaredAnnualIncome", 0)
    fbr_taxable_sales   = fbr.get("annualTaxableSales", 0)
    banking_annual      = avg_monthly_inflow * 12

    ecomm = _get_domain_features(aggregated_data, "ecommerce")
    gmv_90d          = ecomm.get("gmvLast90d", 0)
    refund_rate      = ecomm.get("refundRate", 0)
    payment_success  = ecomm.get("paymentSuccessRate", 0)

    util_conn    = _get_domain_features(aggregated_data, "utility").get("connections", [])
    util_ontime  = (
        sum(c.get("paymentOnTimeRate12m", 0) for c in util_conn) / len(util_conn)
    ) if util_conn else 0.0

    ar = fin.get("arAging", {}) if fin else {}
    total_ar     = sum(ar.values()) if ar else 0
    overdue_ar   = ar.get("days60", 0) + ar.get("days90Plus", 0)
    ar_overdue_rate = _safe_div(overdue_ar, total_ar)

    # -----------------------------------------------------------------------
    # 3. SME Credit Score components  (0.0 → 1.0)
    # -----------------------------------------------------------------------
    # Business DBR: existing debt + requested EMI vs effective inflow.
    # Uses the loanContext-driven DBR (which includes declared income and the
    # requested amount/tenure), so the sliders move the score.
    c_dbr   = max(0.0, 1.0 - (dbr / 0.60))   # hard cap at 60% for business

    # Bureau (director guarantee)
    c_bureau = (
        (1.0 - min(bureau_util, 1.0))          * 0.50 +
        (0.0 if bureau_delinq > 0 else 1.0)    * 0.50
    )

    # FBR: consistency between FBR turnover and banking inflows
    if "fbr" in degraded:
        c_fbr = 0.4
        flags.append("fbr_data_unavailable")
    else:
        turnover_ratio = _safe_div(fbr_taxable_sales, banking_annual)
        # Ideal ratio 0.7–1.3; penalise large gaps (tax under-reporting risk)
        consistency = 1.0 - min(1.0, abs(1.0 - turnover_ratio) * 0.5)
        c_fbr = 0.5 * consistency + 0.5  # FBR compliant already confirmed above

    # D/E ratio: 1.0 at 0.0 leverage, 0.0 at 3.0
    c_de = max(0.0, 1.0 - (de_ratio / HARD_STOP_DE_RATIO)) if fin else 0.5

    # Banking age / track record
    c_banking_age = min(1.0, banking_months / 84)   # full score at 7 years

    # Utility continuity
    c_utility = util_ontime if util_conn else 0.5
    if "utility" in degraded:
        c_utility = 0.5

    weighted_credit = (
        W_DBR         * c_dbr         +
        W_BUREAU      * c_bureau      +
        W_FBR         * c_fbr         +
        W_DE_RATIO    * c_de          +
        W_BANKING_AGE * c_banking_age +
        W_UTILITY     * c_utility
    )
    sme_credit_score = round(SCORE_BASE + weighted_credit * SCORE_RANGE)

    # -----------------------------------------------------------------------
    # 4. Business Health Score components  (0.0 → 1.0)
    # -----------------------------------------------------------------------
    # Net profit margin
    net_margin    = _safe_div(net_profit, revenue)
    c_margin      = min(1.0, max(0.0, net_margin / 0.15))   # 15% margin = full score

    # Operating cash flow adequacy vs debt service
    ocf_coverage  = _safe_div(op_cashflow, monthly_debt_service * 12)
    c_ocf         = min(1.0, max(0.0, ocf_coverage / 1.5))  # 1.5x coverage = full score

    # Revenue consistency: FBR taxable sales vs banking inflows
    rev_consistency = _safe_div(fbr_taxable_sales, banking_annual)
    c_revenue     = min(1.0, rev_consistency) if not "fbr" in degraded else 0.5

    # AR overdue health
    c_ar          = max(0.0, 1.0 - ar_overdue_rate * 2)     # 50% overdue → 0

    # Ecommerce performance
    if "ecommerce" in degraded or gmv_90d == 0:
        c_ecomm = 0.5
        flags.append("ecommerce_data_unavailable")
    else:
        gmv_annualised = gmv_90d * 4
        gmv_vs_revenue = _safe_div(gmv_annualised, revenue)
        c_ecomm = (
            min(1.0, gmv_vs_revenue)       * 0.40 +
            (1.0 - refund_rate * 5)        * 0.30 +   # 20% refund → 0
            payment_success                * 0.30
        )
        c_ecomm = max(0.0, c_ecomm)

    # Working capital ratio: current assets / current liabilities
    wc_ratio      = _safe_div(curr_assets, curr_liab) if fin else 1.0
    c_wc          = min(1.0, max(0.0, (wc_ratio - 1.0) / 1.0))  # 2.0 WCR = full score

    weighted_health = (
        WH_MARGIN   * c_margin   +
        WH_OCF      * c_ocf      +
        WH_REVENUE  * c_revenue  +
        WH_AR       * c_ar       +
        WH_ECOMM    * c_ecomm    +
        WH_WC       * c_wc
    )
    business_health_score = round(weighted_health * 100)

    # -----------------------------------------------------------------------
    # 5. Soft flags
    # -----------------------------------------------------------------------
    if dbr > 0.40:
        flags.append("elevated_business_debt_burden")
    if net_margin < 0.03:
        flags.append("low_net_profit_margin")
    if ar_overdue_rate > 0.20:
        flags.append("high_ar_overdue_concentration")
    if de_ratio > 1.5:
        flags.append("high_debt_to_equity")
    if bureau_util > 0.55:
        flags.append("high_director_bureau_utilization")
    if banking_months < 24:
        flags.append("short_business_banking_history")
    # SBP SME Prudential Regulations: clean (personal-guarantee only) exposure is capped at PKR 50M, and per-party
    # exposure at PKR 100M (micro/small) or 500M (medium). Security and enterprise size are not in the payload,
    # so these are review flags for the lender, not declines.
    if requested_amount > SBP_LIMITS["sme"]["clean_exposure_cap_pkr"]:
        flags.append("amount_exceeds_sbp_sme_clean_cap")
    if requested_amount > SBP_LIMITS["sme"]["per_party_limit_medium_pkr"]:
        flags.append("amount_exceeds_sbp_sme_per_party_limit")
    elif requested_amount > SBP_LIMITS["sme"]["per_party_limit_small_pkr"]:
        flags.append("amount_exceeds_sbp_small_enterprise_limit")

    # -----------------------------------------------------------------------
    # 6. Combined segment — driven by the weaker of the two scores
    # -----------------------------------------------------------------------
    # Normalise businessHealthScore onto 300-900 scale for comparison
    health_as_score = 300 + business_health_score * 6
    combined = min(sme_credit_score, health_as_score)

    if combined >= 700:
        risk_segment = "low_risk"
    elif combined >= 560:
        risk_segment = "medium_risk"
    else:
        risk_segment = "high_risk"

    return {
        "hybrid_score": {
            "creditScore":          sme_credit_score,   # same key as every other agent, so audit logs never record null
            "smeCreditScore":       sme_credit_score,
            "businessHealthScore":  business_health_score,
            "debtBurdenRatio":      round(dbr, 3),
            "riskSegment":          risk_segment,
            "flags":                flags,
            "_components": {
                "credit": {
                    "dbr":        round(c_dbr, 3),
                    "bureau":     round(c_bureau, 3),
                    "fbr":        round(c_fbr, 3),
                    "de_ratio":   round(c_de, 3),
                    "banking_age":round(c_banking_age, 3),
                    "utility":    round(c_utility, 3),
                },
                "health": {
                    "margin":   round(c_margin, 3),
                    "ocf":      round(c_ocf, 3),
                    "revenue":  round(c_revenue, 3),
                    "ar":       round(c_ar, 3),
                    "ecomm":    round(c_ecomm, 3),
                    "wc":       round(c_wc, 3),
                },
            },
        },
        "reason": "model_assessment",
    }


def _declined(reason: str, flags: list) -> dict:
    return {
        "hybrid_score": {
            "smeCreditScore":      0,
            "businessHealthScore": 0,
            "debtBurdenRatio":     None,
            "riskSegment":         "declined",
            "flags":               flags,
        },
        "reason": reason,
    }
