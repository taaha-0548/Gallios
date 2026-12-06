"""
Financial Entity Generation Engine
=====================================
Extracts and derives standardized financial entities (the model itself only uses the unit-free ones in app.ml.features) from both:
1. Aggregated JSON payloads (runtime agent invocations)
2. Tabular dataset records (offline model training)
"""

from typing import Dict, Any, Optional, List
import numpy as np
from app.config.emi import estimate_emi


def _safe_div(numerator: float, denominator: float, fallback: float = 0.0) -> float:
    return float(numerator / denominator) if denominator and denominator > 0 else fallback


def _get_consented_institution_features(aggregated_data: Dict[str, Any], domain: str) -> Dict[str, Any]:
    """
    Filter institutions to enforce privacy/consent boundaries.
    Only features from institutions where holderStatus.sharingAllowed is True are extracted.
    """
    insts = aggregated_data.get(domain, {}).get("institutions", [])
    for inst in insts:
        holder_status = inst.get("holderStatus", {})
        if holder_status.get("sharingAllowed") is True:
            return inst.get("features", {})
    return {}


def _all_consented_features(aggregated_data: Dict[str, Any], domain: str) -> List[Dict[str, Any]]:
    """Features of EVERY institution in the domain whose holder allows sharing (never the ones that do not)."""
    insts = aggregated_data.get(domain, {}).get("institutions", [])
    return [inst.get("features", {}) for inst in insts if inst.get("holderStatus", {}).get("sharingAllowed") is True]


def _worst(features: List[Dict[str, Any]], keys: tuple, pick) -> float:
    """The most conservative value of a bureau field across the consenting bureaus (pick = max or min)."""
    values = [float(f.get(k) or 0.0) for f in features for k in keys if f.get(k) is not None]
    return float(pick(values)) if values else 0.0


