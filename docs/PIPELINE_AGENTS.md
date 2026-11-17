# Platform-core agent pipeline (CrewAI Flow)

Implements [SPEC section 4](../SPEC.md): platform-core's operational pipeline as
responsibility-scoped, **deterministic** agents orchestrated by a CrewAI Flow.
The decisioning boundary is unchanged: **LangGraph (AI Core) decides, CrewAI
orchestrates.** AI Core still receives the same `aggregatedData` (Payload D)
and returns the same `riskAssessment / explanation / reason`.

Blockchain anchoring (SPEC section 3) is **not** part of this change. The Audit
Agent writes an off-chain, hash-chained audit log and exposes a `LedgerAnchor`
seam that does nothing for now.

## Where it runs

```
Partner / frontend
   │  POST /v1/scoring/{useCase}  (JWT)
   ▼
platform-core (NestJS :3000)            PIPELINE_MODE=crew (Docker default) | legacy (code default)
   │  validates connection set (400s stay at the gateway)
   │  POST /internal/pipeline/run  (x-internal-token, W3C traceparent)
   ▼
pipeline-crew (FastAPI + CrewAI Flow :8100)              apps/pipeline-crew
   receive → Consent → Aggregation → Validation → Compliance → Features → Routing → finalize
               │            │                                                │
               │            └─ connector-stubs POST /v1/fetch (per source)   └─ AI Core POST /internal/score (LangGraph)
               └─ platform-core POST /internal/pipeline/consent/verify (consent rules stay in ConsentService)
   every step: OTel span + Prometheus metrics + audit row (hash chain, Postgres) + WS notification
```

CrewAI is Python-only and platform-core is NestJS, so the agents live in a
separate Python service. Consent rules are **not** duplicated: the Consent
Agent calls platform-core's internal, token-protected endpoint, which runs
`ConsentService.assertBankingReceipts` (the same code the legacy path uses).

`PIPELINE_MODE=legacy` keeps the previous in-process orchestration, so the
two paths can be compared side by side and nothing breaks for host-only `pnpm dev`.

## Agents

| Agent (class) | Responsibility | Input → Output (Pydantic, `app/schemas.py`) | Retries |
|---|---|---|---|
| **Orchestrator** (`flow/orchestrator.py`) | Runs the Flow, owns the trace, decides retry / halt / manual review, idempotency | `ApplicationRequest` → `PipelineResult` | per step policy |
| **ConsentAgent** | Active, in-scope, unexpired consent; returns single-use AccessReceipts | `ConsentInput` → `ConsentOutput` | 2 (timeouts / 5xx) |
| **AggregationAgent** | Parallel fetch per data holder, per-source timeout + retries, consumes used receipts | `AggregationInput` → `AggregationOutput` | per source (`PIPELINE_SOURCE_MAX_RETRIES`) |
| **ValidationAgent** | Schema, mismatch, duplicates, missing domains, currency → PKR, dates → ISO, negative values, DQ score; builds Payload D | `ValidationInput` → `ValidationOutput` | – |
| **ComplianceAgent** | Sanctions (hashed watch-list), product policy limits, velocity, AML signals, low DQ | `ComplianceInput` → `ComplianceOutput` | – |
| **FeatureAgent** | DTI, DBR incl. new EMI, utilisation, net cash-flow, income stability, savings buffer, LTV (schema `pf-1.0`) | `FeatureInput` → `FeatureOutput` | – |
| **RoutingAgent** | Picks the product route and calls AI Core (LangGraph) | `RoutingInput` → `RoutingOutput` | 1 (502/503/connection) |
| **AuditAgent** | Canonical-JSON SHA-256 of each step's artefacts, appends to the hash chain | `AuditEvent` → `AuditReceipt` | – (fail closed) |
| **NotificationAgent** | Pushes step events to the UI (`WS /ws/applications/{id}`) | `PipelineEvent` → `PipelineEvent` | – |

Every agent is a plain class implementing `PlatformAgent.run(input, ctx)`
(`app/agents/base.py`). The Orchestrator's `StepRunner` adds the span, retries,
metrics, audit row and notification around it, so agents stay small and
unit-testable.

**LLM switch-over:** each agent carries a CrewAI `role / goal / backstory`;
`agent.as_crewai_agent(llm)` builds a real `crewai.Agent` from it. Nothing in
the Flow calls an LLM today; LLM-backed reasoning (SPEC phase 8) can be added
per agent without restructuring the Flow.

## Flow, outcomes and the Orchestrator's decisions

