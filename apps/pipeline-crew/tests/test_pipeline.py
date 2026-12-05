"""End-to-end tests of the CrewAI Flow through the HTTP API, against fake
platform-core / connector-stubs / AI Core (SPEC section 9: functional,
failure-injection and tamper tests)."""

from __future__ import annotations

import logging
import uuid

import pytest
from fastapi.testclient import TestClient

from app.agents.audit import InMemoryAuditStore
from app.main import create_app
from tests.conftest import INTERNAL_TOKEN, SANCTIONED_ID, FakeUpstreams, golden_request, make_settings

AUTH = {"x-internal-token": INTERNAL_TOKEN}
ALL_STEPS = ["consent", "aggregation", "validation", "compliance", "features", "routing"]


@pytest.fixture
def make_client(container_factory):
    clients: list[TestClient] = []

    async def factory(up: FakeUpstreams, **overrides):
        container = await container_factory(up, **overrides)
        client = TestClient(create_app(make_settings(**overrides), container=container))
        client.__enter__()
        clients.append(client)
        return client, container

    yield factory
    for c in clients:
        c.__exit__(None, None, None)


def run(client: TestClient, body: dict) -> dict:
    res = client.post("/internal/pipeline/run", json=body, headers=AUTH)
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
async def test_happy_path_every_product(make_client, use_case):
    up = FakeUpstreams(use_case=use_case)
    client, container = await make_client(up)
    body = golden_request(use_case)
    result = run(client, body)

    assert result["status"] == "completed", result
    assert result["riskAssessment"]["creditScore"] == 742
    assert result["reason"] == "model_assessment"
    assert [s["step"] for s in result["steps"]] == ALL_STEPS
    assert all(s["status"] == "succeeded" and s["audit_row_hash"] for s in result["steps"])
    assert result["data_quality_score"] == 1.0
    assert result["feature_schema_version"] == "pf-1.0"
    # No upstream trace -> trace id is the application id (SPEC 5.2, jump from audit row to trace)
    assert result["trace_id"] == uuid.UUID(body["application_id"]).hex
    # Banking receipts are single-use and get consumed after the fetch
    assert up.consumed_receipts and all(r.startswith("rcpt-") for r in up.consumed_receipts)
    assert up.ai_calls() == 1


async def test_audit_trail_is_ordered_pii_free_and_verifies(make_client):
    up = FakeUpstreams()
    client, _ = await make_client(up)
    body = golden_request()
    result = run(client, body)

    trail = client.get(f"/internal/pipeline/applications/{body['application_id']}/audit", headers=AUTH).json()["events"]
    assert [e["event_type"] for e in trail] == [
        "APPLICATION_RECEIVED", "CONSENT_VERIFIED", "DATA_FETCHED", "DATA_VALIDATED",
        "COMPLIANCE_SCREENED", "FEATURES_BUILT", "SCORE_ISSUED",
    ]
    assert all(e["trace_id"] == result["trace_id"] for e in trail)
    flat = str(trail)
    assert body["customer_id"] not in flat and "rcpt-" not in flat  # no PII / secrets on audit rows
    score_evt = trail[-1]["metadata"]
    assert score_evt["model_version"] == "bnpl_ml_v4" and score_evt["score"] == 742 and score_evt["explanation_hash"]

    verify = client.get("/internal/audit/verify-chain", headers=AUTH).json()
    assert verify["valid"] and verify["checked"] == len(trail) and verify["head"] == result["audit_head_hash"]


async def test_tampering_with_an_audit_row_is_detected(make_client):
    up = FakeUpstreams()
    client, container = await make_client(up)
    run(client, golden_request())
    run(client, golden_request())
    store: InMemoryAuditStore = container.audit_store  # type: ignore[assignment]
    store.rows[4]["metadata"]["dq_score"] = 0.99  # edit one historical row
    verify = client.get("/internal/audit/verify-chain", headers=AUTH).json()
    assert verify == {"valid": False, "checked": len(store.rows), "first_invalid_sequence": 5}


async def test_consent_rejection_halts_before_ai_core(make_client):
    up = FakeUpstreams(consent_status=400)
    client, _ = await make_client(up)
    result = run(client, golden_request())
    assert result["status"] == "halted"
    assert result["halt_code"] == "CONSENT_REQUIRED" and "revoked" in result["halt_message"]
    assert result["riskAssessment"] is None
    assert up.ai_calls() == 0
    assert not any(path == "/v1/fetch" for _, path in up.calls)


async def test_sanctions_hit_never_reaches_ai_core(make_client):
    up = FakeUpstreams()
    client, _ = await make_client(up)
    result = run(client, golden_request(customer_id=SANCTIONED_ID))
    assert result["status"] == "halted" and result["halt_code"] == "SANCTIONS_HIT"
    assert up.ai_calls() == 0
    trail = client.get(f"/internal/pipeline/applications/{result['application_id']}/audit", headers=AUTH).json()["events"]
    assert trail[-1]["event_type"] == "PIPELINE_HALTED" and trail[-1]["metadata"]["halt_code"] == "SANCTIONS_HIT"


async def test_source_down_mid_flow_is_retried_then_routed_to_manual_review(make_client):
    up = FakeUpstreams(down_sources={"telco:jazz"})
    client, _ = await make_client(up, source_max_retries=2)
    result = run(client, golden_request())
    assert up.fetch_attempts["telco:jazz"] == 3  # 1 try + 2 retries
    assert result["status"] == "manual_review"
    assert "SOURCE_UNAVAILABLE:telco" in result["manual_review_reasons"]
    assert result["riskAssessment"] is not None  # still scored; a human confirms


