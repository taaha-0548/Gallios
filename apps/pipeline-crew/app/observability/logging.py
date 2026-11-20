"""Structured JSON logging (SPEC 5.2).

Every line carries ``trace_id, span_id, application_id, service, step, level,
latency_ms`` so Loki can pivot from a log line to the Tempo trace. Values set
with :func:`bind` live in a contextvar, so concurrent applications never mix.

PII rule: callers pass ids, counts and codes only. As a second line of defence,
any ``extra`` key that looks like it carries raw data is dropped.
"""

from __future__ import annotations

import contextvars
import json
import logging
import sys
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from opentelemetry import trace

_log_context: contextvars.ContextVar[dict[str, Any]] = contextvars.ContextVar("log_context", default={})

# Keys that must never reach a log sink, even if a caller passes them by mistake.
_BLOCKED_KEYS = {
    "customer_id",
    "customerid",
    "cnic",
    "receipt",
    "receipts",
    "consentreceipt",
    "token",
    "authorization",
    "payload",
    "features",
    "aggregated_data",
    "aggregateddata",
    "fragment",
    "password",
}

_STD_ATTRS = set(logging.LogRecord("", 0, "", 0, "", (), None).__dict__.keys()) | {"message", "asctime", "color_message"}


@contextmanager
def bind(**fields: Any) -> Iterator[None]:
    """Attach fields (e.g. application_id, step) to every log line in this context."""
    token = _log_context.set({**_log_context.get(), **fields})
    try:
        yield
    finally:
        _log_context.reset(token)


def current_trace_id() -> str | None:
    ctx = trace.get_current_span().get_span_context()
    return format(ctx.trace_id, "032x") if ctx.is_valid else None


class JsonFormatter(logging.Formatter):
    def __init__(self, service: str) -> None:
        super().__init__()
        self.service = service

    def format(self, record: logging.LogRecord) -> str:
        span_ctx = trace.get_current_span().get_span_context()
        doc: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, tz=timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname.lower(),
            "service": self.service,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        if span_ctx.is_valid:
            doc["trace_id"] = format(span_ctx.trace_id, "032x")
            doc["span_id"] = format(span_ctx.span_id, "016x")
        doc.update(_log_context.get())
        for key, value in record.__dict__.items():
            if key in _STD_ATTRS or key.startswith("_"):
                continue
            if key.lower() in _BLOCKED_KEYS:
                continue
            doc[key] = value
        if record.exc_info:
            # Exception type + message only: tracebacks can echo payload values.
            exc = record.exc_info[1]
            doc["error_type"] = type(exc).__name__ if exc else None
            doc["error"] = str(exc)[:500] if exc else None
        return json.dumps(doc, default=str, ensure_ascii=False)


class _TextFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        ctx = _log_context.get()
        tid = current_trace_id()
        prefix = " ".join(f"{k}={v}" for k, v in ctx.items())
        base = super().format(record)
        return f"{base} trace_id={tid} {prefix}".rstrip()


def configure_logging(service: str, level: str = "INFO", fmt: str = "json") -> None:
    handler = logging.StreamHandler(sys.stdout)
    if fmt == "json":
        handler.setFormatter(JsonFormatter(service))
    else:
        handler.setFormatter(_TextFormatter("%(asctime)s %(levelname)s %(name)s %(message)s"))
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level.upper())
    # Uvicorn access logs would print full request lines; keep them but route
    # through the same JSON handler. httpx logs full URLs at INFO - quieten.
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        lg = logging.getLogger(name)
        lg.handlers[:] = []
        lg.propagate = True
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