The Flow (`app/flow/pipeline_flow.py`) is a chain of `@router` steps; each
emits the next label, `halted` or `failed`.

| Outcome | When | AI Core called? | Public API (platform-core) |
|---|---|---|---|
| `completed` | All steps succeeded, no review flags | yes | 201, same body as before + `pipeline` summary |
| `manual_review` | A source was **unreachable** after retries, a compliance *review* flag (velocity, AML, credit shopping), or DQ < `PIPELINE_DQ_REVIEW_THRESHOLD` | yes | 201 with `pipeline.manualReviewRequired: true` and reasons |
| `halted` | No / revoked / expired consent | **no** | 400 `CONSENT_REQUIRED` (identical to legacy) |
| `halted` | Sanctions hit, policy limit (amount/tenure) | **no** | 201 `riskSegment: declined`, `reason: sanctions_hit` … |
| `failed` | Infrastructure failure after retries (AI Core 500/504, audit store down, all sources down) | maybe | 503 `PIPELINE_FAILED`, safe to retry with the same `x-correlation-id` |

A holder that answers but *refuses* to share (consent denied at the bank) is a
data outcome, not an outage: the domain becomes `degraded_domains` and AI Core
applies its own rules (e.g. banking missing → decline), exactly as before.

**Idempotency** (SPEC 4.4), keyed by `application_id + step`:

* A finished application (`completed`, `manual_review`, `halted`) re-submitted
  with the same correlation id returns the stored result. AI Core is not called again.
* A `failed` application re-submitted **resumes**: steps that already succeeded
  replay from the step cache (no re-fetch, receipts are not reused), and only
  the failed step onwards runs.
* Velocity counting is per application id, so retries never inflate it.

The caches are in-memory (single replica). Swap `app/stores.py` for Redis to scale out.

## Audit hash chain (off-chain)

Table `pipeline_audit_events` in `platform_core_db` (created by pipeline-crew on start):

```
entry_hash = SHA256(canonical_json(row without hashes))
row_hash   = SHA256(prev_hash || entry_hash)        # genesis prev_hash = 64 x "0"
```

* Appends are serialised with a Postgres advisory lock, so `prev_hash` is always the true head.
* Rows hold **no PII**: `subject_pseudonym = HMAC(AUDIT_PSEUDONYM_KEY, customerId)`;
  payloads are reduced to hashes; receipts are hashed, never stored.
* Events per application: `APPLICATION_RECEIVED, CONSENT_VERIFIED|CONSENT_REJECTED, DATA_FETCHED,
  DATA_VALIDATED, COMPLIANCE_SCREENED, FEATURES_BUILT, SCORE_ISSUED` (or `PIPELINE_HALTED` / `PIPELINE_FAILED`).
  `SCORE_ISSUED` carries `model_version, score, pd, risk_segment, reason_codes_hash, explanation_hash`.
* Every row carries `trace_id`, so you can jump from an audit row to the full trace (see [OBSERVABILITY.md](OBSERVABILITY.md)).
* **Fail closed:** if a row cannot be written the application fails (`AUDIT_WRITE_FAILED`)
  instead of producing a decision with no audit trail (`AUDIT_FAIL_CLOSED=true`).
* Tamper check: `GET /v1/pipeline/audit/verify` recomputes the chain and returns the first broken `sequence`.
* `anchor_tx` stays `NULL` until the ledger phase plugs a real `LedgerAnchor` in.

## Endpoints

platform-core (JWT, public):

| Method | Path | Purpose |
|---|---|---|
| POST | `/v1/scoring/{bnpl,car-loan,home-loan,sme-lending}` | unchanged; uses the pipeline when `PIPELINE_MODE=crew` |
| GET | `/v1/pipeline/applications/{correlationId}` | result + step events |
| GET | `/v1/pipeline/applications/{correlationId}/audit` | audit trail (hashes only) |
| GET | `/v1/pipeline/audit/verify` | recompute the hash chain |
| GET | `/v1/pipeline/agents` | agent registry (admin page) |

platform-core (internal, `x-internal-token`, not in Swagger, not rate-limited):
`POST /internal/pipeline/consent/verify`, `POST /internal/pipeline/consent/receipts/consume`.

pipeline-crew (internal, `x-internal-token`): `POST /internal/pipeline/run`, the read endpoints above
under `/internal/...`, `WS /ws/applications/{id}?token=…` (live progress), `GET /metrics`, `GET /health`.

## Configuration

