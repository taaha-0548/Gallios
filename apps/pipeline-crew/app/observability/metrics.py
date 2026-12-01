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

# ---------------------------------------------------------------------------
# Blockchain ledger (SPEC 3 / 5.1 "Blockchain" row)
# ---------------------------------------------------------------------------
LEDGER_BATCHES = Counter(
    "gallio_ledger_batches_total",
    "Merkle batches submitted to the AuditLedger contract, by outcome",
    ["outcome"],
    registry=REGISTRY,
)
LEDGER_ANCHOR_LATENCY = Histogram(
    "gallio_ledger_anchor_latency_seconds",
    "Time from the oldest event in a batch being written to the batch being mined",
    buckets=(1, 2, 5, 10, 20, 30, 60, 120, 300, 600),
    registry=REGISTRY,
)
LEDGER_TX_DURATION = Histogram(
    "gallio_ledger_tx_duration_seconds",
    "Submit-to-receipt time of one ledger transaction",
    ["kind"],
    buckets=(0.05, 0.1, 0.25, 0.5, 1, 2, 4, 8, 15, 30),
    registry=REGISTRY,
)
LEDGER_GAS = Histogram(
    "gallio_ledger_gas_used",
    "Gas used per ledger transaction",
    ["kind"],
    buckets=(25_000, 40_000, 60_000, 100_000, 150_000, 200_000, 300_000),
    registry=REGISTRY,
)
LEDGER_BATCH_SIZE = Histogram(
    "gallio_ledger_batch_size",
    "Audit events per anchored batch",
    buckets=(1, 5, 10, 25, 50, 100, 200, 500),
    registry=REGISTRY,
)
LEDGER_UNANCHORED = Gauge(
    "gallio_ledger_unanchored_rows",
    "Audit rows not yet in a confirmed on-chain batch (backlog)",
    registry=REGISTRY,
)
LEDGER_VERIFY = Counter(
    "gallio_ledger_verify_total",
    "Event verifications against the chain, by result (alert on mismatch)",
    ["result"],
    registry=REGISTRY,
)

LEDGER_TAMPER_ALERTS = Counter(
    "gallio_ledger_tamper_alerts_total",
    "Tamper findings published on-chain by the AUDITOR (raiseTamperAlert), by outcome",
    ["outcome"],
    registry=REGISTRY,
)

# Pre-create alerting label values at 0. A counter series that first appears already at 1
# has no earlier sample, so increase()/rate() miss that first event: an alert on the very
# first tamper or audit failure would never fire.
for _result in ("verified", "pending_anchor", "mismatch", "chain_unavailable", "ledger_verified", "ledger_mismatch"):
    LEDGER_VERIFY.labels(result=_result)
for _outcome in ("confirmed", "failed", "recovered", "record_failed"):
    LEDGER_BATCHES.labels(outcome=_outcome)
# Same for audit write failures (AuditWriteFailures alert).
from app.schemas import AuditEventType as _AuditEventType  # noqa: E402

for _et in _AuditEventType:
    AUDIT_EVENTS.labels(event_type=_et.value, outcome="error")
for _outcome in ("raised", "failed", "local_only", "duplicate"):
    LEDGER_TAMPER_ALERTS.labels(outcome=_outcome)
