"""AI Core observability (SPEC section 5): OTel traces, JSON logs, Prometheus metrics.

* Tracing: FastAPI server spans join the caller's trace (pipeline-crew or
  platform-core send ``traceparent``), and every LangGraph node gets its own
  ``langgraph.node.<name>`` span, so one application is one trace end to end.
  Exporting is on only when ``OTEL_EXPORTER_OTLP_ENDPOINT`` is set.
* Langfuse v4 is itself OTel-based; initialising our provider first lets its
  LLM generation spans share the same trace id.
* Metrics: model health (score / PD distribution, decisions, hard stops) and
  LLM health (latency, failures), scraped at ``GET /metrics``.

Logs never carry aggregated data, prompts or customer ids - only ids, codes
and timings.
"""

from __future__ import annotations

import functools
import json
import logging
import os
import sys
import time
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Optional

from opentelemetry import trace
from opentelemetry.trace import Status, StatusCode
from prometheus_client import CollectorRegistry, Counter, Histogram

SERVICE_NAME = os.getenv("OTEL_SERVICE_NAME", "ai-core")
log = logging.getLogger("ai_core")

# ---------------------------------------------------------------------------
# Tracing
# ---------------------------------------------------------------------------

_tracing_ready = False


def init_tracing() -> bool:
    global _tracing_ready
    if _tracing_ready:
        return True
    _tracing_ready = True
    if os.getenv("OTEL_SDK_DISABLED", "").lower() == "true":
        return False
    if not (os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT") or os.getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT")):
        return False
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    provider = TracerProvider(
        resource=Resource.create(
            {"service.name": SERVICE_NAME, "service.namespace": "gallio", "deployment.environment": os.getenv("DEPLOYMENT_ENV", "local")}
        )
    )
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
    trace.set_tracer_provider(provider)
    return True


def instrument_app(app: Any) -> None:
    if not init_tracing():
        return
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor

    FastAPIInstrumentor.instrument_app(app, excluded_urls="health,metrics")


def tracer() -> trace.Tracer:
    return trace.get_tracer("gallio.ai_core")


def current_trace_id() -> Optional[str]:
    ctx = trace.get_current_span().get_span_context()
    return format(ctx.trace_id, "032x") if ctx.is_valid else None


# ---------------------------------------------------------------------------
# Logging
# ---------------------------------------------------------------------------


class _JsonFormatter(logging.Formatter):
    _STD = set(logging.LogRecord("", 0, "", 0, "", (), None).__dict__) | {"message", "asctime"}

    def format(self, record: logging.LogRecord) -> str:
        doc: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname.lower(),
            "service": SERVICE_NAME,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        ctx = trace.get_current_span().get_span_context()
        if ctx.is_valid:
            doc["trace_id"] = format(ctx.trace_id, "032x")
            doc["span_id"] = format(ctx.span_id, "016x")
        for k, v in record.__dict__.items():
            if k not in self._STD and not k.startswith("_"):
                doc[k] = v
        if record.exc_info and record.exc_info[1]:
            exc = record.exc_info[1]
            doc["error_type"] = type(exc).__name__
            doc["error"] = str(exc)[:300]
            tb = record.exc_info[2]
            while tb is not None and tb.tb_next is not None:
                tb = tb.tb_next
            if tb is not None:  # innermost frame: enough to locate a bug, no locals/payload
                doc["error_at"] = f"{os.path.relpath(tb.tb_frame.f_code.co_filename)}:{tb.tb_lineno}"
        return json.dumps(doc, default=str)


def configure_logging() -> None:
    if os.getenv("LOG_FORMAT", "").lower() != "json":
        logging.basicConfig(level=os.getenv("LOG_LEVEL", "INFO").upper())
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(_JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(os.getenv("LOG_LEVEL", "INFO").upper())
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logging.getLogger(name).handlers[:] = []
        logging.getLogger(name).propagate = True
    logging.getLogger("httpx").setLevel(logging.WARNING)


# ---------------------------------------------------------------------------
# Metrics
# ---------------------------------------------------------------------------

REGISTRY = CollectorRegistry(auto_describe=True)
_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8)

