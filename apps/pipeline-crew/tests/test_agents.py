"""Unit tests for the deterministic agents (no network)."""

from __future__ import annotations

from datetime import date

import pytest

from app.agents.base import StepContext
from app.agents.compliance import ComplianceAgent, CompliancePolicy
from app.agents.feature import build_features
from app.agents.validation import ValidationAgent, _to_iso_date
from app.config import settings
from app.hashing import canonical_json, hash_payload
from app.schemas import (
    ApplicationData,
    ComplianceInput,
    LoanContext,
    NormalizedFragment,
    SourceFetchResult,
    ValidationInput,
    VehicleDetails,
)
from app.stores import VelocityTracker
from tests.conftest import SANCTIONED_ID, golden_fragments, golden_request, load_golden

CTX = StepContext(application_id="a1000000-0000-4000-8000-000000000001", use_case="bnpl", trace_id=None)


def sources_for(use_case: str) -> list[SourceFetchResult]:
    return [
        SourceFetchResult(domain=d, institution_id=i, status="ok", fragment=NormalizedFragment.model_validate(f))
        for (d, i), f in golden_fragments(use_case).items()
    ]


async def validate(use_case: str, sources=None, customer_id: str | None = None):
    golden = load_golden(use_case)["aggregatedData"]
    app_data = ApplicationData.model_validate(golden_request(use_case)["application_data"])
    return await ValidationAgent().run(
        ValidationInput(
            application_id=CTX.application_id,
            use_case=use_case,
            customer_id=customer_id or golden["subjectContext"]["customerId"],
            application_data=app_data,
            sources=sources if sources is not None else sources_for(use_case),
        ),
        CTX,
    )


# -- hashing -----------------------------------------------------------------


def test_canonical_json_is_order_and_float_stable():
    assert canonical_json({"b": 1.0, "a": [2.50, {"z": 1, "y": 0.1}]}) == '{"a":[2.5,{"y":0.1,"z":1}],"b":1}'
    assert hash_payload({"x": 1, "y": 2}) == hash_payload({"y": 2.0, "x": 1.0})


# -- validation --------------------------------------------------------------


@pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
async def test_validation_rebuilds_platform_core_payload_d(use_case):
    """Parity with platform-core AggregationService: same domains, institutions and rollups."""
    out = await validate(use_case)
    golden = load_golden(use_case)["aggregatedData"]
    payload = out.aggregated_data.to_ai_core_payload()
    assert payload["degraded_domains"] == golden["degraded_domains"]
    assert payload["subjectContext"] == golden["subjectContext"]
    for domain in out.dq_report.required_domains:
        assert [i["institutionId"] for i in payload[domain]["institutions"]] == [i["institutionId"] for i in golden[domain]["institutions"]]
        # platform-core only computes banking/wallet rollups; the hand-written
        # fixtures carry a subset of those keys (and invented ones elsewhere).
        if domain in ("banking", "wallet") and "rollup" in golden[domain]:
            for key, value in golden[domain]["rollup"].items():
                assert payload[domain]["rollup"][key] == pytest.approx(value), (domain, key)
    assert payload["banking"]["rollup"]["institutionCount"] == len(golden["banking"]["institutions"])
    assert out.dq_report.score == 1.0
    assert out.dq_report.missing_domains == []


async def test_validation_flags_duplicates_missing_domains_and_normalises():
    srcs = sources_for("bnpl")
    usd_wallet = srcs[1].model_copy(deep=True)
    usd_wallet.fragment.features["currency"] = "USD"
    usd_wallet.fragment.features["wallets"][0]["avgBalance"] = 100
    srcs[1] = usd_wallet
    srcs.append(srcs[0])  # duplicate banking source
    srcs = [s for s in srcs if s.domain != "telco"]  # telco missing
    out = await validate("bnpl", srcs)

    codes = {i.code for i in out.dq_report.issues}
    assert "DUPLICATE_SOURCE" in codes and "MISSING_REQUIRED_DOMAIN" in codes
    assert out.dq_report.missing_domains == ["telco"]
    assert out.aggregated_data.degraded_domains == ["telco"]
    wallet = out.aggregated_data.domain("wallet").institutions
    usd = next(w for w in wallet if w.institutionId == usd_wallet.institution_id)
    assert usd.features["currency"] == "PKR" and usd.features["originalCurrency"] == "USD"
    assert usd.features["wallets"][0]["avgBalance"] == pytest.approx(27800)
    assert out.dq_report.score < 1.0


