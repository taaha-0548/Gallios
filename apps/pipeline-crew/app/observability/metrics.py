"""Prometheus metrics for the pipeline (SPEC 5.3), scraped at ``GET /metrics``.

Label sets are kept small and bounded (use_case, step, domain, institution,
outcome codes) - never application or customer ids.
"""

from __future__ import annotations

from prometheus_client import CollectorRegistry, Counter, Gauge, Histogram

REGISTRY = CollectorRegistry(auto_describe=True)

_LATENCY_BUCKETS = (0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 15, 30)

PIPELINE_RUNS = Counter(
    "gallio_pipeline_runs_total",
    "Applications processed by the pipeline, by final status",
    ["use_case", "status"],
    registry=REGISTRY,
)
PIPELINE_DURATION = Histogram(
    "gallio_pipeline_duration_seconds",
    "End-to-end pipeline latency",
    ["use_case", "status"],
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
PIPELINE_IN_FLIGHT = Gauge(
    "gallio_pipeline_in_flight",
    "Applications currently running through the pipeline",
    registry=REGISTRY,
)
STEP_DURATION = Histogram(
    "gallio_pipeline_step_duration_seconds",
    "Per-agent step latency",
    ["step", "use_case", "status"],
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
STEP_RETRIES = Counter(
    "gallio_pipeline_step_retries_total",
    "Retries issued by the Orchestrator, by step",
    ["step"],
    registry=REGISTRY,
)
STEP_FAILURES = Counter(
    "gallio_pipeline_step_failures_total",
    "Steps that failed after all retries",
    ["step", "error_type"],
    registry=REGISTRY,
)
SOURCE_REQUESTS = Counter(
    "gallio_source_requests_total",
    "Data-holder fetches by source and outcome",
    ["domain", "institution", "outcome"],
    registry=REGISTRY,
)
SOURCE_LATENCY = Histogram(
    "gallio_source_request_duration_seconds",
    "Data-holder fetch latency",
    ["domain", "institution"],
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
DATA_QUALITY = Histogram(
    "gallio_data_quality_score",
    "Validation Agent data-quality score distribution",
    ["use_case"],
    buckets=(0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 1.0),
    registry=REGISTRY,
)
COMPLIANCE_FLAGS = Counter(
    "gallio_compliance_flags_total",
    "Compliance/risk-screening flags raised",
    ["use_case", "category", "severity", "code"],
    registry=REGISTRY,
)
HARD_STOPS = Counter(
    "gallio_pipeline_hard_stops_total",
    "Applications stopped before AI Core",
    ["use_case", "code"],
    registry=REGISTRY,
)
CREDIT_SCORE = Histogram(
    "gallio_credit_score",
    "Issued credit scores (300-900) by product",
    ["use_case"],
    buckets=(300, 400, 500, 560, 600, 650, 700, 750, 800, 850, 900),
    registry=REGISTRY,
)
DECISIONS = Counter(
    "gallio_decisions_total",
    "Risk segment of issued decisions by product (approval rate = low+medium / all)",
    ["use_case", "risk_segment"],
    registry=REGISTRY,
)
FEATURE_VALUE = Histogram(
    "gallio_feature_value",
    "Distribution of key platform features (input for PSI drift panels)",
    ["use_case", "feature"],
    buckets=(0, 0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.65, 0.8, 1.0, 1.5, 2.5, 5),
    registry=REGISTRY,
)
AUDIT_EVENTS = Counter(
    "gallio_audit_events_total",
    "Audit events written to the off-chain hash chain",
    ["event_type", "outcome"],
    registry=REGISTRY,
)
AUDIT_WRITE_LATENCY = Histogram(
    "gallio_audit_write_duration_seconds",
    "Latency of one audit hash-chain append",
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