@pytest.mark.parametrize("flag,reason", [("model_out_of_distribution", "MODEL_OUT_OF_DISTRIBUTION"),
                                         ("model_low_input_coverage", "MODEL_LOW_INPUT_COVERAGE"),
                                         ("model_input_out_of_range", "MODEL_OUT_OF_DISTRIBUTION")])
async def test_model_input_diagnostics_route_to_manual_review(make_client, flag, reason):
    up = FakeUpstreams()
    up.ai_score["riskAssessment"]["flags"] = ["thin_credit_file", flag]
    client, _ = await make_client(up)
    result = run(client, golden_request())
    assert result["status"] == "manual_review"
    assert reason in result["manual_review_reasons"]
    assert result["riskAssessment"]["creditScore"] == 742  # scored; a human confirms


async def test_holder_denial_degrades_domain_without_review(make_client):
    up = FakeUpstreams(denied_sources={"telco:jazz"})
    client, _ = await make_client(up)
    result = run(client, golden_request())
    assert result["status"] == "completed"
    assert result["data_quality_score"] < 1.0


async def test_ai_core_transient_503_is_retried(make_client):
    up = FakeUpstreams(ai_statuses=[503])
    client, _ = await make_client(up)
    result = run(client, golden_request())
    assert result["status"] == "completed" and up.ai_calls() == 2


async def test_failed_application_resumes_from_completed_steps(make_client):
    up = FakeUpstreams(ai_statuses=[500])
    client, _ = await make_client(up)
    body = golden_request()
    first = run(client, body)
    assert first["status"] == "failed" and first["halt_code"] == "AI_CORE_HTTP_ERROR"
    fetches_before = sum(1 for _, p in up.calls if p == "/v1/fetch")

    second = run(client, body)  # AI Core healthy again
    assert second["status"] == "completed"
    replayed = {s["step"]: s["attempts"] for s in second["steps"]}
    assert all(replayed[s] == 0 for s in ALL_STEPS[:-1])  # replayed from the idempotency cache
    assert replayed["routing"] == 1
    assert sum(1 for _, p in up.calls if p == "/v1/fetch") == fetches_before  # no re-fetch


async def test_completed_application_is_idempotent(make_client):
    up = FakeUpstreams()
    client, _ = await make_client(up)
    body = golden_request()
    a, b = run(client, body), run(client, body)
    assert a == b and up.ai_calls() == 1


async def test_audit_store_down_fails_closed(make_client):
    class BrokenStore(InMemoryAuditStore):
        async def append(self, event):
            raise ConnectionError("db down")

    up = FakeUpstreams()
    client, container = await make_client(up)
    container.audit_agent.store = BrokenStore()
    result = run(client, golden_request())
    assert result["status"] == "failed" and result["halt_code"] == "AUDIT_WRITE_FAILED"
    assert up.ai_calls() == 0


async def test_websocket_streams_progress_until_terminal_event(make_client):
    up = FakeUpstreams()
    client, _ = await make_client(up)
    body = golden_request()
    run(client, body)
    with client.websocket_connect(f"/ws/applications/{body['application_id']}?token={INTERNAL_TOKEN}") as ws:
        events = []
        while True:
            e = ws.receive_json()
            events.append(e)
            if e["step"] == "pipeline":
                break
    assert events[-1]["status"] == "completed"
    assert {(e["step"], e["status"]) for e in events} >= {(s, "succeeded") for s in ALL_STEPS}


async def test_internal_token_is_required(make_client):
    client, _ = await make_client(FakeUpstreams())
    assert client.post("/internal/pipeline/run", json=golden_request()).status_code == 401
    assert client.post("/internal/pipeline/run", json=golden_request(), headers={"x-internal-token": "nope"}).status_code == 401


async def test_logs_are_json_with_trace_id_and_no_pii(make_client, capsys):
    up = FakeUpstreams()
    client, _ = await make_client(up)
    body = golden_request()
    result = run(client, body)
    out = capsys.readouterr().out
    assert body["customer_id"] not in out and "rcpt-" not in out
    import json

    lines = [json.loads(line) for line in out.splitlines() if line.startswith("{")]
    step_lines = [l for l in lines if l.get("msg") == "step_succeeded"]
    assert {l["step"] for l in step_lines} == set(ALL_STEPS)
    assert all(l["trace_id"] == result["trace_id"] and l["application_id"] == body["application_id"] for l in step_lines)


async def test_metrics_endpoint_exposes_pipeline_series(make_client):
    client, _ = await make_client(FakeUpstreams())
    run(client, golden_request())
    text = client.get("/metrics").text
    for series in ("gallio_pipeline_runs_total", "gallio_pipeline_step_duration_seconds", "gallio_data_quality_score", "gallio_credit_score", "gallio_audit_events_total"):
        assert series in text


async def test_agent_registry_lists_every_responsibility(make_client):
    client, _ = await make_client(FakeUpstreams())
    names = {a["name"] for a in client.get("/internal/pipeline/agents", headers=AUTH).json()}
    assert names == {
        "Orchestrator", "ConsentAgent", "AggregationAgent", "ValidationAgent", "ComplianceAgent",
        "FeatureAgent", "RoutingAgent", "AuditAgent", "NotificationAgent",
    }
