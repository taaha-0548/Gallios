from __future__ import annotations

import json
import os
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")
# OTel SDK stays enabled so spans and trace ids are real; settings.otel_enabled=False skips the exporter.
os.environ.setdefault("LOG_FORMAT", "json")

import httpx
import pytest

from app.config import Settings
from app.container import Container, build_container

REPO_ROOT = Path(__file__).resolve().parents[3]
FIXTURES = REPO_ROOT / "packages" / "fixtures" / "aggregated"
INTERNAL_TOKEN = "test-internal-token"
SANCTIONED_ID = "99999-9999999-9"

DOMAINS = ("banking", "wallet", "bureau", "telco", "fbr", "utility", "investment", "ecommerce")


def load_golden(use_case: str) -> dict[str, Any]:
    return json.loads((FIXTURES / f"{use_case}_golden.json").read_text(encoding="utf-8"))


def golden_fragments(use_case: str) -> dict[tuple[str, str], dict[str, Any]]:
    """Golden aggregatedData -> one NormalizedFragment per (domain, institution)."""
    agg = load_golden(use_case)["aggregatedData"]
    out: dict[tuple[str, str], dict[str, Any]] = {}
    for d in DOMAINS:
        for inst in (agg.get(d) or {}).get("institutions", []):
            out[(d, inst["institutionId"])] = {
                "schemaVersion": 1,
                "domain": d,
                "institutionId": inst["institutionId"],
                "fetchedAt": "2026-08-03T10:00:00Z",
                "holderStatus": inst["holderStatus"],
                "features": inst["features"],
            }
    return out


def golden_request(use_case: str = "bnpl", customer_id: Optional[str] = None, **overrides: Any) -> dict[str, Any]:
    agg = load_golden(use_case)["aggregatedData"]
    connections = [{"domain": d, "institutionId": i["institutionId"]} for d in DOMAINS for i in (agg.get(d) or {}).get("institutions", [])]
    body: dict[str, Any] = {
        "application_id": str(uuid.uuid4()),
        "use_case": use_case,
        "customer_id": customer_id or agg["subjectContext"]["customerId"],
        "connections": connections,
        "consents": [{"consentId": "cns-1", "institutionId": c["institutionId"]} for c in connections if c["domain"] == "banking"],
        "application_data": {
            "loanContext": agg.get("loanContext") or {"requestedAmountPKR": 500000, "declaredMonthlyIncomePKR": 300000, "requestedTenureMonths": 12},
            **{k: agg[k] for k in ("vehicleDetails", "propertyDetails", "applicantFinancials") if agg.get(k)},
        },
    }
    body.update(overrides)
    return body


AI_SCORE = {
    "riskAssessment": {"creditScore": 742, "defaultProbability": 0.031, "riskSegment": "low_risk", "flags": ["thin_credit_file"]},
    "explanation": "Low risk profile with stable income.",
    "reason": "model_assessment",
}


