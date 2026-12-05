"""The credit-application pipeline as a deterministic CrewAI Flow (SPEC 4.3).

    receive -> consent -> aggregation -> validation -> compliance
            -> features -> routing [AI Core / LangGraph] -> finalize (audit + notify)

Each step is a ``@router`` that emits the label of the next step, or
``halted`` (hard stop: no consent, sanctions, policy breach - AI Core is never
reached) or ``failed`` (infrastructure failure after retries). No LLM is
involved; every agent is a deterministic class run through the StepRunner.

Typed agent outputs live on the flow instance (``self.outputs``), not in the
CrewAI state, so secrets such as consent receipts never enter anything CrewAI
might serialise, print or persist. The state only holds the run's status.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Literal, Optional

from crewai.flow.flow import Flow, FlowState, listen, router, start
from pydantic import PrivateAttr

from app.agents.aggregation import AggregationAgent
from app.agents.base import StepContext
from app.agents.compliance import ComplianceAgent
from app.agents.consent import ConsentAgent
from app.agents.feature import FeatureAgent
from app.agents.routing import RoutingAgent
from app.agents.validation import ValidationAgent
from app.flow.runner import StepFailed, StepRunner
from app.observability import metrics
from app.schemas import (
    AggregationInput,
    AggregationOutput,
    ApplicationRequest,
    AuditEventType,
    ComplianceInput,
    ComplianceOutput,
    ConsentInput,
    ConsentOutput,
    FeatureInput,
    FeatureOutput,
    PipelineStatus,
    RoutingInput,
    RoutingOutput,
    StepRecord,
    ValidationInput,
    ValidationOutput,
)

log = logging.getLogger(__name__)

# riskAssessment.flags raised by AI Core's model-input diagnostics -> manual-review reason codes.
# model_input_out_of_range: the scoring engine fell back to the rules because the PCA input monitor rejected the input.
MODEL_REVIEW_FLAGS = {
    "model_out_of_distribution": "MODEL_OUT_OF_DISTRIBUTION",
    "model_input_out_of_range": "MODEL_OUT_OF_DISTRIBUTION",
    "model_low_input_coverage": "MODEL_LOW_INPUT_COVERAGE",
}


@dataclass
class PipelineAgents:
    consent: ConsentAgent
    aggregation: AggregationAgent
    validation: ValidationAgent
    compliance: ComplianceAgent
    features: FeatureAgent
    routing: RoutingAgent


@dataclass
class StepOutputs:
    consent: Optional[ConsentOutput] = None
    aggregation: Optional[AggregationOutput] = None
    validation: Optional[ValidationOutput] = None
    compliance: Optional[ComplianceOutput] = None
    features: Optional[FeatureOutput] = None
    routing: Optional[RoutingOutput] = None
    records: list[StepRecord] = field(default_factory=list)


class PipelineState(FlowState):
    application_id: str = ""
    status: PipelineStatus = PipelineStatus.RUNNING
    halt_code: Optional[str] = None
    halt_message: Optional[str] = None
    failed_step: Optional[str] = None
    manual_review_reasons: list[str] = []


class CreditPipelineFlow(Flow[PipelineState]):
    _agents: PipelineAgents = PrivateAttr()
    _runner: StepRunner = PrivateAttr()
    _request: ApplicationRequest = PrivateAttr()
    _ctx: StepContext = PrivateAttr()
    _outputs: StepOutputs = PrivateAttr(default_factory=StepOutputs)

    @classmethod
    def build(cls, agents: PipelineAgents, runner: StepRunner, request: ApplicationRequest, ctx: StepContext) -> "CreditPipelineFlow":
        # suppress_flow_events: no CrewAI console tree in our JSON log stream.
        # tracing=False: CrewAI's own cloud tracing stays off; we emit OTel spans.
        flow = cls(suppress_flow_events=True, tracing=False)
        flow._agents = agents
        flow._runner = runner
        flow._request = request
        flow._ctx = ctx
        flow._outputs = StepOutputs()
        return flow

    @property
    def outputs(self) -> StepOutputs:
        return self._outputs

    # -- helpers ---------------------------------------------------------------

    def _fail(self, exc: StepFailed) -> Literal["failed"]:
        self.state.status = PipelineStatus.FAILED
        self.state.failed_step = exc.step.value
        self.state.halt_code = exc.code
        self.state.halt_message = str(exc)
        return "failed"

    def _halt(self, code: str, message: Optional[str]) -> Literal["halted"]:
        self.state.status = PipelineStatus.HALTED
        self.state.halt_code = code
        self.state.halt_message = message
        metrics.HARD_STOPS.labels(use_case=self._request.use_case, code=code).inc()
        return "halted"

    async def _run(self, agent: Any, data: Any) -> Any:
        return await self._runner.execute(agent, data, self._ctx, self._outputs.records)

    # -- steps -----------------------------------------------------------------

    @start()
    async def receive(self) -> None:
        r = self._request
        self.state.application_id = r.application_id
        await self._runner.record_event(
            self._ctx,
            "receive",
            AuditEventType.APPLICATION_RECEIVED,
            hashed={
                "use_case": r.use_case,
                "connections": sorted((c.domain, c.institutionId) for c in r.connections),
                "application_data": r.application_data,
            },
            metadata={"use_case": r.use_case, "connections": len(r.connections)},
        )

    @router(receive)
    async def consent(self) -> Literal["consent_ok", "halted", "failed"]:
        r = self._request
        try:
            out: ConsentOutput = await self._run(
                self._agents.consent,
                ConsentInput(application_id=r.application_id, customer_id=r.customer_id, connections=r.connections, consents=r.consents),
            )
        except StepFailed as exc:
            return self._fail(exc)
        self._outputs.consent = out
        if not out.granted:
            return self._halt(out.rejection_code or "CONSENT_REQUIRED", out.rejection_message)
        return "consent_ok"

    @router("consent_ok")
    async def aggregation(self) -> Literal["aggregated", "failed"]:
        r = self._request
        assert self._outputs.consent is not None
        try:
            out: AggregationOutput = await self._run(
                self._agents.aggregation,
                AggregationInput(
                    application_id=r.application_id,
                    use_case=r.use_case,
                    customer_id=r.customer_id,
                    connections=r.connections,
                    receipts=self._outputs.consent.receipts,
                ),
            )
        except StepFailed as exc:
            return self._fail(exc)
        self._outputs.aggregation = out
        for src in out.failed_sources:
            if src.status in ("timeout", "error"):
                # Infrastructure failure, not a credit signal: score, but a human confirms.
                self.state.manual_review_reasons.append(f"SOURCE_UNAVAILABLE:{src.domain}")
        return "aggregated"

    @router("aggregated")
    async def validation(self) -> Literal["validated", "failed"]:
        r = self._request
        assert self._outputs.aggregation is not None
        try:
            out: ValidationOutput = await self._run(
                self._agents.validation,
                ValidationInput(
                    application_id=r.application_id,
                    use_case=r.use_case,
                    customer_id=r.customer_id,
                    application_data=r.application_data,
                    sources=self._outputs.aggregation.sources,
                ),
            )
        except StepFailed as exc:
            return self._fail(exc)
        self._outputs.validation = out
        return "validated"

    @router("validated")
    async def compliance(self) -> Literal["screened", "halted", "failed"]:
        r = self._request
        v = self._outputs.validation
        assert v is not None
        try:
            out: ComplianceOutput = await self._run(
                self._agents.compliance,
                ComplianceInput(
                    application_id=r.application_id,
                    use_case=r.use_case,
                    customer_id=r.customer_id,
                    application_data=r.application_data,
                    aggregated_data=v.aggregated_data,
                    dq_report=v.dq_report,
                ),
            )
        except StepFailed as exc:
            return self._fail(exc)
        self._outputs.compliance = out
        if out.decision == "hard_stop":
            detail = next((f.detail for f in out.flags if f.code == out.hard_stop_code), None)
            return self._halt(out.hard_stop_code or "COMPLIANCE_HARD_STOP", detail)
        self.state.manual_review_reasons.extend(f.code for f in out.flags if f.severity == "review")
        return "screened"

    @router("screened")
    async def features(self) -> Literal["features_built", "failed"]:
        r = self._request
        v = self._outputs.validation
        assert v is not None
        try:
            self._outputs.features = await self._run(
                self._agents.features,
                FeatureInput(application_id=r.application_id, use_case=r.use_case, aggregated_data=v.aggregated_data),
            )
        except StepFailed as exc:
            return self._fail(exc)
        return "features_built"

    @router("features_built")
    async def routing(self) -> Literal["scored", "failed"]:
        r = self._request
        v = self._outputs.validation
        assert v is not None
        try:
            self._outputs.routing = await self._run(
                self._agents.routing,
                RoutingInput(application_id=r.application_id, use_case=r.use_case, aggregated_data=v.aggregated_data),
            )
        except StepFailed as exc:
            return self._fail(exc)
        return "scored"

    @listen("scored")
    async def finalize(self) -> None:
        assert self._outputs.routing is not None
        ra = self._outputs.routing.score.riskAssessment
        use_case = self._request.use_case
        score = ra.get("creditScore", ra.get("smeCreditScore"))
        if isinstance(score, (int, float)):
            metrics.CREDIT_SCORE.labels(use_case=use_case).observe(score)
        metrics.DECISIONS.labels(use_case=use_case, risk_segment=str(ra.get("riskSegment", "unknown"))).inc()
        # AI Core model-input diagnostics (PCA out-of-distribution / low input coverage): the score was
        # produced on an applicant profile unlike the training data, so a human confirms the decision.
        flags = {str(f) for f in (ra.get("flags") or [])}
        for flag, reason in MODEL_REVIEW_FLAGS.items():
            if flag in flags:
                self.state.manual_review_reasons.append(reason)
        reasons = list(dict.fromkeys(self.state.manual_review_reasons))
        self.state.manual_review_reasons = reasons
        self.state.status = PipelineStatus.MANUAL_REVIEW if reasons else PipelineStatus.COMPLETED

    @listen("halted")
    async def on_halt(self) -> None:
        try:
            await self._runner.record_event(
                self._ctx,
                "orchestrator",
                AuditEventType.PIPELINE_HALTED,
                hashed={"halt_code": self.state.halt_code},
                metadata={"halt_code": self.state.halt_code},
            )
        except StepFailed as exc:
            self._fail(exc)

    @listen("failed")
    async def on_failed(self) -> None:
        if self.state.failed_step == "audit":
            return  # the audit trail itself is down; nothing more to record
        try:
            await self._runner.record_event(
                self._ctx,
                "orchestrator",
                AuditEventType.PIPELINE_FAILED,
                hashed={"failed_step": self.state.failed_step, "error_code": self.state.halt_code},
                metadata={"failed_step": self.state.failed_step, "error_code": self.state.halt_code},
            )
        except StepFailed:
            log.error("audit_unavailable_on_failure")
