"""Feature Agent: builds the platform's affordability feature vector - DTI, DBR,
utilisation, cash-flow, income stability, savings buffer, LTV (SPEC 4.2).

AI Core keeps its own model features (``app/ml/entity_engine.py``); this vector
is the platform's auditable, versioned view used for screening, the
``FEATURES_BUILT`` audit event and feature-drift monitoring.
Bump ``FEATURE_SCHEMA_VERSION`` whenever a definition changes.
"""

from __future__ import annotations

import statistics
from datetime import date, datetime
from typing import Any, Iterable, Optional

from app.agents.base import AuditSpec, PlatformAgent, StepContext
from app.hashing import hash_payload
from app.observability import metrics
from app.schemas import AggregatedData, AuditEventType, FeatureInput, FeatureOutput, FeatureVector, Step

FEATURE_SCHEMA_VERSION = "pf-1.0"

# Features exported as Prometheus histograms for drift panels (bounded set).
_DRIFT_FEATURES = ("dti", "dbr_with_new_emi", "credit_utilization", "net_cash_flow_ratio", "income_stability", "loan_to_value")


class FeatureAgent(PlatformAgent[FeatureInput, FeatureOutput]):
    step = Step.FEATURES
    role = "Feature Engineer"
    goal = "Turn validated data into a reproducible, versioned affordability feature vector."
    backstory = "Owns the definitions of DTI, DBR, utilisation, cash-flow and stability metrics."

    async def run(self, data: FeatureInput, ctx: StepContext) -> FeatureOutput:
        fv = build_features(data.aggregated_data)
        for name in _DRIFT_FEATURES:
            value = getattr(fv, name)
            if value is not None:
                metrics.FEATURE_VALUE.labels(use_case=data.use_case, feature=name).observe(value)
        return FeatureOutput(schema_version=FEATURE_SCHEMA_VERSION, features=fv, feature_hash=hash_payload(fv))

    def audit(self, data: FeatureInput, output: FeatureOutput) -> AuditSpec:
        return AuditSpec(
            event_type=AuditEventType.FEATURES_BUILT,
            hashed={"schema_version": output.schema_version, "features": output.features},
            metadata={"feature_vector_hash": output.feature_hash, "feature_schema_version": output.schema_version},
        )

    def span_attributes(self, output: FeatureOutput) -> dict:
        return {"gallio.features.schema_version": output.schema_version, "gallio.features.dbr": output.features.dbr_with_new_emi}


# ---------------------------------------------------------------------------


def _f(v: Any) -> float:
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def _div(a: float, b: float) -> Optional[float]:
    return round(a / b, 4) if b else None


def _features(agg: AggregatedData, domain: str) -> list[dict[str, Any]]:
    d = agg.domain(domain)
    return [i.features for i in d.institutions if i.holderStatus.sharingAllowed] if d else []


def _months_since(raw: Any, today: date) -> Optional[float]:
    if not isinstance(raw, str) or len(raw) < 7:
        return None
    try:
        start = datetime.strptime(raw[:10], "%Y-%m-%d").date() if len(raw) >= 10 else datetime.strptime(raw[:7], "%Y-%m").date()
    except ValueError:
        return None
    return max(0.0, (today - start).days / 30.44)


def _cv(series: Iterable[Any]) -> Optional[float]:
    vals = [_f(v) for v in series if v is not None]
    if len(vals) < 3:
        return None
    mean = statistics.fmean(vals)
    return round(statistics.pstdev(vals) / mean, 4) if mean else None


