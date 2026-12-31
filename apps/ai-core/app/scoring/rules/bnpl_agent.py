"""
BNPL Credit Scoring Agent
=========================
Domains:  banking, wallet, bureau, telco
Output:   creditScore (300-900), recommendedCreditLimit, riskSegment, flags

Scoring model: weighted additive on top of a 500-point base.
Each component is normalised to a 0-1 contribution then multiplied
by its weight.  Hard stops bypass the model entirely.

Score → segment thresholds:
  ≥ 700  →  low_risk      (recommend credit limit)
  560-699 → medium_risk   (reduced limit, manual flag)
  < 560  →  high_risk     (decline or minimal limit)
  hard-stop → declined / 0
"""

from typing import Dict, Any
from app.config.emi import estimate_emi
from app.config.sbp_limits import SBP_LIMITS


# ---------------------------------------------------------------------------
# Weights  (must sum to 1.0)
# ---------------------------------------------------------------------------
W_DTI         = 0.30   # debt-to-income ratio          (banking)
W_BUREAU      = 0.25   # bureau delinquency/utilisation (bureau)
W_CASHFLOW    = 0.20   # net cash-flow surplus ratio    (banking + wallet)
W_TELCO       = 0.10   # telco tenure + bill discipline (telco)
W_HISTORY     = 0.10   # months of banking history      (banking)
W_SALARY      = 0.05   # salary detected flag           (banking)

SCORE_BASE    = 500
SCORE_RANGE   = 400    # so max achievable = 900

# Hard-stop thresholds
HARD_STOP_DTI           = 0.65
HARD_STOP_DELINQ_90     = 1
HARD_STOP_ACTIVE_DEFAULT= 1