def extract_runtime_entities(aggregated_data: Dict[str, Any], use_case: str) -> Dict[str, float]:
    """
    Derive standardized financial entities from a runtime aggregated_data payload.
    Preserves holderStatus.sharingAllowed consent filtering on all domains.
    """
    loan_ctx = aggregated_data.get("loanContext") or {}
    declared_income = float(loan_ctx.get("declaredMonthlyIncomePKR") or 0.0)
    requested_amount = float(loan_ctx.get("requestedAmountPKR") or 0.0)
    requested_tenure = float(loan_ctx.get("requestedTenureMonths") or 12.0)

    # 1. Banking domain extraction (consented features)
    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income = float(banking_rollup.get("monthlyIncomeEstimate") or 0.0)
    monthly_debt = float(banking_rollup.get("monthlyDebtService") or 0.0)
    total_balance = float(banking_rollup.get("totalBalance") or 0.0)

    bank_f = _get_consented_institution_features(aggregated_data, "banking")
    accounts = bank_f.get("accounts", [{}])
    banking_months = float(accounts[0].get("monthsOfHistory") or 0.0) if accounts else 0.0
    avg_monthly_inflow = float(accounts[0].get("avgMonthlyInflow") or 0.0) if accounts else 0.0
    avg_monthly_outflow = float(accounts[0].get("avgMonthlyOutflow") or 0.0) if accounts else 0.0

    # Monthly Income: blend verified bank estimate with declared income when present
    if declared_income > 0 and bank_income > 0:
        monthly_income = 0.5 * bank_income + 0.5 * declared_income
    elif declared_income > 0:
        monthly_income = declared_income
    elif bank_income > 0:
        monthly_income = bank_income
    elif avg_monthly_inflow > 0:
        monthly_income = avg_monthly_inflow
    else:
        monthly_income = 50000.0  # nominal default

    yearly_income = monthly_income * 12.0

    # EMI calculation on requested loan amount
    emi = estimate_emi(requested_amount, requested_tenure, use_case)

    # 2. Bureau domain extraction (consented features)
    # With several consenting bureaus, take the most conservative reading of each field.
    bureaus = _all_consented_features(aggregated_data, "bureau")
    bureau_score = _worst(bureaus, ("score", "bureauScore"), min)
    utilization_ratio = _worst(bureaus, ("utilizationRatio",), max)
    delinq_30 = _worst(bureaus, ("delinquencies30d",), max)
    delinq_90 = _worst(bureaus, ("delinquencies90d",), max)
    active_defaults = _worst(bureaus, ("activeDefaults",), max)
    total_outstanding = _worst(bureaus, ("totalOutstanding",), max) or (monthly_debt * 36.0)

    # 3. Wallet domain extraction (consented features)
    wallet_f = _get_consented_institution_features(aggregated_data, "wallet")
    wallets_list = wallet_f.get("wallets", [])
    if wallets_list:
        wallet_inflow = sum(float(w.get("avgMonthlyInflow") or 0.0) for w in wallets_list)
        wallet_outflow = sum(float(w.get("avgMonthlyOutflow") or 0.0) for w in wallets_list)
    else:
        wallet_rollup = aggregated_data.get("wallet", {}).get("rollup", {})
        wallet_inflow = float(wallet_rollup.get("totalAvgMonthlyInflow") or 0.0)
        wallet_outflow = float(wallet_rollup.get("totalAvgMonthlyOutflow") or 0.0)
    wallet_net = wallet_inflow - wallet_outflow

    # 4. Telco & Utility domain extraction (consented features)
    telco = _get_consented_institution_features(aggregated_data, "telco")
    telco_conns = telco.get("connections", [{}])
    telco_tenure = float(telco_conns[0].get("tenureMonths") or telco.get("tenureMonths") or 0.0) if telco_conns else 0.0
    telco_ontime = float(telco_conns[0].get("billPaymentOnTimeRate12m") or telco.get("billPaymentOnTimeRate12m") or 0.90) if telco_conns else 0.90

    util_f = _get_consented_institution_features(aggregated_data, "utility")
    util_conn = util_f.get("connections", [])
    util_ontime = (
        sum(float(c.get("paymentOnTimeRate12m") or 0.0) for c in util_conn) / len(util_conn)
    ) if util_conn else 0.90

    # 5. Asset / Collateral (Car / Home / Investment)
    vehicle = aggregated_data.get("vehicleDetails") or loan_ctx
    vehicle_price = float(vehicle.get("vehiclePricePKR") or vehicle.get("vehicle_price") or vehicle.get("vehiclePrice") or 0.0)
    vehicle_down = float(vehicle.get("downPaymentPKR") or vehicle.get("down_payment") or vehicle.get("downPaymentAmount") or 0.0)

    property_d = aggregated_data.get("propertyDetails") or loan_ctx
    property_value = float(property_d.get("propertyValuePKR") or property_d.get("property_value") or property_d.get("propertyValue") or 0.0)

    invest = _get_consented_institution_features(aggregated_data, "investment")
    portfolio_val = float(invest.get("totalPortfolioValue") or 0.0)

    fin = aggregated_data.get("applicantFinancials") or {}
    equity = float(fin.get("shareholderEquity") or 0.0)
    liabilities = float(fin.get("totalLiabilities") or 0.0)
    revenue = float(fin.get("totalRevenue") or fin.get("annual_revenue") or 0.0)
    net_profit = float(fin.get("netProfit") or 0.0)

    # -----------------------------------------------------------------------
    # Entity Derivations
    # -----------------------------------------------------------------------
    # Explicit DBR: (monthly_debt + emi) / monthly_income
    monthly_debt_obligations = monthly_debt + emi
    dbr = _safe_div(monthly_debt_obligations, monthly_income)

    # Explicit DTI: total_outstanding_debt / yearly_income
    total_debt = total_outstanding if total_outstanding > 0 else (monthly_debt * 36.0)
    dti = _safe_div(total_debt, yearly_income)

    # LTV Derivations (Only where collateral value actually exists)
    car_ltv = 0.0
    if use_case == "car_loan" and vehicle_price > 0:
        car_loan_amt = max(0.0, vehicle_price - vehicle_down)
        car_ltv = _safe_div(car_loan_amt, vehicle_price)

    home_ltv = 0.0
    if use_case == "home_loan" and property_value > 0:
        home_loan_amt = max(0.0, property_value - float(loan_ctx.get("downPaymentPKR") or 0.0))
        if home_loan_amt == 0:
            home_loan_amt = property_value * 0.80  # fallback standard 80% LTV
        home_ltv = _safe_div(home_loan_amt, property_value)

    # Asset Coverage
    total_liquid_assets = total_balance + portfolio_val
    asset_coverage = _safe_div(total_liquid_assets, requested_amount) if requested_amount > 0 else 0.0

    # SME Financial Ratios
    de_ratio = _safe_div(liabilities, equity, fallback=0.0) if equity > 0 else 2.5
    profit_margin = _safe_div(net_profit, revenue, fallback=0.0) if revenue > 0 else 0.10

    # Payment Success Rate (blended from consented telco & utility on-time rates)
    tx_errors = float(aggregated_data.get("tx_errors") or 0.0)
    tx_count = float(aggregated_data.get("tx_count") or 0.0)
    if tx_count > 0:
        payment_success_rate = 1.0 - (tx_errors / tx_count)
    else:
        payment_success_rate = (telco_ontime + util_ontime) / 2.0

    # Cash flow stability proxy
    net_monthly_surplus = (monthly_income - monthly_debt) + wallet_net
    cash_flow_stability = min(1.0, max(0.0, _safe_div(net_monthly_surplus, monthly_income)))

    return {
        "monthly_income": monthly_income,
        "yearly_income": yearly_income,
        "monthly_debt_obligations": monthly_debt_obligations,
        "total_debt": total_debt,
        "dbr": dbr,
        "dti": dti,
        "credit_utilization": utilization_ratio,
        "payment_success_rate": payment_success_rate,
        "delinquencies_30d": delinq_30,
        "delinquencies_90d": delinq_90,
        "active_defaults": active_defaults,
        "credit_history_length": max(banking_months, telco_tenure),
        "car_ltv": car_ltv,
        "home_ltv": home_ltv,
        "asset_coverage": asset_coverage,
        "de_ratio": de_ratio,
        "profit_margin": profit_margin,
        "cash_flow_stability": cash_flow_stability,
        "liquidity_buffer": total_balance,
        "bureau_score": bureau_score,
    }
