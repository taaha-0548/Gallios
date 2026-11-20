"""OpenTelemetry tracing setup (SPEC 5.1 / 5.2).

One trace per application:
* If the request arrives with a W3C ``traceparent`` (platform-core is
  instrumented), the pipeline joins that trace.
* Otherwise the root span's trace id is derived from the application id
  (UUID without dashes), so ``trace_id == application_id.hex`` and anyone
  holding an audit row can open the trace directly. AI Core's Langfuse trace
  uses the same convention.
"""

from __future__ import annotations

import contextvars
import logging
import os
import uuid
from contextlib import contextmanager
from typing import Iterator, Optional

from opentelemetry import context as otel_context
from opentelemetry import trace
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.sdk.trace.id_generator import RandomIdGenerator

log = logging.getLogger(__name__)

_forced_trace_id: contextvars.ContextVar[Optional[int]] = contextvars.ContextVar("forced_trace_id", default=None)

TRACER_NAME = "gallio.pipeline"


class ApplicationIdGenerator(RandomIdGenerator):
    """Uses the application id as trace id for root spans started inside
    :func:`application_trace`; random ids everywhere else."""

    def generate_trace_id(self) -> int:
        forced = _forced_trace_id.get()
        return forced if forced else super().generate_trace_id()


def application_trace_id(application_id: str) -> Optional[int]:
    try:
        return uuid.UUID(application_id).int or None
    except (ValueError, AttributeError):
        return None


@contextmanager
def application_trace(application_id: str) -> Iterator[None]:
    token = _forced_trace_id.set(application_trace_id(application_id))
    try:
        yield
    finally:
        _forced_trace_id.reset(token)


def root_span_options() -> dict:
    """Where the pipeline's root span should attach.

    * The current span has a *remote* parent (a ``traceparent`` arrived from an
      instrumented caller such as platform-core) -> join that trace.
    * Otherwise (uninstrumented caller, local client span, nothing) -> start a
      fresh root, so the application-id trace id applies, and *link* it to the
      local span so the HTTP server span is still one click away.
    """
    current = trace.get_current_span()
    parent = getattr(current, "parent", None)
    if parent is not None and parent.is_valid and parent.is_remote:
        return {}
    links = [trace.Link(current.get_span_context())] if current.get_span_context().is_valid else []
    return {"context": otel_context.Context(), "links": links}


_initialised = False


def init_tracing(service_name: str, environment: str, enabled: bool = True) -> None:
    """Install the global TracerProvider. Safe to call more than once."""
    global _initialised
    if _initialised:
        return
    _initialised = True

    resource = Resource.create(
        {
            "service.name": service_name,
            "service.namespace": "gallio",
            "deployment.environment": environment,
        }
    )
    provider = TracerProvider(resource=resource, id_generator=ApplicationIdGenerator())
    has_endpoint = bool(os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT") or os.getenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT"))
    if enabled and has_endpoint:
        try:
            # Endpoint/headers come from the standard OTEL_EXPORTER_OTLP_* env vars.
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter()))
        except Exception:  # pragma: no cover - exporter is optional at runtime
            log.warning("otlp_exporter_unavailable", exc_info=True)
    trace.set_tracer_provider(provider)


def get_tracer() -> trace.Tracer:
    return trace.get_tracer(TRACER_NAME)


def shutdown_tracing() -> None:
    provider = trace.get_tracer_provider()
    shutdown = getattr(provider, "shutdown", None)
    if callable(shutdown):
        shutdown()
