"""Consent Agent: confirms an active, in-scope, unexpired consent and returns the
short-lived AccessReceipts that the banking holders require (SPEC 4.2).

The consent ledger stays owned by platform-core (Postgres ``consents`` /
``access_receipts``). This agent calls its internal, token-protected endpoint
so there is exactly one implementation of the consent rules.
"""

from __future__ import annotations

import logging
from typing import Optional

import httpx

from app.agents.base import AgentError, AuditSpec, PlatformAgent, RetryPolicy, StepContext
from app.hashing import hash_payload, sha256_hex
from app.schemas import AuditEventType, ConsentInput, ConsentOutput, Step

log = logging.getLogger(__name__)

VERIFY_PATH = "/internal/pipeline/consent/verify"


class ConsentAgent(PlatformAgent[ConsentInput, ConsentOutput]):
    step = Step.CONSENT
    role = "Consent Officer"
    goal = "Allow data access only under an active, in-scope, unexpired customer consent."
    backstory = (
        "Guards the customer's data-sharing permissions. Blocks the pipeline the moment "
        "a consent is missing, revoked, expired or out of scope."
    )

    def __init__(self, client: httpx.AsyncClient, timeout_s: float, retry: Optional[RetryPolicy] = None) -> None:
        super().__init__(retry)
        self.client = client
        self.timeout_s = timeout_s

    async def run(self, data: ConsentInput, ctx: StepContext) -> ConsentOutput:
        if not any(c.domain == "banking" for c in data.connections):
            # Only banking holders are consent-gated in this PoC (platform-core rule).
            return ConsentOutput(granted=True)

        body = {
            "correlationId": data.application_id,
            "customerId": data.customer_id,
            "connections": [c.model_dump() for c in data.connections],
            "consents": [c.model_dump() for c in data.consents],
        }
        try:
            res = await self.client.post(VERIFY_PATH, json=body, timeout=self.timeout_s)
        except httpx.TimeoutException as exc:
            raise AgentError("CONSENT_SERVICE_TIMEOUT", "Consent verification timed out", retryable=True) from exc
        except httpx.HTTPError as exc:
            raise AgentError("CONSENT_SERVICE_UNAVAILABLE", f"Consent service unreachable: {type(exc).__name__}", retryable=True) from exc

        if res.status_code in (400, 403, 404, 409):
            code, message = _error_fields(res)
            return ConsentOutput(granted=False, rejection_code=code or "CONSENT_REQUIRED", rejection_message=message)
        if res.status_code == 401:
            raise AgentError("CONSENT_SERVICE_AUTH", "pipeline-crew is not authorised to call platform-core (check PIPELINE_INTERNAL_TOKEN)")
        if res.status_code >= 500:
            raise AgentError("CONSENT_SERVICE_ERROR", f"Consent service returned HTTP {res.status_code}", retryable=True)

        payload = res.json()
        receipts = {r["institutionId"]: r["receipt"] for r in payload.get("receipts", []) if r.get("receipt")}
        return ConsentOutput(
            granted=True,
            receipts=receipts,
            receipt_hashes={inst: sha256_hex(tok) for inst, tok in receipts.items()},
        )

    def audit(self, data: ConsentInput, output: ConsentOutput) -> AuditSpec:
        hashed = {
            "consents": sorted((c.institutionId, c.consentId) for c in data.consents),
            "receipt_hashes": output.receipt_hashes,
            "granted": output.granted,
            "rejection_code": output.rejection_code,
        }
        return AuditSpec(
            event_type=AuditEventType.CONSENT_VERIFIED if output.granted else AuditEventType.CONSENT_REJECTED,
            hashed=hashed,
            metadata={
                "consent_hash": hash_payload(hashed),
                "institutions": ",".join(sorted(output.receipt_hashes)) or None,
                "rejection_code": output.rejection_code,
            },
        )

    def span_attributes(self, output: ConsentOutput) -> dict:
        return {"gallio.consent.granted": output.granted, "gallio.consent.receipts": len(output.receipt_hashes)}


def _error_fields(res: httpx.Response) -> tuple[Optional[str], Optional[str]]:
    try:
        body = res.json()
    except ValueError:
        return None, None
    err = body.get("error", body) if isinstance(body, dict) else {}
    message = err.get("message")
    if isinstance(message, list):
        message = "; ".join(str(m) for m in message)
    return err.get("code"), message