def test_date_normalisation():
    assert _to_iso_date("15/03/2022") == "2022-03-15"
    assert _to_iso_date("2022/03/15") == "2022-03-15"
    assert _to_iso_date("2022-03-15") == "2022-03-15"
    assert _to_iso_date("not a date") is None


# -- features ----------------------------------------------------------------


async def test_feature_vector_for_bnpl_golden():
    out = await validate("bnpl")
    fv = build_features(out.aggregated_data, today=date(2026, 11, 17))
    loan = out.aggregated_data.loanContext
    rollup = out.aggregated_data.domain("banking").rollup
    expected_income = 0.5 * rollup["monthlyIncomeEstimate"] + 0.5 * loan.declaredMonthlyIncomePKR
    assert fv.monthly_income == pytest.approx(expected_income)
    assert fv.dti == pytest.approx(rollup["monthlyDebtService"] / expected_income, abs=1e-4)
    emi = loan.requestedAmountPKR / loan.requestedTenureMonths
    assert fv.dbr_with_new_emi == pytest.approx((rollup["monthlyDebtService"] + emi) / expected_income, abs=1e-4)
    assert 0 <= fv.income_stability <= 1
    assert fv.credit_utilization is not None and fv.telco_tenure_months is not None
    assert fv.available_domains == 4


async def test_feature_ltv_for_car_loan():
    out = await validate("car_loan")
    agg = out.aggregated_data.model_copy(
        update={"vehicleDetails": VehicleDetails(vehiclePrice=4_500_000, downPaymentAmount=900_000, make="Toyota")}
    )
    fv = build_features(agg)
    assert fv.loan_to_value == pytest.approx(agg.loanContext.requestedAmountPKR / 4_500_000, abs=1e-4)


# -- compliance --------------------------------------------------------------


def compliance_agent() -> ComplianceAgent:
    return ComplianceAgent(CompliancePolicy.load(settings.compliance_policy_path), VelocityTracker(), "k", dq_review_threshold=0.6)


async def screen(agent: ComplianceAgent, use_case="bnpl", customer_id=None, loan=None, application_id=None):
    v = await validate(use_case, customer_id=customer_id)
    app_data = ApplicationData(loanContext=loan or v.aggregated_data.loanContext)
    return await agent.run(
        ComplianceInput(
            application_id=application_id or CTX.application_id,
            use_case=use_case,
            customer_id=customer_id or v.aggregated_data.subjectContext.customerId,
            application_data=app_data,
            aggregated_data=v.aggregated_data,
            dq_report=v.dq_report,
        ),
        CTX,
    )


async def test_compliance_clear_for_golden_applicant():
    out = await screen(compliance_agent())
    assert out.decision == "clear", out.flags


async def test_compliance_sanctions_hit_is_hard_stop():
    out = await screen(compliance_agent(), customer_id=SANCTIONED_ID)
    assert out.decision == "hard_stop" and out.hard_stop_code == "SANCTIONS_HIT"


async def test_compliance_policy_limit_is_hard_stop():
    loan = LoanContext(requestedAmountPKR=9_000_000, declaredMonthlyIncomePKR=300000, requestedTenureMonths=12)
    out = await screen(compliance_agent(), loan=loan)
    assert out.decision == "hard_stop" and out.hard_stop_code == "POLICY_LIMIT_EXCEEDED"


async def test_compliance_velocity_counts_distinct_applications_only():
    agent = compliance_agent()
    for i in range(5):
        assert (await screen(agent, application_id=f"a100000{i}-0000-4000-8000-000000000001")).decision == "clear"
    # Re-screening an already-counted application (idempotent retry) must not trip the limit.
    assert (await screen(agent, application_id="a1000004-0000-4000-8000-000000000001")).decision == "clear"
    out = await screen(agent, application_id="a1000009-0000-4000-8000-000000000001")
    assert out.decision == "review" and out.flags[0].code == "APPLICATION_VELOCITY"