# Soft-flag thresholds
FLAG_DTI_HIGH           = 0.45
FLAG_UTIL_HIGH          = 0.65
FLAG_DELINQ_30          = 1
FLAG_LOW_TELCO_TENURE   = 6     # months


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

    # Applicant-declared loan parameters from the UI form
    loan_ctx               = aggregated_data.get("loanContext") or {}
    declared_income        = loan_ctx.get("declaredMonthlyIncomePKR", 0)
    requested_amount       = loan_ctx.get("requestedAmountPKR", 0)
    requested_tenure       = loan_ctx.get("requestedTenureMonths", 12)

    # -----------------------------------------------------------------------
    # 1. Hard stops — return immediately, no scoring
    # -----------------------------------------------------------------------
    if "banking" in degraded:
        return _declined("banking_data_unavailable", ["banking_degraded"])

    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income    = banking_rollup.get("monthlyIncomeEstimate", 0)
    monthly_debt   = banking_rollup.get("monthlyDebtService", 0)

    # Effective income: blend the verified bank estimate with the applicant's
    # declared income when both are present. A declaration below the bank
    # estimate is a consistency signal — it lowers effective income (higher
    # DBR, more conservative score) without discarding the verified data, and
    # a declaration above the bank estimate raises it. Falls back to whichever
    # single source is available.
    declared_lower_than_bank = 0 < declared_income < bank_income
    if declared_income > 0 and bank_income > 0:
        monthly_income = 0.5 * bank_income + 0.5 * declared_income
    else:
        monthly_income = declared_income if declared_income > 0 else bank_income
    dti            = _safe_div(monthly_debt, monthly_income, fallback=1.0)
    if declared_lower_than_bank:
        flags.append("declared_income_below_bank_estimate")

    # Estimated monthly installment on the requested amount (flat-rate approx)
    emi            = estimate_emi(requested_amount, requested_tenure, "bnpl")
    # DBR: total debt service (existing + new requested EMI) vs effective income.
    # Drives both the hard stop and the affordability score component — so the
    # requested amount, tenure, and declared income directly move the score.
    dbr            = _safe_div(monthly_debt + emi, monthly_income, fallback=0.0)

    bureau = _get_bureau(aggregated_data)
    delinq_90      = bureau.get("delinquencies90d", 0)
    active_defaults= bureau.get("activeDefaults", 0)

    if dbr >= HARD_STOP_DTI:
        return _declined("dbr_exceeds_hard_limit", ["high_dti_hard_stop"])
    if delinq_90 >= HARD_STOP_DELINQ_90:
        return _declined("bureau_90d_delinquency", ["delinquency_90d"])
    if active_defaults >= HARD_STOP_ACTIVE_DEFAULT:
        return _declined("active_default_present", ["active_default"])

    # -----------------------------------------------------------------------
    # 2. Extract features
    # -----------------------------------------------------------------------
    banking_insts  = [i for i in aggregated_data.get("banking", {}).get("institutions", []) if i.get("holderStatus", {}).get("sharingAllowed")]  # consented only
    bank_f         = banking_insts[0].get("features", {}) if banking_insts else {}
    salary_detected= bank_f.get("salaryDetected", False)
    months_history = bank_f.get("accounts", [{}])[0].get("monthsOfHistory", 0) if bank_f.get("accounts") else 0
    total_balance  = banking_rollup.get("totalBalance", 0)

    wallet_rollup  = aggregated_data.get("wallet", {}).get("rollup", {})
    wallet_inflow  = wallet_rollup.get("totalAvgMonthlyInflow", 0)
    wallet_outflow = wallet_rollup.get("totalAvgMonthlyOutflow", 0)
    wallet_net     = wallet_inflow - wallet_outflow

    bureau_score   = bureau.get("score", 0)            # 0 if not provided
    utilization    = bureau.get("utilizationRatio", 0)
    delinq_30      = bureau.get("delinquencies30d", 0)
    thin_file      = bureau.get("thinFile", False)

    telco          = _get_telco(aggregated_data)
    telco_tenure   = telco.get("tenureMonths", 0)
    telco_ontime   = telco.get("billPaymentOnTimeRate12m", 0)

    # -----------------------------------------------------------------------
    # 3. Component scores  (each 0.0 → 1.0)
    # -----------------------------------------------------------------------

    # DTI component: 1.0 at DTI=0, 0.0 at DTI=0.65.
    # Now driven by DBR (existing debt + requested EMI vs income) so the
    # applicant's requested amount, tenure, and declared income move the score.
    c_dti = max(0.0, 1.0 - (dbr / HARD_STOP_DTI))

    # Bureau component: blend of utilisation, delinquency absence, thin-file
    c_bureau = (
        (1.0 - min(utilization, 1.0)) * 0.50 +
        (0.0 if delinq_30 > 0 else 1.0)   * 0.35 +
        (0.0 if thin_file  else 1.0)       * 0.15
    )
    # Boost if bureau has a native score (normalise 300-900 range)
    if bureau_score > 0:
        c_bureau = (c_bureau + _safe_div(bureau_score - 300, 600)) / 2

    # Cash-flow surplus component
    # Combined banking + wallet net inflow vs income. Denominator uses the
    # effective income (bank estimate or declared), so a higher declared income
    # improves the surplus ratio even when the bank data is unchanged.
    combined_surplus = (monthly_income - monthly_debt) + wallet_net
    c_cashflow = min(1.0, max(0.0, _safe_div(combined_surplus, monthly_income)))

    # Telco component: tenure (max 48 mo) + bill on-time rate
    c_telco = (min(telco_tenure, 48) / 48) * 0.50 + telco_ontime * 0.50

    # Banking history component (max 36 months gives full score)
    c_history = min(1.0, months_history / 36)

    # Salary detected component
    c_salary = 1.0 if salary_detected else 0.0

    # -----------------------------------------------------------------------
    # 4. Weighted score
    # -----------------------------------------------------------------------
    weighted = (
        W_DTI      * c_dti      +
        W_BUREAU   * c_bureau   +
        W_CASHFLOW * c_cashflow +
        W_TELCO    * c_telco    +
        W_HISTORY  * c_history  +
        W_SALARY   * c_salary
    )
    credit_score = round(SCORE_BASE + weighted * SCORE_RANGE)

    # -----------------------------------------------------------------------
    # 5. Soft flags
    # -----------------------------------------------------------------------
    if dbr > FLAG_DTI_HIGH:
        flags.append("high_dti")
    if utilization > FLAG_UTIL_HIGH:
        flags.append("high_bureau_utilization")
    if delinq_30 >= FLAG_DELINQ_30:
        flags.append("recent_30d_delinquency")
    if thin_file:
        flags.append("thin_credit_file")
    if not salary_detected:
        flags.append("no_salary_credit_detected")
    if telco_tenure < FLAG_LOW_TELCO_TENURE:
        flags.append("low_telco_tenure")
    if "bureau" in degraded:
        flags.append("bureau_data_unavailable")
    if "telco" in degraded:
        flags.append("telco_data_unavailable")
    if "wallet" in degraded:
        flags.append("wallet_data_unavailable")
    # SBP consumer-financing ceilings (bank-offered BNPL is unsecured consumer credit): flags, not declines, because the
    # Rs 3M clean limit is an aggregate across all banks and the applicant's other clean exposure is not in the payload
    if requested_amount > SBP_LIMITS["consumer"]["clean_limit_pkr"]:
        flags.append("amount_exceeds_sbp_clean_consumer_limit")
    if requested_tenure > SBP_LIMITS["consumer"]["personal_loan_max_tenor_months"]:
        flags.append("tenure_exceeds_sbp_max")

    # -----------------------------------------------------------------------
    # 6. Segment + credit limit
    # -----------------------------------------------------------------------
    if credit_score >= 700:
        risk_segment = "low_risk"
        # Limit = ~15% of monthly income, adjusted by DBR head-room
        dbr_headroom = max(0.0, 0.40 - dbr)       # spare capacity before 40% DBR
        base_limit   = monthly_income * 0.15
        recommended_limit = round(base_limit * (1 + dbr_headroom * 2) / 1000) * 1000
    elif credit_score >= 560:
        risk_segment = "medium_risk"
        recommended_limit = round(monthly_income * 0.07 / 1000) * 1000
    else:
        risk_segment = "high_risk"
        recommended_limit = None

    return {
        "hybrid_score": {
            "creditScore":            credit_score,
            "recommendedCreditLimit": recommended_limit,
            "debtBurdenRatio":        round(dbr, 3),
            "riskSegment":            risk_segment,
            "flags":                  flags,
            "_components": {          # debug — shows individual contributions
                "dti":       round(c_dti, 3),
                "bureau":    round(c_bureau, 3),
                "cashflow":  round(c_cashflow, 3),
                "telco":     round(c_telco, 3),
                "history":   round(c_history, 3),
                "salary":    round(c_salary, 3),
            },
        },
        "reason": "model_assessment",
    }


def _declined(reason: str, flags: list) -> dict:
    return {
        "hybrid_score": {
            "creditScore":            0,
            "recommendedCreditLimit": None,
            "riskSegment":            "declined",
            "flags":                  flags,
        },
        "reason": reason,
    }
