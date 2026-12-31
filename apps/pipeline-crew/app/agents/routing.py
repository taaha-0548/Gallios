"""Routing Agent: picks the product route and calls AI Core (LangGraph) -
``POST /internal/score`` with the unchanged Payload D contract (SPEC 2 boundary
rule: LangGraph owns decisioning, this agent only routes)."""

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
from app.schemas import AuditEventType, RoutingInput, RoutingOutput, ScoreResult, Step
from app.use_cases import model_variant

log = logging.getLogger(__name__)

SCORE_PATH = "/internal/score"
# 502/503 = AI Core not ready / restarting. 500 and 504 mean the graph itself
# failed or hit its 8 s deadline - re-running would just double the latency.
_RETRYABLE_STATUS = {502, 503}


class RoutingAgent(PlatformAgent[RoutingInput, RoutingOutput]):
    step = Step.ROUTING
    role = "Product Router"
    goal = "Send each application to the right AI Core product graph and return its decision untouched."
    backstory = "Knows which LangGraph scoring agent owns car, home, BNPL and SME decisions."

    def __init__(self, client: httpx.AsyncClient, timeout_s: float, max_retries: int, backoff_s: float) -> None:
        # Retries live inside run() so the attempt count is reported per call.
        super().__init__(RetryPolicy(max_retries=0))
        self.client = client
        self.timeout_s = timeout_s
        self.max_retries = max_retries
        self.backoff_s = backoff_s

    async def run(self, data: RoutingInput, ctx: StepContext) -> RoutingOutput:
        body = {
            "correlationId": data.application_id,
            "use_case": data.use_case,
            "aggregatedData": data.aggregated_data.to_ai_core_payload(),
        }
        started = time.perf_counter()
        attempts = 0
        last: Optional[AgentError] = None
        while attempts <= self.max_retries:
            attempts += 1
            try:
                res = await self.client.post(SCORE_PATH, json=body, timeout=self.timeout_s)
                if res.status_code == 200:
                    score = ScoreResult.model_validate(res.json())
                    return RoutingOutput(
                        product=data.use_case,
                        model_variant=model_variant(data.use_case),
                        ai_core_endpoint=SCORE_PATH,
                        attempts=attempts,
                        latency_ms=round((time.perf_counter() - started) * 1000, 2),
                        score=score,
                        score_hash=hash_payload(score.riskAssessment),
                        explanation_hash=sha256_hex(score.explanation),
                    )
                last = AgentError("AI_CORE_HTTP_ERROR", f"AI Core returned HTTP {res.status_code}", retryable=res.status_code in _RETRYABLE_STATUS)
            except httpx.TimeoutException:
                last = AgentError("AI_CORE_TIMEOUT", "AI Core did not answer in time", retryable=False)
            except httpx.HTTPError as exc:
                last = AgentError("AI_CORE_UNAVAILABLE", f"AI Core unreachable: {type(exc).__name__}", retryable=True)
            except (ValueError, ValidationError):
                last = AgentError("AI_CORE_BAD_RESPONSE", "AI Core response violated the score contract", retryable=False)

            if not last.retryable or attempts > self.max_retries:
                break
            metrics.STEP_RETRIES.labels(step=self.step.value).inc()
            log.warning("ai_core_retry", extra={"attempt": attempts, "error_code": last.code})
            await asyncio.sleep(self.backoff_s * attempts)

        assert last is not None
        raise AgentError(last.code, str(last), retryable=False)

    def audit(self, data: RoutingInput, output: RoutingOutput) -> AuditSpec:
        ra = output.score.riskAssessment
        score_value = ra.get("creditScore", ra.get("smeCreditScore"))
        flags = ra.get("flags") or []
        return AuditSpec(
            event_type=AuditEventType.SCORE_ISSUED,
            hashed={
                "model_variant": output.model_variant,
                "score_hash": output.score_hash,
                "explanation_hash": output.explanation_hash,
                "reason": output.score.reason,
            },
            metadata={
                "model_version": output.model_variant,
                "model_build": ra.get("modelVersion"),       # the trained bundle actually used (e.g. 3.0.0)
                "scoring_engine": ra.get("scoringEngine"),   # ml | rules | rules_fallback
                "score": score_value,
                "pd": ra.get("defaultProbability"),
                "risk_segment": ra.get("riskSegment"),
                "reason": output.score.reason,
                "reason_codes_hash": hash_payload(sorted(map(str, flags))),
                "explanation_hash": output.explanation_hash,
                "score_hash": output.score_hash,
            },
        )

    def span_attributes(self, output: RoutingOutput) -> dict:
        ra = output.score.riskAssessment
        return {
            "gallio.model_variant": output.model_variant,
            "gallio.risk_segment": str(ra.get("riskSegment")),
            "gallio.ai_core.attempts": output.attempts,
        }
