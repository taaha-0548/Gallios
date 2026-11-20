# Observability

Implements [SPEC section 5](../SPEC.md): traces, metrics, logs and LLM tracing
across platform-core, connector-stubs, pipeline-crew and AI Core.

```
platform-core ─┐  OTLP/HTTP     ┌─► Tempo (traces) ─────────┐
connector-stubs┤ ─────────────► OTel Collector              │
pipeline-crew ─┤                └─► :8889 ──► Prometheus ◄──┤ service graph
ai-core ───────┘                               ▲  scrape     │
   │  /metrics (Python services) ──────────────┘             ▼
   │  stdout JSON logs ──► Alloy ──► Loki ─────────────► Grafana :3300
   └─ Langfuse (LLM generations, tokens, cost)
```

```bash
pnpm stack:obs        # platform + agents + observability (Docker)
pnpm stack:obs:down
```

| UI | URL |
|---|---|
| Grafana (dashboards, Explore) | http://localhost:3300 (anonymous view; `admin/admin` to edit) |
| Prometheus (+ Alerts) | http://localhost:9090 |
| Tempo / Loki APIs | http://localhost:3200, http://localhost:3100 |
| Langfuse | your Langfuse project (`LANGFUSE_*` in `.env`) |

## One trace per application

The **trace id is the application's correlation id without dashes** whenever
the caller did not send a W3C `traceparent`:

```
x-correlation-id: 3f2b6d4e-8a1c-4f7e-9b2d-1c3e5a7b9d0f   →   trace_id 3f2b6d4e8a1c4f7e9b2d1c3e5a7b9d0f
```

* platform-core starts a root span `scoring.application` with that id
  (`@gallio/otel` `ApplicationIdGenerator`) and links it to the HTTP server span.
* `traceparent` is propagated automatically (undici/httpx instrumentation) to
  pipeline-crew → connector-stubs → AI Core, so every hop joins the same trace:

```
scoring.application (platform-core)
└─ POST /internal/pipeline/run → pipeline.run (pipeline-crew)
   ├─ agent.consent → POST /internal/pipeline/consent/verify (platform-core → Postgres)
   ├─ agent.aggregation → POST /v1/fetch ×N (connector-stubs → provider export)
   ├─ agent.validation · agent.compliance · agent.features   (+ agent.audit after each)
   └─ agent.routing → POST /internal/score (ai-core)
                      ├─ langgraph.node.<product>
                      └─ langgraph.node.explainability  (+ Langfuse generation, same trace id)
```

* If the caller *did* send `traceparent`, the application joins the caller's trace instead.
* The trace id is returned in the response (`pipeline.traceId`), stored on every
  audit row (`trace_id`) and present on every log line, so you can go from an
  audit row, a log line or an API response straight to the trace:
  Grafana → Explore → Tempo → paste the id.

## Logs

Every service writes **one JSON object per line** when `LOG_FORMAT=json` (Docker default):

```json
{"ts":"2026-11-17T11:55:59.130Z","level":"info","service":"pipeline-crew","msg":"step_succeeded",
 "trace_id":"3f2b…9d0f","span_id":"…","application_id":"3f2b6d4e-…","use_case":"bnpl","step":"aggregation",
 "attempts":1,"latency_ms":412.3}
```

* Alloy ships `gallio-*` containers' stdout to Loki: `level`, `service` and `step` become labels;
  `trace_id` and `application_id` become structured metadata.
  Query: `{service="pipeline-crew"} | trace_id="3f2b…9d0f"`.
* Grafana links a log line's `trace_id` to Tempo, and a Tempo span back to its logs.
* **No PII or raw payloads** (SPEC 5.2):
  * pipeline-crew's formatter drops keys such as `customer_id`, `receipt`, `features`, `payload` even if passed by mistake;
  * exceptions are logged as type + message, not tracebacks that might echo values;
  * `HTTP_LOG_BODIES=false` (Docker default) keeps the Nest request/response/outbound lines but omits bodies;
  * platform-core's score-cache log lines no longer include the customer id;
  * the collector deletes credential headers from spans; `pg` instrumentation never records parameters.

## Metrics

| Area | Series (Prometheus) | Source |
|---|---|---|
| Pipeline | `gallio_pipeline_runs_total{use_case,status}`, `gallio_pipeline_duration_seconds`, `gallio_pipeline_in_flight` | pipeline-crew |
| Per agent | `gallio_pipeline_step_duration_seconds{step}`, `…_step_retries_total`, `…_step_failures_total{error_type}` | pipeline-crew |
| Data sources | `gallio_source_requests_total{domain,institution,outcome}`, `gallio_source_request_duration_seconds` | pipeline-crew |
| Data quality | `gallio_data_quality_score{use_case}` | Validation Agent |
| Compliance | `gallio_compliance_flags_total{category,severity,code}`, `gallio_pipeline_hard_stops_total{code}` | Compliance Agent |
| Model | `gallio_credit_score`, `gallio_decisions_total{risk_segment}`, `gallio_feature_value{feature}`, `gallio_ai_core_default_probability`, `gallio_ai_core_decisions_total` | pipeline-crew, AI Core |
| LLM | `gallio_ai_core_llm_duration_seconds`, `gallio_ai_core_llm_calls_total{outcome}`, `gallio_ai_core_node_duration_seconds{node}` | AI Core |
| Audit | `gallio_audit_events_total{event_type,outcome}`, `gallio_audit_write_duration_seconds` | Audit Agent |
| Gateway | `otel_gallio_scoring_requests_total{mode,outcome}`, `otel_gallio_scoring_duration`, HTTP server metrics | platform-core (OTLP) |

Labels are bounded (product, step, domain, institution, codes). Application and customer ids are never labels.

## Dashboards (Grafana → folder "Gallio")

1. **Pipeline health**: throughput by status, p50/p95/p99, per-agent p95, retries/failures, data-source error rate and latency, hard stops and review flags, error logs.
2. **Model health**: score heatmap, median score per product, decisions by segment, approval rate, **PSI** (score and key features, last hour vs previous 24h; 0.2 = drift), data-quality distribution, P(default).
3. **LLM**: explanation calls by outcome, latency, failure rate, LangGraph node latency. Tokens and cost stay in Langfuse.
4. **Audit**: audit events by type, write failures (fail-closed), append latency, audit logs. Ledger anchoring is shown as not enabled yet.

Dashboards are generated JSON under `infra/observability/grafana/dashboards/`
and provisioned read-only. Edit a copy in the UI or change the JSON.

## Alerts (`infra/observability/alerts.yml`)

`PipelineFailureRateHigh` (>5%), `PipelineLatencyP95High` (>10s),
`DataSourceErrorRateHigh` (>20% per holder), `AuditWriteFailures` (any),
`LlmExplanationFailures` (>10%), `LowDataQualityShare` (>20% at DQ ≤ 0.6).
They show in Prometheus/Grafana; add an Alertmanager receiver to send them somewhere.

## Running services outside Docker

Set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` for the host process
and keep the observability containers up. Without that variable the Node SDK
does not start and Python services keep spans in-process (trace ids still flow).

## Not included / next steps

* Langfuse stays the cloud project configured in `.env`; self-hosting it (ClickHouse, Redis, S3) is a separate step.
* Model monitoring uses Prometheus histograms + PromQL PSI. A batch job (Evidently) against the training reference set is the next step for per-feature drift on model inputs.
* Ledger metrics (anchor latency, chain/DB mismatch) arrive with the blockchain phase.
