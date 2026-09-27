"""
Financial Entity Generation Engine
=====================================
Extracts and derives standardized financial entities from both:
1. Aggregated JSON payloads (runtime agent invocations)
2. Tabular dataset records (offline model training)
"""

from typing import Dict, Any, Optional
import numpy as np


def _safe_div(numerator: float, denominator: float, fallback: float = 0.0) -> float:
    return float(numerator / denominator) if denominator and denominator > 0 else fallback


def extract_runtime_entities(aggregated_data: Dict[str, Any], use_case: str) -> Dict[str, float]:
    """
    Derive standardized financial entities from a runtime aggregated_data payload.
    """
    loan_ctx = aggregated_data.get("loanContext") or {}
    declared_income = float(loan_ctx.get("declaredMonthlyIncomePKR") or 0.0)
    requested_amount = float(loan_ctx.get("requestedAmountPKR") or 0.0)
    requested_tenure = float(loan_ctx.get("requestedTenureMonths") or 12.0)

    # 1. Banking domain extraction
    banking_rollup = aggregated_data.get("banking", {}).get("rollup", {})
    bank_income = float(banking_rollup.get("monthlyIncomeEstimate") or 0.0)
    monthly_debt = float(banking_rollup.get("monthlyDebtService") or 0.0)
    total_balance = float(banking_rollup.get("totalBalance") or 0.0)

    banking_insts = aggregated_data.get("banking", {}).get("institutions", [])
    bank_f = banking_insts[0].get("features", {}) if banking_insts else {}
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

    # EMI calculation on requested amount
    emi = _safe_div(requested_amount, requested_tenure) if requested_amount > 0 else 0.0

    # 2. Bureau domain extraction
    bureau_insts = aggregated_data.get("bureau", {}).get("institutions", [])
    bureau = bureau_insts[0].get("features", {}) if bureau_insts else {}
    bureau_score = float(bureau.get("score") or 0.0)
    utilization_ratio = float(bureau.get("utilizationRatio") or 0.0)
    delinq_30 = float(bureau.get("delinquencies30d") or 0.0)
    delinq_90 = float(bureau.get("delinquencies90d") or 0.0)
    active_defaults = float(bureau.get("activeDefaults") or 0.0)
    total_outstanding = float(bureau.get("totalOutstanding") or monthly_debt * 36.0)

    # 3. Wallet domain extraction
    wallet_rollup = aggregated_data.get("wallet", {}).get("rollup", {})
    wallet_inflow = float(wallet_rollup.get("totalAvgMonthlyInflow") or 0.0)
    wallet_outflow = float(wallet_rollup.get("totalAvgMonthlyOutflow") or 0.0)
    wallet_net = wallet_inflow - wallet_outflow

    # 4. Telco & Utility domain extraction
    telco_insts = aggregated_data.get("telco", {}).get("institutions", [])
    telco = telco_insts[0].get("features", {}) if telco_insts else {}
    telco_tenure = float(telco.get("tenureMonths") or 0.0)
    telco_ontime = float(telco.get("billPaymentOnTimeRate12m") or 0.90)

    util_insts = aggregated_data.get("utility", {}).get("institutions", [])
    util_conn = util_insts[0].get("features", {}).get("connections", []) if util_insts else []
    util_ontime = (
        sum(float(c.get("paymentOnTimeRate12m") or 0.0) for c in util_conn) / len(util_conn)
    ) if util_conn else 0.90

    # 5. Asset / Collateral (Car / Home / Investment)
    vehicle = aggregated_data.get("vehicleDetails") or {}
    vehicle_price = float(vehicle.get("vehiclePrice") or 0.0)
    vehicle_down = float(vehicle.get("downPaymentAmount") or 0.0)

    property_d = aggregated_data.get("propertyDetails") or {}
    property_value = float(property_d.get("propertyValue") or 0.0)

    invest_insts = aggregated_data.get("investment", {}).get("institutions", [])
    invest = invest_insts[0].get("features", {}) if invest_insts else {}
    portfolio_val = float(invest.get("totalPortfolioValue") or 0.0)

    fin = aggregated_data.get("applicantFinancials") or {}
    equity = float(fin.get("shareholderEquity") or 0.0)
    liabilities = float(fin.get("totalLiabilities") or 0.0)
    revenue = float(fin.get("totalRevenue") or 0.0)
    net_profit = float(fin.get("netProfit") or 0.0)
    op_cashflow = float(fin.get("operatingCashFlow") or 0.0)

    # -----------------------------------------------------------------------
    # Entity Derivations
    # -----------------------------------------------------------------------
    # Explicit DBR: (monthly_debt + emi) / monthly_income
    dbr = _safe_div(monthly_debt + emi, monthly_income)
    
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
        home_loan_amt = property_value * 0.80  # standard 80% LTV estimate
        home_ltv = _safe_div(home_loan_amt, property_value)

    # Asset Coverage
    total_liquid_assets = total_balance + portfolio_val
    asset_coverage = _safe_div(total_liquid_assets, requested_amount) if requested_amount > 0 else 0.0

    # SME Financial Ratios
    de_ratio = _safe_div(liabilities, equity, fallback=0.0) if equity > 0 else 2.5
    profit_margin = _safe_div(net_profit, revenue, fallback=0.0) if revenue > 0 else 0.10

    # Payment Success Rate (blended from telco & utility on-time rates)
    payment_success_rate = (telco_ontime + util_ontime) / 2.0

    # Cash flow stability proxy (net surplus ratio)
    net_monthly_surplus = (monthly_income - monthly_debt) + wallet_net
    cash_flow_stability = min(1.0, max(0.0, _safe_div(net_monthly_surplus, monthly_income)))

    return {
        "monthly_income": monthly_income,
        "yearly_income": yearly_income,
        "monthly_debt_obligations": monthly_debt + emi,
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