NODE_LATENCY = Histogram("gallio_ai_core_node_duration_seconds", "LangGraph node latency", ["node"], buckets=_BUCKETS, registry=REGISTRY)
NODE_ERRORS = Counter("gallio_ai_core_node_errors_total", "LangGraph node exceptions", ["node"], registry=REGISTRY)
SCORE = Histogram(
    "gallio_ai_core_credit_score",
    "Model credit score by product (declines excluded)",
    ["use_case"],
    buckets=(300, 400, 500, 560, 600, 650, 700, 750, 800, 850, 900),
    registry=REGISTRY,
)
PD = Histogram(
    "gallio_ai_core_default_probability",
    "Model P(default) by product - reference for PSI drift panels",
    ["use_case"],
    buckets=(0.01, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.7, 1.0),
    registry=REGISTRY,
)
DECISIONS = Counter("gallio_ai_core_decisions_total", "Decisions by product, segment and reason", ["use_case", "risk_segment", "reason"], registry=REGISTRY)
LLM_LATENCY = Histogram("gallio_ai_core_llm_duration_seconds", "Explanation LLM call latency", ["model"], buckets=(0.25, 0.5, 1, 2, 3, 5, 8, 13), registry=REGISTRY)
LLM_CALLS = Counter("gallio_ai_core_llm_calls_total", "Explanation LLM calls by outcome", ["model", "outcome"], registry=REGISTRY)
REQUESTS = Counter("gallio_ai_core_requests_total", "Score requests by product and outcome", ["use_case", "outcome"], registry=REGISTRY)


def record_decision(use_case: str, result: dict[str, Any]) -> None:
    score = result.get("hybrid_score") or {}
    segment = str(score.get("riskSegment", "unknown"))
    DECISIONS.labels(use_case=use_case, risk_segment=segment, reason=str(result.get("reason", "unknown"))).inc()
    if segment == "declined":
        return
    value = score.get("creditScore", score.get("smeCreditScore"))
    if isinstance(value, (int, float)):
        SCORE.labels(use_case=use_case).observe(value)
    pd = score.get("defaultProbability")
    if isinstance(pd, (int, float)):
        PD.labels(use_case=use_case).observe(pd)


def classify_explanation(text: str) -> str:
    """Outcome of the explanation call, from the fixed texts groq_agent returns (SKIPPED / FAILED)."""
    if text.startswith("Explanation skipped"):
        return "skipped"
    if text.startswith("Failed to generate explanation"):
        return "error"
    return "ok"


def traced_node(name: str) -> Callable[[Callable[..., Awaitable[dict]]], Callable[..., Awaitable[dict]]]:
    """Wrap a LangGraph node in an OTel span + latency/error metrics."""

    def deco(fn: Callable[..., Awaitable[dict]]) -> Callable[..., Awaitable[dict]]:
        @functools.wraps(fn)
        async def wrapper(state: dict) -> dict:
            started = time.perf_counter()
            with tracer().start_as_current_span(
                f"langgraph.node.{name}",
                attributes={"gallio.node": name, "gallio.use_case": str(state.get("use_case")), "gallio.application_id": str(state.get("correlation_id"))},
            ) as span:
                try:
                    out = await fn(state)
                except Exception as exc:
                    NODE_ERRORS.labels(node=name).inc()
                    span.record_exception(exc)
                    span.set_status(Status(StatusCode.ERROR, type(exc).__name__))
                    raise
                finally:
                    NODE_LATENCY.labels(node=name).observe(time.perf_counter() - started)
                hs = out.get("hybrid_score") if isinstance(out, dict) else None
                if isinstance(hs, dict):
                    span.set_attribute("gallio.risk_segment", str(hs.get("riskSegment")))
                    span.set_attribute("gallio.reason", str(out.get("reason")))
                return out

        return wrapper

    return deco