def build_features(agg: AggregatedData, today: Optional[date] = None) -> FeatureVector:
    today = today or date.today()
    banking = _features(agg, "banking")
    bureau = _features(agg, "bureau")
    wallet = _features(agg, "wallet")
    telco = _features(agg, "telco")

    rollup = (agg.domain("banking").rollup or {}) if agg.domain("banking") else {}
    bank_income = _f(rollup.get("monthlyIncomeEstimate"))
    debt = _f(rollup.get("monthlyDebtService"))

    loan = agg.loanContext
    declared = loan.declaredMonthlyIncomePKR if loan else 0.0
    # Same blend AI Core's scoring agents use, so screening and scoring agree.
    income = 0.5 * bank_income + 0.5 * declared if bank_income > 0 and declared > 0 else (declared or bank_income)
    emi = (loan.requestedAmountPKR / loan.requestedTenureMonths) if loan and loan.requestedTenureMonths else 0.0

    accounts = [a for f in banking for a in (f.get("accounts") or [])]
    wallets = [w for f in wallet for w in (f.get("wallets") or [])]
    cards = [c for f in banking for c in (f.get("cards") or [])]

    # Utilisation: bureau figure when present, else revolving cards.
    utilisation: Optional[float] = None
    bureau_util = [_f(b["utilizationRatio"]) for b in bureau if b.get("utilizationRatio") is not None]
    if bureau_util:
        utilisation = round(max(bureau_util), 4)
    elif cards:
        utilisation = _div(sum(_f(c.get("outstandingBalance")) for c in cards), sum(_f(c.get("creditLimit")) for c in cards))

    inflow = sum(_f(a.get("avgMonthlyInflow")) for a in accounts) + sum(_f(w.get("avgMonthlyInflow")) for w in wallets)
    outflow = sum(_f(a.get("avgMonthlyOutflow")) for a in accounts) + sum(_f(w.get("avgMonthlyOutflow")) for w in wallets)
    net_ratio = _div(inflow - outflow, inflow)

    series = [v for f in banking for v in (f.get("monthlyInflows") or [])]
    volatility = _cv(series)

    # Income stability in [0,1]: salary signal + history depth + employment/business tenure.
    salary = 1.0 if any(f.get("salaryDetected") for f in banking) or any(a.get("accountType") == "salary" for a in accounts) else 0.0
    history = max((_f(a.get("monthsOfHistory")) for a in accounts), default=0.0)
    tenure_dates = [
        (f.get("customerProfile") or {}).get("employmentStartDate") or (f.get("businessProfile") or {}).get("incorporationDate")
        for f in banking
    ]
    tenure = max((m for m in (_months_since(d, today) for d in tenure_dates) if m is not None), default=None)
    stability: Optional[float] = None
    if accounts:
        stability = round(0.4 * salary + 0.3 * min(1.0, history / 24) + 0.3 * (min(1.0, tenure / 36) if tenure is not None else 0.5), 4)

    balance = _f(rollup.get("totalBalance"))
    monthly_spend = outflow or debt
    buffer = _div(balance, monthly_spend)

    ltv: Optional[float] = None
    if agg.vehicleDetails and agg.vehicleDetails.vehiclePrice:
        financed = loan.requestedAmountPKR if loan else agg.vehicleDetails.vehiclePrice - agg.vehicleDetails.downPaymentAmount
        ltv = _div(financed, agg.vehicleDetails.vehiclePrice)
    elif agg.propertyDetails and agg.propertyDetails.propertyValue and loan:
        ltv = _div(loan.requestedAmountPKR, agg.propertyDetails.propertyValue)

    p2p = [_f(w.get("p2pShare")) for w in wallets if w.get("p2pShare") is not None]

    def _int_max(rows: list[dict[str, Any]], key: str) -> Optional[int]:
        vals = [int(_f(r.get(key))) for r in rows if r.get(key) is not None]
        return max(vals) if vals else None

    return FeatureVector(
        monthly_income=round(income, 2),
        declared_income=round(declared, 2),
        bank_income_estimate=round(bank_income, 2),
        monthly_debt_service=round(debt, 2),
        requested_emi=round(emi, 2),
        dti=_div(debt, income) or 0.0,
        dbr_with_new_emi=_div(debt + emi, income) or 0.0,
        credit_utilization=utilisation,
        net_cash_flow_ratio=net_ratio,
        cash_flow_volatility=volatility,
        income_stability=stability,
        savings_buffer_months=buffer,
        loan_to_value=ltv,
        wallet_p2p_share=round(max(p2p), 4) if p2p else None,
        bureau_delinquencies_30d=_int_max(bureau, "delinquencies30d"),
        bureau_delinquencies_90d=_int_max(bureau, "delinquencies90d"),
        telco_tenure_months=_int_max(telco, "tenureMonths"),
        available_domains=sum(1 for d in ("banking", "wallet", "bureau", "telco", "fbr", "utility", "investment", "ecommerce") if agg.domain(d)),
    )
