"""StepRunner: the Orchestrator's wrapper around every agent call.

For each step it guarantees, in order:
1. idempotency - a step that already succeeded for this application_id
   returns its stored output instead of running again (SPEC 4.4);
2. an OTel span ``agent.<step>`` with low-cardinality attributes;
3. retries for ``retryable`` AgentErrors, with linear backoff;
4. Prometheus step latency / retry / failure metrics;
5. an audit event in the hash chain (fail-closed: no audit, no decision);
6. a notification to the UI (started / retrying / succeeded / failed).
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any, Optional, TypeVar

from opentelemetry.trace import Status, StatusCode
from pydantic import BaseModel

from app.agents.audit import AuditAgent
from app.agents.base import AgentError, AuditSpec, PlatformAgent, StepContext
from app.agents.notification import NotificationAgent
from app.hashing import hash_payload
from app.observability import metrics
from app.observability.logging import bind
from app.observability.tracing import get_tracer
from app.schemas import AuditEvent, AuditEventType, AuditReceipt, PipelineEvent, Step, StepRecord, StepStatus
from app.stores import TTLCache

log = logging.getLogger(__name__)
O = TypeVar("O", bound=BaseModel)


class StepFailed(Exception):
    def __init__(self, step: Step, code: str, message: str) -> None:
        super().__init__(message)
        self.step = step
        self.code = code


class StepRunner:
    def __init__(self, audit: AuditAgent, notifier: NotificationAgent, idempotency: TTLCache[Any], audit_fail_closed: bool = True) -> None:
        self.audit_agent = audit
        self.notifier = notifier
        self.idempotency = idempotency
        self.audit_fail_closed = audit_fail_closed
        self.tracer = get_tracer()

    async def execute(self, agent: PlatformAgent[Any, O], data: BaseModel, ctx: StepContext, records: list[StepRecord]) -> O:
        step = agent.step
        key = (ctx.application_id, step.value)
        cached = self.idempotency.get(key)
        if cached is not None:
            log.info("step_replayed", extra={"step": step.value})
            records.append(StepRecord(step=step, status=StepStatus.SUCCEEDED, attempts=0))
            return cached

        await self.notify(ctx, step.value, StepStatus.STARTED.value)
        started = time.perf_counter()
        attempt = 0
        while True:
            attempt += 1
            with bind(step=step.value), self.tracer.start_as_current_span(
                f"agent.{step.value}",
                attributes={
                    "gallio.application_id": ctx.application_id,
                    "gallio.use_case": ctx.use_case,
                    "gallio.step": step.value,
                    "gallio.agent": agent.name,
                    "gallio.attempt": attempt,
                },
            ) as span:
                try:
                    output = await agent.run(data, ctx)
                except Exception as exc:  # noqa: BLE001 - every failure is classified below
                    err = exc if isinstance(exc, AgentError) else AgentError("INTERNAL_ERROR", f"{type(exc).__name__}: {exc}")
                    span.record_exception(exc)
                    span.set_status(Status(StatusCode.ERROR, err.code))
                    span.set_attribute("gallio.error_code", err.code)
                    if err.retryable and attempt <= agent.retry.max_retries:
                        metrics.STEP_RETRIES.labels(step=step.value).inc()
                        log.warning("step_retry", extra={"attempt": attempt, "error_code": err.code})
                        await self.notify(ctx, step.value, StepStatus.RETRYING.value, detail=err.code)
                        await asyncio.sleep(agent.retry.backoff_s * attempt)
                        continue
                    latency_ms = (time.perf_counter() - started) * 1000
                    metrics.STEP_FAILURES.labels(step=step.value, error_type=err.code).inc()
                    metrics.STEP_DURATION.labels(step=step.value, use_case=ctx.use_case, status="failed").observe(latency_ms / 1000)
                    log.error("step_failed", extra={"attempts": attempt, "error_code": err.code, "latency_ms": round(latency_ms, 1)})
                    records.append(StepRecord(step=step, status=StepStatus.FAILED, attempts=attempt, latency_ms=round(latency_ms, 2), error=err.code))
                    await self.notify(ctx, step.value, StepStatus.FAILED.value, latency_ms=latency_ms, detail=err.code)
                    raise StepFailed(step, err.code, str(err)) from exc

                latency_ms = (time.perf_counter() - started) * 1000
                span.set_attributes({k: v for k, v in agent.span_attributes(output).items() if v is not None})
                spec = agent.audit(data, output)
                receipt = await self.record(ctx, step.value, spec) if spec else None
                metrics.STEP_DURATION.labels(step=step.value, use_case=ctx.use_case, status="succeeded").observe(latency_ms / 1000)
                log.info("step_succeeded", extra={"attempts": attempt, "latency_ms": round(latency_ms, 1)})

            self.idempotency.put(key, output)
            records.append(
                StepRecord(
                    step=step,
                    status=StepStatus.SUCCEEDED,
                    attempts=attempt,
                    latency_ms=round(latency_ms, 2),
                    audit_row_hash=receipt.row_hash if receipt else None,
                )
            )
            await self.notify(ctx, step.value, StepStatus.SUCCEEDED.value, latency_ms=latency_ms)
            return output

    async def record(self, ctx: StepContext, step: str, spec: AuditSpec) -> Optional[AuditReceipt]:
        event = AuditEvent(
            application_id=ctx.application_id,
            trace_id=ctx.trace_id,
            step=step,
            event_type=spec.event_type,
            subject_pseudonym=ctx.subject_pseudonym,
            payload_hash=hash_payload(spec.hashed),
            metadata={k: v for k, v in spec.metadata.items() if isinstance(v, (str, int, float, bool)) or v is None},
        )
        with self.tracer.start_as_current_span(
            "agent.audit",
            attributes={"gallio.audit.event_type": spec.event_type.value, "gallio.application_id": ctx.application_id},
        ) as span:
            try:
                receipt = await self.audit_agent.run(event, ctx)
            except Exception as exc:  # noqa: BLE001
                span.record_exception(exc)
                span.set_status(Status(StatusCode.ERROR, "AUDIT_WRITE_FAILED"))
                log.error("audit_write_failed", extra={"event_type": spec.event_type.value, "error_type": type(exc).__name__})
                if self.audit_fail_closed:
                    raise StepFailed(Step.AUDIT, "AUDIT_WRITE_FAILED", "Audit trail unavailable; refusing to continue") from exc
                return None
            span.set_attribute("gallio.audit.sequence", receipt.sequence)
            span.set_attribute("gallio.audit.row_hash", receipt.row_hash)
            return receipt

    async def record_event(self, ctx: StepContext, step: str, event_type: AuditEventType, hashed: Any, metadata: dict[str, Any]) -> Optional[AuditReceipt]:
        return await self.record(ctx, step, AuditSpec(event_type=event_type, hashed=hashed, metadata=metadata))

    async def notify(self, ctx: StepContext, step: str, status: str, latency_ms: Optional[float] = None, detail: Optional[str] = None) -> None:
        event = PipelineEvent(
            application_id=ctx.application_id,
            trace_id=ctx.trace_id,
            step=step,
            status=status,
            latency_ms=round(latency_ms, 2) if latency_ms is not None else None,
            detail=detail,
        )
        try:
            await self.notifier.run(event, ctx)
        except Exception:  # noqa: BLE001 - UI updates never break the pipeline
            log.warning("notify_failed", exc_info=True)