@dataclass
class FakeUpstreams:
    """Programmable platform-core + connector-stubs + AI Core."""

    use_case: str = "bnpl"
    consent_status: int = 200
    consent_error: dict[str, Any] = field(default_factory=lambda: {"error": {"code": "CONSENT_REQUIRED", "message": "Consent for 'hbl' is revoked, not granted"}})
    down_sources: set[str] = field(default_factory=set)  # "domain:institution" -> timeout
    denied_sources: set[str] = field(default_factory=set)  # holder answers sharingAllowed=false
    ai_statuses: list[int] = field(default_factory=list)  # consumed per call; empty -> 200
    calls: list[tuple[str, str]] = field(default_factory=list)
    consumed_receipts: list[str] = field(default_factory=list)
    headers_seen: list[dict[str, str]] = field(default_factory=list)
    fetch_attempts: dict[str, int] = field(default_factory=dict)
    ai_score: dict[str, Any] = field(default_factory=lambda: json.loads(json.dumps(AI_SCORE)))
    models: dict[str, Any] = field(
        default_factory=lambda: {
            "registry_version": 1,
            "models": [
                {"use_case": uc, "model_id": f"{uc}-logreg", "model_variant": f"{uc}_v1", "algorithm": "logistic_regression",
                 "file": f"{uc}_model.joblib", "artifact_sha256": f"{i:064x}", "training_data_sha256": "d" * 64,
                 "metrics": {"test_roc_auc": 0.63}, "intact": True}
                for i, uc in enumerate(["bnpl", "car_loan", "home_loan", "sme_lending"], start=1)
            ],
        }
    )

    federated: dict[str, Any] = field(
        default_factory=lambda: {
            "registry_version": 1,
            "models": [
                {"task": "car_loan", "use_case": "car_loan", "algorithm": "federated_hist_gbdt", "secure_aggregation": True,
                 "clients": 8, "rounds": 120, "rounds_merkle_root": "a" * 64, "round_chain_verified": True,
                 "artifact_sha256": "b" * 64, "training_data_sha256": "c" * 64, "test_roc_auc": 0.61},
            ],
        }
    )

    def __post_init__(self) -> None:
        self.fragments = golden_fragments(self.use_case)

    def ai_calls(self) -> int:
        return sum(1 for host, path in self.calls if path == "/internal/score")

    def handler(self, request: httpx.Request) -> httpx.Response:
        host, path = request.url.host, request.url.path
        self.calls.append((host, path))
        self.headers_seen.append(dict(request.headers))
        body = json.loads(request.content or b"{}")

        if path == "/internal/pipeline/consent/verify":
            if request.headers.get("x-internal-token") != INTERNAL_TOKEN:
                return httpx.Response(401)
            if self.consent_status != 200:
                return httpx.Response(self.consent_status, json=self.consent_error)
            receipts = [{"institutionId": c["institutionId"], "receipt": f"rcpt-{c['institutionId']}"} for c in body["connections"] if c["domain"] == "banking"]
            return httpx.Response(200, json={"receipts": receipts})
        if path == "/internal/pipeline/consent/receipts/consume":
            self.consumed_receipts.extend(body["receipts"])
            return httpx.Response(204)
        if path == "/v1/fetch":
            key = f"{body['domain']}:{body['institutionId']}"
            self.fetch_attempts[key] = self.fetch_attempts.get(key, 0) + 1
            if key in self.down_sources:
                raise httpx.ReadTimeout("simulated holder timeout", request=request)
            if body["domain"] == "banking" and not body.get("consentReceipt"):
                return httpx.Response(403, json={"error": "consent receipt required"})
            frag = dict(self.fragments[(body["domain"], body["institutionId"])])
            if key in self.denied_sources:
                frag["holderStatus"] = {"accountMatch": True, "sharingAllowed": False, "denialReason": "revoked"}
            return httpx.Response(200, json=frag)
        if path == "/models":
            return httpx.Response(200, json=self.models)
        if path == "/federated":
            return httpx.Response(200, json=self.federated)
        if path == "/internal/score":
            status = self.ai_statuses.pop(0) if self.ai_statuses else 200
            if status != 200:
                return httpx.Response(status, json={"detail": "AI Core scoring failed"})
            assert body["use_case"] == self.use_case
            assert "aggregatedData" in body and body["aggregatedData"]["correlationId"] == body["correlationId"]
            return httpx.Response(200, json=self.ai_score)
        return httpx.Response(404)


def make_settings(**overrides: Any) -> Settings:
    base = dict(
        internal_token=INTERNAL_TOKEN,
        retry_backoff_s=0.0,
        source_timeout_s=0.5,
        audit_db_dsn="",
        audit_pseudonym_key="test-pseudonym-key",
        otel_enabled=False,
        log_format="json",
        model_registry_sync=False,
    )
    base.update(overrides)
    return Settings(**base)


@pytest.fixture
def upstreams() -> FakeUpstreams:
    return FakeUpstreams()


@pytest.fixture
def container_factory() -> Callable[..., Any]:
    created: list[Container] = []

    async def factory(up: FakeUpstreams, ledger_client: Any = None, **settings_overrides: Any) -> Container:
        c = await build_container(
            make_settings(**settings_overrides), transport=httpx.MockTransport(up.handler), ledger_client=ledger_client
        )
        created.append(c)
        return c

    yield factory