| Variable | Where | Default |
|---|---|---|
| `PIPELINE_MODE` | platform-core | `legacy` in code, `crew` in Docker |
| `PIPELINE_CREW_URL` | platform-core | `http://localhost:8100` (Docker: `http://pipeline-crew:8100`) |
| `PIPELINE_INTERNAL_TOKEN` | both | dev placeholder; change it |
| `AUDIT_DB_DSN` | pipeline-crew | empty = in-memory chain (tests) |
| `AUDIT_PSEUDONYM_KEY` | pipeline-crew | dev placeholder; change it |
| `PIPELINE_SOURCE_TIMEOUT_MS` / `_MAX_RETRIES` | pipeline-crew | 3000 / 1 |
| `PIPELINE_AI_CORE_TIMEOUT_MS` / `_MAX_RETRIES` | pipeline-crew | 12000 / 1 |
| `PIPELINE_DQ_REVIEW_THRESHOLD` | pipeline-crew | 0.6 |
| `COMPLIANCE_POLICY_PATH` | pipeline-crew | `app/policy/compliance_policy.json` |

The compliance policy file is versioned and its hash is written into every
`COMPLIANCE_SCREENED` audit row. Sanctions entries are SHA-256 hashes of the
customer id; the two shipped entries are synthetic (`99999-9999999-9`, `NTN-9999999-9`).

## Deploying with Docker (verified)

The full stack (10 scoring providers + platform + pipeline-crew + AI Core +
observability) was brought up on Docker Desktop and passed the end-to-end
smoke test 30/30, including failure injection. Order:

```bash
cp .env.example .env
# Required in .env: real secrets. platform-core refuses to start in production with the
# default JWT_SECRET. Also set CONSENT_RECEIPT_SECRET, CONSENT_CALLBACK_SECRET,
# PIPELINE_INTERNAL_TOKEN, AUDIT_PSEUDONYM_KEY (e.g. `openssl rand -hex 32` each).
# Port clash on the host (e.g. Oracle XE on 8080)? set PLATFORM_HOST_PORT / CONNECTOR_STUB_HOST_PORT.
# If PLATFORM_HOST_PORT != 3000, also set PROVIDER_PLATFORM_CALLBACK_URL=http://gallio-platform-core:3000

pnpm providers:up:lite          # provider Postgres + 10 scoring providers
pnpm providers:init-db          # only if a provider exits with 'database "..._db" does not exist'
pnpm stack:obs                  # platform + pipeline-crew + AI Core + observability
pnpm e2e:smoke                  # 30 checks; PLATFORM_URL=http://localhost:<port> if not 3000
```

What `e2e:smoke` covers against the running containers: partner + staff auth,
real bank consent (stub OTP on the bank host), all four products through the
Flow into AI Core, trace id = correlation id, idempotent replay, missing and
revoked consent, policy limit and sanctions hard stops, a data holder stopped
mid-run (`--chaos`, routed to manual review), application status + audit trail
endpoints, hash-chain verification, one Tempo trace spanning platform-core /
pipeline-crew / connector-stubs / AI Core, Prometheus series and scrape targets,
Loki logs by `trace_id`, and the four Grafana dashboards.

Tamper check on the live chain: change any `pipeline_audit_events` row in
`platform_core_db` and `GET /v1/pipeline/audit/verify` reports that exact `sequence`.

## Running and testing

```bash
# Docker: whole platform with the agent pipeline (+ observability)
pnpm stack:obs

# pipeline-crew alone (Python 3.11)
cd apps/pipeline-crew
python -m venv .venv && .venv/Scripts/activate      # or: source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q                                           # 32 tests, no network
PIPELINE_INTERNAL_TOKEN=... uvicorn app.main:app --port 8100
```

The test suite covers every product end to end against fake platform-core /
connector-stubs / AI Core, and the SPEC section 9 failure-injection and tamper
cases: consent revoked, sanctions, holder down mid-flow (retried, then manual
review), AI Core 503 (retried), AI Core 500 then resume, idempotent replay,
audit store down (fail closed), edited audit row (detected at the right
sequence), no PII or receipts in logs or audit rows.

## Known limits (PoC)

* Single replica: idempotency cache, velocity counter, results and WebSocket fan-out are in-memory.
* Service-to-service auth is a shared token; use mTLS or signed service tokens beyond local dev (SPEC 7).
* The WebSocket accepts the internal token as a query parameter (browsers cannot set headers);
  put it behind the platform-core gateway before exposing it to end users.
* `FeatureAgent.cash_flow_volatility` is only computed when holders send a monthly series
  (they currently send averages); `net_cash_flow_ratio` is the available proxy.
