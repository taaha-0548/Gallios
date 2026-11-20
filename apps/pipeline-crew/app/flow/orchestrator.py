"""Orchestrator agent (SPEC 4.2): runs the Flow for one application, owns the
trace id, and decides retry / halt / manual review.

* Retry  - per-step policy in the StepRunner (and per-source in Aggregation).
* Halt   - hard stops from Consent/Compliance; AI Core is never called.
* Review - infrastructure gaps (a source down), compliance review flags or
           low data quality: the application is scored, but flagged.
* Idempotency - a finished application (completed / review / halted) returns
  its stored result; a failed one can be re-submitted and resumes, because
  every step that already succeeded is replayed from the step cache.
"""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Optional

from opentelemetry import trace
from opentelemetry.trace import Status, StatusCode

from app.agents.base import StepContext
from app.flow.pipeline_flow import CreditPipelineFlow, PipelineAgents
from app.flow.runner import StepFailed, StepRunner
from app.hashing import pseudonymise
from app.observability import metrics
from app.observability.logging import bind, current_trace_id
from app.observability.tracing import application_trace, get_tracer, root_span_options
from app.schemas import ApplicationRequest, PipelineResult, PipelineStatus
from app.stores import TTLCache

log = logging.getLogger(__name__)

_FINAL = {PipelineStatus.COMPLETED, PipelineStatus.MANUAL_REVIEW, PipelineStatus.HALTED}


class Orchestrator:
    role = "Pipeline Orchestrator"
    goal = "Run every application through the agents in order, recover from transient failures and never let a hard stop reach the model."

    def __init__(self, agents: PipelineAgents, runner: StepRunner, results: TTLCache[PipelineResult], pseudonym_key: str) -> None:
        self.agents = agents
        self.runner = runner
        self.results = results
        self.pseudonym_key = pseudonym_key
        self.tracer = get_tracer()
        self._locks: dict[str, list] = {}  # application_id -> [Lock, waiter count]

    def result(self, application_id: str) -> Optional[PipelineResult]:
        return self.results.get(application_id)

    async def run(self, request: ApplicationRequest) -> PipelineResult:
        # One run per application at a time; the entry is dropped when the last waiter leaves.
        entry = self._locks.setdefault(request.application_id, [asyncio.Lock(), 0])
        entry[1] += 1
        try:
            async with entry[0]:
                previous = self.results.get(request.application_id)
                if previous is not None and previous.status in _FINAL:
                    log.info("application_replayed", extra={"application_id": request.application_id, "status": previous.status.value})
                    return previous
                return await self._run(request)
        finally:
            entry[1] -= 1
            if entry[1] == 0:
                self._locks.pop(request.application_id, None)

    async def _run(self, request: ApplicationRequest) -> PipelineResult:
        started = time.perf_counter()
        # Joins the caller's trace when a traceparent arrived; otherwise the
        # root span's trace id is the application id.
        with application_trace(request.application_id), self.tracer.start_as_current_span(
            "pipeline.run",
            kind=trace.SpanKind.INTERNAL,
            **root_span_options(),
            attributes={
                "gallio.application_id": request.application_id,
                "gallio.use_case": request.use_case,
                "gallio.connections": len(request.connections),
            },
        ) as span, bind(application_id=request.application_id, use_case=request.use_case):
            trace_id = current_trace_id()
            ctx = StepContext(
                application_id=request.application_id,
                use_case=request.use_case,
                trace_id=trace_id,
                subject_pseudonym=pseudonymise(request.customer_id, self.pseudonym_key),
            )
            log.info("pipeline_started", extra={"connections": len(request.connections)})
            flow = CreditPipelineFlow.build(self.agents, self.runner, request, ctx)

            metrics.PIPELINE_IN_FLIGHT.inc()
            try:
                await flow.kickoff_async()
            except StepFailed as exc:  # audit write in the start step failed
                flow.state.status = PipelineStatus.FAILED
                flow.state.failed_step = exc.step.value
                flow.state.halt_code = exc.code
                flow.state.halt_message = str(exc)
            except Exception as exc:  # noqa: BLE001 - never leak a 500 without a result
                log.exception("pipeline_crashed")
                span.record_exception(exc)
                flow.state.status = PipelineStatus.FAILED
                flow.state.halt_code = "PIPELINE_ERROR"
                flow.state.halt_message = type(exc).__name__
            finally:
                metrics.PIPELINE_IN_FLIGHT.dec()

            duration_ms = (time.perf_counter() - started) * 1000
            result = self._result(flow, request, trace_id, duration_ms)
            try:
                result.audit_head_hash = await self.runner.audit_agent.store.head()
            except Exception:  # noqa: BLE001
                result.audit_head_hash = None

            status = result.status.value
            span.set_attribute("gallio.pipeline.status", status)
            if result.halt_code:
                span.set_attribute("gallio.pipeline.halt_code", result.halt_code)
            if result.status == PipelineStatus.FAILED:
                span.set_status(Status(StatusCode.ERROR, result.halt_code or "failed"))
            metrics.PIPELINE_RUNS.labels(use_case=request.use_case, status=status).inc()
            metrics.PIPELINE_DURATION.labels(use_case=request.use_case, status=status).observe(duration_ms / 1000)
            log.info(
                "pipeline_finished",
                extra={"status": status, "halt_code": result.halt_code, "latency_ms": round(duration_ms, 1), "review_reasons": ",".join(result.manual_review_reasons) or None},
            )
            await self.runner.notify(ctx, "pipeline", status, latency_ms=duration_ms, detail=result.halt_code)
            self.results.put(request.application_id, result)
            return result

    @staticmethod
    def _result(flow: CreditPipelineFlow, request: ApplicationRequest, trace_id: Optional[str], duration_ms: float) -> PipelineResult:
        st = flow.state
        out = flow.outputs
        status = st.status if st.status != PipelineStatus.RUNNING else PipelineStatus.FAILED
        result = PipelineResult(
            application_id=request.application_id,
            trace_id=trace_id,
            status=status,
            use_case=request.use_case,
            halt_code=st.halt_code,
            halt_message=st.halt_message,
            manual_review_reasons=list(st.manual_review_reasons) if status == PipelineStatus.MANUAL_REVIEW else [],
            data_quality_score=out.validation.dq_report.score if out.validation else None,
            compliance_flags=out.compliance.flags if out.compliance else [],
            feature_schema_version=out.features.schema_version if out.features else None,
            steps=list(out.records),
            duration_ms=round(duration_ms, 2),
        )
        if out.routing and status in (PipelineStatus.COMPLETED, PipelineStatus.MANUAL_REVIEW):
            result.riskAssessment = out.routing.score.riskAssessment
            result.explanation = out.routing.score.explanation
            result.reason = out.routing.score.reason
        return result
