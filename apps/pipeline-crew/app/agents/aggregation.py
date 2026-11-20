"""Aggregation Agent: fetches one NormalizedFragment per data-holder connection
through connector-stubs (``POST /v1/fetch``), in parallel, with a per-source
timeout and bounded retries (SPEC 4.2).

A source that keeps failing is reported as ``timeout``/``error`` (an
infrastructure problem); a holder that answers but refuses to share is
``degraded`` (a data problem). The Orchestrator treats those differently.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Optional

import httpx
from pydantic import ValidationError

from app.agents.base import AgentError, AuditSpec, PlatformAgent, RetryPolicy, StepContext
from app.hashing import hash_payload, sha256_hex
from app.observability import metrics
from app.schemas import (
    AggregationInput,
    AggregationOutput,
    AuditEventType,
    DataHolderConnection,
    NormalizedFragment,
    SourceFetchResult,
    Step,
)

log = logging.getLogger(__name__)

FETCH_PATH = "/v1/fetch"
CONSUME_PATH = "/internal/pipeline/consent/receipts/consume"


class AggregationAgent(PlatformAgent[AggregationInput, AggregationOutput]):
    step = Step.AGGREGATION
    role = "Data Aggregator"
    goal = "Collect every consented data source quickly and report exactly which ones failed."
    backstory = "Talks to bank, wallet, bureau, tax, telco, utility, investment and e-commerce holders."

    def __init__(
        self,
        connector: httpx.AsyncClient,
        platform_core: httpx.AsyncClient,
        source_timeout_s: float,
        source_max_retries: int,
        backoff_s: float,
        platform_timeout_s: float,
    ) -> None:
        # Retries happen per source inside run(); the step itself is not retried
        # as a whole, which would re-fetch sources that already succeeded.
        super().__init__(RetryPolicy(max_retries=0))
        self.connector = connector
        self.platform_core = platform_core
        self.source_timeout_s = source_timeout_s
        self.source_max_retries = source_max_retries
        self.backoff_s = backoff_s
        self.platform_timeout_s = platform_timeout_s

    async def run(self, data: AggregationInput, ctx: StepContext) -> AggregationOutput:
        results = await asyncio.gather(*(self._fetch_source(conn, data) for conn in data.connections))

        if results and all(r.status in ("timeout", "error") for r in results):
            raise AgentError("ALL_SOURCES_UNAVAILABLE", "No data holder could be reached", retryable=False)

        await self._consume_banking_receipts(data, results)
        return AggregationOutput(sources=list(results))

    async def _fetch_source(self, conn: DataHolderConnection, data: AggregationInput) -> SourceFetchResult:
        body = {
            "correlationId": data.application_id,
            "customerId": data.customer_id,
            "domain": conn.domain,
            "institutionId": conn.institutionId,
            "useCase": data.use_case,
        }
        receipt = data.receipts.get(conn.institutionId) if conn.domain == "banking" else None
        if receipt:
            body["consentReceipt"] = receipt

        started = time.perf_counter()
        attempts = 0
        status = "error"
        http_status: Optional[int] = None
        fragment: Optional[NormalizedFragment] = None

        while attempts <= self.source_max_retries:
            attempts += 1
            try:
                res = await self.connector.post(FETCH_PATH, json=body, timeout=self.source_timeout_s)
                http_status = res.status_code
                if res.status_code == 200:
                    fragment = NormalizedFragment.model_validate(res.json())
                    status = "ok" if fragment.holderStatus.sharingAllowed and fragment.holderStatus.accountMatch else "degraded"
                    break
                if 400 <= res.status_code < 500:
                    status = "degraded"  # holder/connector refused - retrying will not help
                    break
                status = "error"
            except httpx.TimeoutException:
                status = "timeout"
            except (httpx.HTTPError, ValueError, ValidationError) as exc:
                log.warning("source_fetch_error", extra={"domain": conn.domain, "institution": conn.institutionId, "error_type": type(exc).__name__})
                status = "error"
            if attempts <= self.source_max_retries:
                metrics.STEP_RETRIES.labels(step=f"{self.step.value}:{conn.domain}").inc()
                await asyncio.sleep(self.backoff_s * attempts)

        latency_ms = (time.perf_counter() - started) * 1000
        metrics.SOURCE_REQUESTS.labels(domain=conn.domain, institution=conn.institutionId, outcome=status).inc()
        metrics.SOURCE_LATENCY.labels(domain=conn.domain, institution=conn.institutionId).observe(latency_ms / 1000)
        log.info(
            "source_fetched",
            extra={"domain": conn.domain, "institution": conn.institutionId, "outcome": status, "attempts": attempts, "latency_ms": round(latency_ms, 1)},
        )
        return SourceFetchResult(
            domain=conn.domain,
            institution_id=conn.institutionId,
            status=status,  # type: ignore[arg-type]
            http_status=http_status,
            attempts=attempts,
            latency_ms=round(latency_ms, 2),
            payload_hash=hash_payload(fragment) if fragment else None,
            fragment=fragment,
        )

    async def _consume_banking_receipts(self, data: AggregationInput, results: tuple[SourceFetchResult, ...] | list[SourceFetchResult]) -> None:
        """Receipts are single-use: mark the ones a banking holder accepted."""
        used = [
            data.receipts[r.institution_id]
            for r in results
            if r.domain == "banking" and r.status == "ok" and r.institution_id in data.receipts
        ]
        if not used:
            return
        try:
            res = await self.platform_core.post(CONSUME_PATH, json={"receipts": used}, timeout=self.platform_timeout_s)
            if res.status_code >= 300:
                log.warning("receipt_consume_failed", extra={"http_status": res.status_code})
        except httpx.HTTPError as exc:
            # Best effort: the receipt also expires on its own (15-60 min TTL).
            log.warning("receipt_consume_failed", extra={"error_type": type(exc).__name__})

    def audit(self, data: AggregationInput, output: AggregationOutput) -> AuditSpec:
        hashed = [
            {"domain": s.domain, "institution": s.institution_id, "status": s.status, "payload_hash": s.payload_hash}
            for s in sorted(output.sources, key=lambda s: (s.domain, s.institution_id))
        ]
        return AuditSpec(
            event_type=AuditEventType.DATA_FETCHED,
            hashed=hashed,
            metadata={
                "sources": len(output.sources),
                "sources_ok": sum(1 for s in output.sources if s.status == "ok"),
                "sources_failed": ",".join(f"{s.domain}:{s.institution_id}" for s in output.failed_sources) or None,
                "payload_hashes_root": sha256_hex("".join(h["payload_hash"] or "" for h in hashed)),
            },
        )

    def span_attributes(self, output: AggregationOutput) -> dict:
        return {
            "gallio.sources.total": len(output.sources),
            "gallio.sources.failed": len(output.failed_sources),
        }
