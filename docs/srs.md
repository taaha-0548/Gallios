# Software Requirements Specification (SRS)
## Open Finance Data Aggregation & AI Credit/Risk Scoring Platform

*Version 1.8 | Final Draft for Engineering Implementation*

---

## 1. Introduction

### 1.1 Purpose

This SRS specifies what the engineering team needs to build for v1 of the Open Finance Aggregation and AI Credit & Risk Scoring Platform. The platform onboards open-finance and alternative-data partners (banks, wallets, bureaus, telcos, e-commerce, utilities, FBR, etc.) under consent, aggregates their data on demand, and produces an explainable credit/risk decision for one of four use cases: **BNPL, car loan, home loan, SME lending**.

### 1.2 Scope

**Build now:**

- Platform Core (NestJS): gateway, auth, rate limiting, connection-list validation, connector stub client.
- AI Core (FastAPI): LangGraph orchestrator, hybrid rules+ML scoring on aggregated data, LLM explainability.
- Four API endpoints, one per use case, all sitting on the same gateway and the same underlying graph.
- Docker Compose local dev environment.
- Shared `packages/use-case-config` consumed by Platform Core and AI Core (§4.1).
- Langfuse tracing + structured logging on every request.
- Redis on Platform Core: hash of aggregated data → cached score, explanation, and reason (skip AI Core when inputs unchanged).

**Do not build now** (explicitly out of scope, not "phase 2" — do not design around them either):

- Any persistent database (Postgres, warehouse, etc.). Redis is in scope **only** as a derived-result cache keyed by input hash — not as a store for raw partner payloads.
- Kafka or any message broker.
- Self-healing infrastructure (circuit breakers, auto-recovery agents).
- Real partner integrations — v1 uses **Gallios provider Nest apps** (`POST /api/export` + Postgres per institution; production: holder-hosted export APIs).
- Multi-tenant billing, autoscaling, Kubernetes.

**Do not overengineer:** the graph, config, and module structure below are sized for exactly four use cases and eight stub connectors. Don't build a plugin system, a rules DSL, or a generic connector marketplace — a config dict and a handful of if statements are the correct amount of abstraction here. Add structure when a fifth use case or a real integration actually demands it, not before.

### 1.3 Definitions

| Term | Meaning |
|---|---|
| Platform Core | NestJS service: gateway, auth, rate limiting, connection validation, connector stub client |
| AI Core | FastAPI service: LangGraph orchestration, scoring, explainability |
| Aggregated data | Normalized, merged connector outputs assembled in Platform Core before scoring |
| Input hash | Stable digest (e.g. SHA-256) of canonical JSON for `use_case`, `rules_variant`, `model_variant`, and `aggregatedData`; cache key when inputs and scoring logic version are unchanged |
| holderStatus | Per-institution outcome from connector/stub: `accountMatch`, `sharingAllowed`, `denialReason` (e.g. `consent_failed`) |
| Primary subject ID | Stable customer identifier sent to data holders (`customerId` on the public API — e.g. national ID, tax ID, or platform pseudonym mapped at the partner) |
| Data holder connection | Partner-declared `{ domain, institutionId }` to fetch for this request — **no bank URL on the public API**; partner is responsible for prior user consent |
| Connector stub API | Internal Gallios service: `POST /v1/fetch` with `domain` + `institutionId` + `customerId`; routes to **holder HTTP** and returns a normalized fragment. **No consent token** — holder reports outcome in `holderStatus` |
| Institution | Label for a data holder within a domain (e.g. `hbl` under `banking`) |
| Data holder | External institution; v1 reached via **connector stub API** using `domain` + `institutionId` |
| Platform partner | Holds user consents off-platform and calls Gallios with `customerId` and `{ domain, institutionId }` list the user authorized for this scoring request |
| USE_CASE_CONFIG | Shared config (§4.1) listing per use case: `domains`, `rules_variant`, `model_variant` |
| Orchestrator | The LangGraph entry point that runs rules + ML in parallel, then aggregation and explainability |
| Connector stub | Gallios **connector-stubs** service: `POST /v1/fetch` → registry → **Gallios provider** `POST /api/export` (see [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md)) |
| Data domain | One consent-backed source type (e.g. banking, telco); stable config key maps to a human label |
| Hard-stop | A deterministic rule that overrides the ML score outright |
| SRP | Single Responsibility Principle |

---

## 2. Overall Description

### 2.1 Product Perspective

Two external-facing parties: **data-sharing partners** (e-commerce, utilities, telcos, investments, banks, wallets, credit bureaus, FBR — all stubbed in v1) and **scoring consumers / platform partners** (a BNPL checkout, a dealership financing tool, a mortgage underwriting system, an SME lending product) who each call their own API endpoint but share the same backend engine.

### 2.2 Design Constraints

- No customer-data database — scoring inputs are not persisted. Redis may cache **derived** outcomes (score, explanation, reason) keyed by input hash so identical aggregated data reuses the same result.
- No message broker — Platform Core and AI Core talk over direct synchronous HTTP.
- All connectors are mocked/stubbed.
- SRP at module level throughout.
- Fully Dockerized for local dev.
- Every request fully traced (Langfuse) and logged (structured logger), independent of each other.

### 2.3 Connection list and data-holder flow (v1 assumptions)

**Product assumption:** the **platform partner** has already collected open-finance consent from the user (which banks/wallets/bureau/etc. may share data, for which **service** — BNPL, car loan, etc.). The partner calls Gallios with **`customerId`** and **`dataHolderConnections`** — the **`{ domain, institutionId }`** pairs to use for this request. Gallios **does not** accept a consent token on the scoring API or forward consent to the connector stub API; the partner attests the list is correct, and **each institution** reports consent/sharing outcome in the normalized response.

| Layer | Who | What happens |
|---|---|---|
| **Connection list** | Platform Core | Ensures **`dataHolderConnections`** covers every domain in `USE_CASE_CONFIG[use_case].domains`; domains must be valid for the use case. Gaps or invalid domains → **400**. |
| **Consent / sharing** | Connector stub API / live data holder | Fetches for `customerId` at `institutionId`; returns data or **`holderStatus`** with `sharingAllowed: false` (e.g. `denialReason: "consent_failed"`) → **`degraded_domains`**. |

**Which holders are queried:**

1. Only **`{ domain, institutionId }`** pairs from **`dataHolderConnections`** on the scoring request.
2. Every domain in `USE_CASE_CONFIG[use_case].domains` must appear **at least once** in that list.
3. Platform Core routes each pair to the **connector stub API** (env `CONNECTOR_STUB_BASE_URL`, e.g. `POST /v1/fetch`) — not to ad-hoc partner-supplied bank URLs on the scoring request.

**End-to-end scoring path:** partner POST scoring → auth + connection list → parallel **connector stub API** calls → **aggregatedData** → hash + Redis → on miss AI Core → cache → **riskAssessment**, **explanation**, **reason** (§3.1, §7.1).

---

## 3. High-Level Architecture

```
Scoring consumer ──▶ PLATFORM CORE (NestJS)
                       ├─ API Gateway (4 routes, one per use case)
                       ├─ Auth (JWT / API key)
                       ├─ Rate Limiting Middleware
                       ├─ Connection list validation (use case domains)
                       ├─ AggregationService
                       │     ├─ parallel fetch → DATA PARTNER APIs (§4.3.1)
                       │     └─ merge → aggregatedData
                       └─ Score cache (Redis)
                              ├─ hash(use_case, rules_variant, model_variant, aggregatedData)
                              ├─ cache HIT  → return score + explanation + reason
                              └─ cache MISS → sync HTTP POST /internal/score
                                     ▼
                                AI CORE (FastAPI)
                                ├─ LangGraph (use_case → rules_variant + model_variant)
                                ├─ Rules Engine (deterministic, on aggregatedData)
                                ├─ ML Model (per use-case variant)
                                ├─ Score Aggregator
                                └─ LLM Explainability Agent

DATA CONNECTOR STUB API ◀── Platform Core: domain + institutionId + customerId
(v1 Gallios provider HTTP + Postgres per institution)  registry → *-server POST /api/export — not partner URLs on scoring API
```

### 3.1 System design diagrams

The diagrams below are the canonical v1 architecture: **three Gallios runtime services** (Platform Core, AI Core, connector-stubs), Redis for derived score cache only, sync HTTP between Platform Core and AI Core, connector-stubs as the data-holder boundary in v1, and Langfuse for tracing.

**How each diagram maps to the flow (§2.3):**

| Diagram | Level | What it shows | What it omits (see elsewhere) |
|---|---|---|---|
| System context | C4 / context | Who calls Gallios; Gallios fetches partner domains | Redis, AI Core, dataHolderConnections, cache |
| Container view | Deploy + modules | Fetch → hash → Redis **GET**; **hit** → GW vs **miss** → AI Core → SET → GW | Per-institution IDs; LangGraph internals simplified |
| Sequence | Request order | Full path including cache hit/miss and LLM | Exact JSON field names (§7.1) |
| LangGraph | AI Core only | Rules + ML after aggregatedData arrives | No partner fetch (by design) |
| Docker | Local processes | **Two compose projects:** `gallio-providers` (Postgres :5434 + 28 providers) + `gallio` (platform-core, connector-stubs, redis); ai-core optional Phase 2 | [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) |

**Order rule (all detailed flows):** auth + connection list → **fetch institutions** → **aggregate** → **hash** → Redis → (miss) AI Core → cache → response. Cache **hit** still runs fetch+aggregate+hash; only AI Core is skipped.

#### System context

```mermaid
flowchart TB
  subgraph consumers [Scoring consumers]
    BNPL[BNPL checkout]
    CAR[Car loan / dealership]
    HOME[Home loan / mortgage]
    SME[SME lending product]
  end

  subgraph partners [Data partners — stubbed in v1]
    P1[E-commerce]
    P2[Utilities]
    P3[Telco]
    P4[Investment]
    P5[Banking]
    P6[Wallets]
    P7[Credit bureau]
    P8[FBR]
  end

  GALLIO[Gallios platform]

  BNPL --> GALLIO
  CAR --> GALLIO
  HOME --> GALLIO
  SME --> GALLIO

  GALLIO -. institution fetch .-> partners
```

#### Container view (services & data stores)

**Boundary note:** **Platform Core**, **AI Core**, and **Redis** are Gallios services you ship in Compose. **Data partner APIs** are **Gallios export endpoints** in PoC (`apps/*-service`, one container per institution; production: holder-hosted HTTPS). Platform Core reaches them only via **connector-stubs** (`CONNECTOR_STUB_BASE_URL`). **Scoring consumers** call the public API. **LLM** and **Langfuse** are third-party SaaS.

```mermaid
flowchart TB
  CLIENT[Scoring consumer\nBNPL / car / home / SME client]

  subgraph gallio [Gallios platform — deploy]
    subgraph platform_core [Platform Core — NestJS]
      GW[Gateway: auth, rate limit, connections]
      AGG[AggregationService]
      HASH[Input hash]
      CACHE[ScoreCacheService]
      GW --> AGG
    end

    subgraph ai_core [AI Core — FastAPI]
      API["/internal/score"]
      LG[LangGraph orchestrator]
      RULES[Rules engine]
      ML[ML model]
      AGGSC[Score aggregator]
      EXP[LLM explainability]
      API --> LG
      LG --> RULES
      LG --> ML
      RULES --> AGGSC
      ML --> AGGSC
      AGGSC --> EXP
      EXP --> API
    end

    REDIS[(Redis — score cache only)]
  end

  subgraph data_partners [Connector stub API — v1]
    direction TB
    STUBS["connector-stubs POST /v1/fetch\n→ registry → holder API → Postgres"]
  end

  subgraph third_party [Third-party SaaS]
    LLM[LLM provider API]
    LF[(Langfuse)]
  end

  CLIENT -->|POST /v1/scoring/*| GW
  AGG -->|domain institutionId customerId| STUBS
  STUBS -->|domain payloads| AGG
  AGG --> HASH
  HASH --> CACHE
  CACHE <-->|GET| REDIS
  CACHE --> HIT{cache hit?}
  HIT -->|yes| GW
  HIT -->|no| API
  API -->|aggregatedData| LG
  EXP --> LLM
  API -->|score outcome| CACHE
  CACHE -->|SET| REDIS
  CACHE -->|return fresh score| GW
  GW -->|200 riskAssessment explanation reason| CLIENT
  GW -. traces/logs .-> LF
  API -. traces/logs .-> LF
```

**Cache paths (both run fetch → aggregate → hash first; §2.3 order rule):**

| Outcome | Path |
|---------|------|
| **Hit** | After GET → **yes** → **GW** → client (AI Core not called) |
| **Miss** | After GET → **no** → AI Core → SET in Redis → **return fresh score** → **GW** → client |

#### End-to-end request flow

```mermaid
sequenceDiagram
  autonumber
  participant C as Scoring consumer
  participant PC as Platform Core
  participant ST as Connector stub API
  participant R as Redis
  participant AC as AI Core
  participant LLM as LLM provider

  C->>PC: POST scoring customerId connections
  PC->>PC: Auth validate connection list
  PC->>ST: POST fetch per domain and institutionId
  Note over ST: Holder checks subject sharing consent. Denials in holderStatus.
  ST-->>PC: Domain payloads and degraded_domains
  PC->>PC: Build aggregatedData
  PC->>PC: Hash includes use case and scoring variants
  PC->>R: GET score_cache

  alt Cache hit
    R-->>PC: riskAssessment explanation reason
    PC-->>C: 200 cached outcome
  else Cache miss
    R-->>PC: miss
    PC->>AC: POST internal score with aggregatedData
    par Rules and ML
      AC->>AC: Rules engine
      AC->>AC: ML model
    end
    AC->>AC: Hybrid score and reason
    AC->>LLM: Explainability from score and flags
    LLM-->>AC: explanation
    AC-->>PC: riskAssessment explanation reason
    PC->>R: SET score_cache with TTL
    PC-->>C: 200 outcome
  end
```

#### AI Core scoring pipeline (LangGraph)

```mermaid
flowchart LR
  IN[aggregatedData and use_case] --> PAR{{parallel}}
  PAR --> RE[Rules engine]
  PAR --> ML[ML model]
  RE --> SA[Score aggregator]
  ML --> SA
  SA --> RS[hybrid_score and reason]
  RS --> EA[Explainability agent]
  EA --> OUT[explanation and response]
```

#### Local deployment (Docker Compose)

Phase 1 default: **no AI Core container** — use `AI_CORE_STUB_MODE=golden` on Platform Core. See [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md).

```mermaid
flowchart TB
  DEV[Engineer / API client]
  subgraph compose [docker-compose]
    PC[platform-core :3000]
    ST[connector-stubs :8080]
    RD[redis :6379]
    PG[(postgres)]
    H1[holder-api x N institutions]
  end
  DEV --> PC
  PC --> ST
  PC --> RD
  ST --> H1
  H1 --> PG
  PC -. Phase 2 .-> AC[ai-core :8000]
```

**Why split this way:** Platform Core changes when you onboard a partner or tighten a security policy. AI Core changes when you retrain a model or adjust rules/ML. Keeping them separate means a model change never touches gateway code and vice versa.

**Why aggregate in Platform Core:** connector fetch, latency simulation, and domain merge belong with the gateway. AI Core receives one **aggregated data** payload per request and only runs calculation + explainability — no second fetch path inside the graph.

**Why Redis after aggregation:** hashing `aggregatedData` plus scoring variants is cheap; rules + ML + LLM are not. If the canonical hash matches a prior request, the score, explanation, and reason are unchanged by definition, so Platform Core can return the cached outcome without calling AI Core.

**Why sync HTTP, no queue:** one request in, one response out. A queue adds real value once you need retries, backpressure, or multi-consumer fan-out — none of which v1 needs. Don't build it speculatively.

---

## 4. LangGraph Orchestration — Low-Level Design

### 4.1 Use-case configuration (single source of truth)

**Data domains (v1):** every connector stub and every key in `aggregatedData` uses these stable identifiers:

| Config key | Partner / source type | Notes |
|---|---|---|
| `ecommerce` | E-Commerce Platforms | Order/spend patterns, merchant activity |
| `utility` | Utility Payments | Bill pay history, utility account standing |
| `telco` | Telco Data | Subscription tenure, payment behavior |
| `investment` | Investment Data | Holdings, contributions, volatility signals |
| `banking` | Banking Data | **Highest priority** — core cashflow, balances, DTI inputs |
| `wallet` | Digital Wallets | Wallet inflows/outflows, P2P and merchant spend |
| `bureau` | Credit Bureau Data | Tradelines, delinquency, utilization |
| `fbr` | FBR Data | Tax / compliance signals (especially SME) |

**Banking priority:** in `AggregationService`, the banking stub is treated as mandatory for scoring quality — longer allowed wait vs optional domains, surfaced first in logs/traces, and a banking timeout/error is always listed in `degraded_domains` with weight in rules (e.g. stricter outcome or manual-review flag). Other domains may degrade without blocking the HTTP response.

Every difference between the four use cases — which domains to fetch, which rules variant applies, which model artifact to load — lives in **one config dict**, not scattered across the codebase:

```python
USE_CASE_CONFIG = {
    "bnpl": {
        "domains": ["banking", "wallet", "bureau", "telco"],
        "rules_variant": "bnpl",
        "model_variant": "bnpl_ml_v4",
    },
    "car_loan": {
        "domains": ["banking", "bureau", "fbr"],
        "rules_variant": "car_loan",
        "model_variant": "car_loan_ml_v4",
    },
    "home_loan": {
        "domains": ["banking", "bureau", "fbr", "utility", "investment"],
        "rules_variant": "home_loan",
        "model_variant": "home_loan_ml_v4",
    },
    "sme_lending": {
        "domains": ["banking", "bureau", "fbr", "ecommerce", "utility"],
        "rules_variant": "sme_lending",
        "model_variant": "sme_lending_ml_v4",
    },
}
```

**Authority for domain lists:** provider tables and columns per use case are defined in [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) against the eight schemas in [provider_db_diagrams.md](./provider_db_diagrams.md). `USE_CASE_CONFIG.domains` is the Gallios domain-key projection of those provider sets (not every provider is used by every use case).

**Why this matters:** car loan and SME lending overlap on `banking`, `bureau`, and `fbr` but SME also pulls `ecommerce` + `utility` and both must use different rules and model artifacts. If that distinction lived only inside `if use_case == "car_loan"` branches deep in the rules engine, it would be invisible and easy to break. Keeping it in one config makes the difference explicit and testable, and adding a fifth use case is a new dict entry, not new graph wiring.

**Shared ownership (required):** `USE_CASE_CONFIG` must exist in **one place** in the repo and be consumed by both services so domain lists never drift:

```
packages/use-case-config/
  use_case_config.json    # canonical file (or .ts/.py re-export — team picks one)
```

- **Platform Core** imports it for `AggregationService` (which domains to fetch) and `ScoreCacheService` (which `rules_variant` / `model_variant` to include in the cache hash).
- **AI Core** imports the same file for rules/ML variant selection.
- CI must fail if copies diverge — no hand-maintained duplicate dicts in `platform-core` and `ai-core`.

v1 stub: mount or copy the package into both Docker images at build time; no runtime config server.

### 4.2 State schema

AI Core does not fetch partner data in v1. Platform Core POSTs **aggregated data** on `/internal/score`; the graph state carries that payload through scoring and explainability.

```python
from typing import TypedDict, Literal

class GraphState(TypedDict):
    correlation_id: str
    use_case: Literal["bnpl", "car_loan", "home_loan", "sme_lending"]
    aggregated_data: dict  # merged connector outputs + metadata (e.g. degraded_domains)
    rules_output: dict
    ml_output: dict
    hybrid_score: dict
    explanation: str
    reason: str  # deterministic summary (rules outcome, hard_stop, primary flags)
```

### 4.3 Platform Core aggregation (before AI Core)

`AggregationService` validates connections (§4.3.1, §5.2), then for each `{ domain, institutionId }` calls the **connector stub API** in parallel (per-call timeout, e.g. 3s). It builds **aggregated data**:

- Per-domain payloads under stable keys (`banking`, `wallet`, `bureau`, … — see §4.1). When multiple institutions exist for one domain (e.g. two wallets), merge into a stable shape (§4.3.1).
- Each payload should include **`institutionId`** (and optionally `accountMatch: true|false` from the holder) for traceability and rules.
- `degraded_domains`: any domain where all targeted institution calls timed out, errored, or denied sharing — input to the rules engine, not a silent failure.
- Optional correlation metadata echoed from the gateway.

A failed institution call never aborts the HTTP request unless the connection list or routing is invalid upfront; missing data or consent denial at a holder is itself a signal in `aggregated_data` / `degraded_domains`.

**Banking degradation (v1 default):** if `banking` was requested for this use case (in the connection list ∩ config domain list) and banking ends up in `degraded_domains`, the rules engine **must** treat that as a material failure — default **`hard_stop`** with reason `banking_data_unavailable` and `riskSegment` `declined`. Product may relax this for specific use cases (see §12 home loan); until then, implement the default everywhere.

**Home loan specific note:** this use case fans out to five domains (`banking`, `bureau`, `fbr`, `utility`, `investment`). Decide whether missing non-banking domains should force manual review rather than an automated decision (see §12).

#### 4.3.1 Data holder connections and connector stub API

**Request input (from platform partner):**

- **`customerId`** — primary subject ID (same id the partner uses with data holders).
- **`dataHolderConnections`** — non-empty array of **only**:

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" },
    { "domain": "wallet", "institutionId": "sadapay" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "telco", "institutionId": "jazz" }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `domain` | yes | §4.1 config key |
| `institutionId` | yes | Holder id (stub routing) |

**No `consentToken` on the public scoring API.** Partner legal/UX owns consent; Gallios routes on the connection list only.

**No `endpoint` on the public scoring API.** Platform Core calls the internal **connector stub API**:

```http
POST {CONNECTOR_STUB_BASE_URL}/v1/fetch
Content-Type: application/json

{
  "correlationId": "…",
  "customerId": "…",
  "domain": "banking",
  "institutionId": "hbl",
  "useCase": "bnpl"
}
```

The stub service (or live adapter behind it) validates sharing/consent for that subject at that institution and returns a normalized fragment with **`holderStatus`** (`sharingAllowed`, `denialReason` e.g. `consent_failed`). Partner platforms do not pass bank URLs or consent proofs to Gallios.

**Validation before fetch:**

1. `dataHolderConnections` covers every `domain` in `USE_CASE_CONFIG[use_case].domains`.
2. No `domain` outside the use-case list (**400**).
3. Dedupe identical `(domain, institutionId)` pairs.

**Example (BNPL):** partner already has consents for HBL, JazzCash, SadaPay, bureau, and telco → five `{ domain, institutionId }` entries → five stub API calls in parallel.

**Aggregated shape:** canonical **`institutions[]`** per domain — see [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md) and [packages/fixtures/aggregated/bnpl_golden.json](../packages/fixtures/aggregated/bnpl_golden.json) (BNPL example with two wallets).

```json
"wallet": {
  "institutions": [
    { "institutionId": "jazzcash", "holderStatus": {}, "features": {} },
    { "institutionId": "sadapay", "holderStatus": {}, "features": {} }
  ],
  "rollup": { "institutionCount": 2, "totalAvgBalance": 0 }
}
```

Exact `features` fields must be **stable** for cache hashing and model inputs.

**Multi-institution:** one stub fetch per `{ domain, institutionId }`; merge into `institutions[]` per domain — see [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md).

### 4.4 Redis score cache (Platform Core)

After `aggregatedData` is assembled and **before** calling AI Core:

1. Load `rules_variant` and `model_variant` from `USE_CASE_CONFIG[use_case]`.
2. Compute `input_hash = SHA-256(canonical_json({ "use_case", "rules_variant", "model_variant", "aggregatedData" }))` (sorted keys, stable serialization). Including variants invalidates cache when rules or model artifacts change even if partner data is identical.
3. `GET score_cache:{input_hash}` from Redis.
4. **Hit:** return cached `riskAssessment`, `explanation`, and `reason` immediately (same inputs and scoring variants ⇒ same outputs).
5. **Miss:** call AI Core, then `SET` the response fields with a TTL (team picks default, e.g. 24h).

Cache stores only derived fields — never raw connector blobs. If Redis is unavailable, v1 may either fail closed (503) or bypass cache and always call AI Core; pick one behavior and document it in env config.

### 4.5 Aggregated data → Rules + ML (parallel, pure functions)

```python
async def rules_engine(state: GraphState) -> dict:
    variant = USE_CASE_CONFIG[state["use_case"]]["rules_variant"]
    return {"rules_output": apply_rules(variant, state["aggregated_data"])}

async def ml_model(state: GraphState) -> dict:
    variant = USE_CASE_CONFIG[state["use_case"]]["model_variant"]
    return {"ml_output": run_model(variant, state["aggregated_data"])}
```

Both run concurrently off the same aggregated data, neither depends on the other, both are pure functions — trivially unit-testable without spinning up the graph.

### 4.6 Score aggregation and explainability

```python
async def score_aggregator(state: GraphState) -> dict:
    rules, ml = state["rules_output"], state["ml_output"]
    credit_score = 0 if rules["hard_stop"] else ml["credit_score"]
    reason = rules.get("primary_reason") or rules.get("hard_stop_reason") or "model_assessment"
    return {"hybrid_score": {
        "creditScore": credit_score,
        "riskSegment": "declined" if rules["hard_stop"] else segment(ml["default_probability"]),
        "flags": rules["flags"],
        # ... see §7.2 for the full schema
    }, "reason": reason}

async def explainability_agent(state: GraphState) -> dict:
    explanation = await generate_explanation(state["hybrid_score"])  # not raw aggregated data
    return {"explanation": explanation}
```

The rules engine's `hard_stop` always wins over the ML score — a deterministic "no" should never be overridden by a model. The LLM only ever sees the hybrid score and its named flags, never the raw aggregated payload — this bounds cost and stops it from inventing explanations grounded in data it wasn't meant to reason about. **Reason** is deterministic (from rules / flags) and is cached alongside score and explanation in Redis.

### 4.7 Graph compilation

```python
graph = builder.compile()  # no checkpointer — graph state is per request only
```

Entry: `START → [rules_engine, ml_model] (parallel) → score_aggregator → explainability_agent → END`. No partner fetch nodes inside AI Core in v1.

Nothing persists between requests inside AI Core. Platform Core Redis holds optional cross-request cache of outcomes keyed by input hash.

### 4.8 Tracing

```python
from langfuse.callback import CallbackHandler

async def run_scoring(correlation_id, use_case, aggregated_data):
    handler = CallbackHandler(session_id=correlation_id)
    initial_state = {
        "correlation_id": correlation_id,
        "use_case": use_case,
        "aggregated_data": aggregated_data,
    }
    return await asyncio.wait_for(
        graph.ainvoke(initial_state, config={"callbacks": [handler]}),
        timeout=8.0,
    )
```

Tracing is attached once, at invocation — no node imports Langfuse directly. Connector stubs use a per-domain timeout in Platform Core (e.g. 3s); AI Core has an independent 8s deadline for rules + ML + LLM.

**End-to-end latency budget (Platform Core):** the gateway should enforce a single client-facing deadline (recommended **15s** for BNPL/car/SME, **30s** for home loan) covering connection validation, connector fan-out, Redis, and AI Core. Align the Platform Core → AI Core HTTP client timeout (§6) so the outer deadline fires before unbounded waits.

---

## 5. Functional Requirements

### 5.1 Connector Stubs (Platform Core)

- **FR-1:** Eight domain connector **types** in §4.1 — each routes to one or more **institution** implementations (stub or HTTP) behind a shared port so real integrations can replace stubs without changing `AggregationService`.
- **FR-1a:** Banking institution calls are **highest priority** in aggregation (see §4.1); banking domain failure must always appear in `degraded_domains` and drive rules accordingly.
- **FR-1b:** v1 simulates each institution as a **Gallios provider API** (`apps/*-service`, **28** containers) backed by a **dedicated Postgres database** (`bank001_db` … `eco003_db`; schema via TypeORM in `libs/provider-common`). Connector-stubs resolves `(domain, institutionId)` via [institution-registry.json](../infra/docker/institution-registry.json) and calls **`POST /api/export`** with `x-api-key`; `@gallio/export-to-features` maps export JSON to **`holderStatus` + `features`**. Legacy `apps/data-holder-api` is deprecated. See [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md).
- **FR-2:** Configurable simulated latency (100–500ms) per stub.

### 5.2 Scoring request (connection list)

- **FR-3:** Every scoring request must include **`customerId`** and non-empty **`dataHolderConnections`**; missing either → **400**.
- **FR-3a:** Platform Core fetches **only** pairs in `dataHolderConnections`; each `domain` ∈ `USE_CASE_CONFIG[use_case].domains`.
- **FR-3b:** If any use-case-required **domain** is missing from `dataHolderConnections`, or any `domain` is not allowed for the use case → **400** (do not partially score silently).
- **FR-3c:** Each fetch → **`POST {CONNECTOR_STUB_BASE_URL}/v1/fetch`** with `customerId`, `domain`, `institutionId`, `useCase`, `correlationId` — **no consent field**. Holder/stub returns consent or sharing denial in **`holderStatus`**.
- **FR-3d:** Do not persist `dataHolderConnections` or raw holder payloads beyond the request (Redis derived cache only, §4.4).

### 5.3 Aggregation

- **FR-4:** Platform Core validates connections, calls connector stub API per pair, merges **aggregated data** for AI Core.

### 5.4 Score cache (Redis)

- **FR-4a:** After aggregation, Platform Core computes a stable hash of `use_case`, `rules_variant`, `model_variant`, and canonical `aggregatedData` (§4.4).
- **FR-4b:** On hash match in Redis, return cached `riskAssessment`, `explanation`, and `reason` without calling AI Core.
- **FR-4c:** On miss, call AI Core, persist the three fields under `score_cache:{input_hash}` with TTL, then return.

### 5.5 Scoring

- **FR-5:** System computes a deterministic rules assessment (§4.5) per the use case's `rules_variant`, using **aggregated data** from Platform Core, including the banking degradation default (§4.3).
- **FR-6:** System computes an ML assessment per the use case's `model_variant`, on the same aggregated data.
- **FR-7:** Rules `hard_stop` overrides the ML-derived credit score.
- **FR-8:** LLM generates an explanation grounded only in the hybrid score + named flags; **reason** is derived deterministically from rules output and returned with the public response.

### 5.6 Use Cases

- **FR-9:** Four use cases supported at launch: BNPL, car loan, home loan, SME lending — each with its own API route and its own `USE_CASE_CONFIG` entry in the shared package (§4.1).
- **FR-10:** Car loan and SME lending must use distinct `rules_variant` and `model_variant` values even when they share domains (both use `banking`, `bureau`, `fbr`) — this is not optional, see §4.1.
- **FR-11:** Both services must load `USE_CASE_CONFIG` only from `packages/use-case-config` — no duplicated inline config (§4.1).

### 5.7 Auth & Rate Limiting

- **FR-12:** API Key + JWT (client-credentials style), scoped per partner per use case.
- **FR-13:** Basic per-key rate limit (fixed window or token bucket); over-limit → 429. No advanced throttling/backpressure in v1.

### 5.8 Logging & Tracing

- **FR-14:** Every request gets a correlation ID at the gateway, propagated to AI Core and into every Langfuse span.
- **FR-15:** Every connector call, cache hit/miss, rule evaluation, model inference, and LLM call is logged and traced.

---

## 6. Non-Functional Requirements

- **Modularity:** every module has one reason to change (see §9 for the concrete breakdown).
- **Statelessness:** AI Core remains stateless per request. Platform Core may use Redis only for derived score cache keyed by input hash (§4.4).
- **Security:** HTTPS/TLS outside local dev; all secrets via environment variables.
- **Latency & reliability:** Platform Core enforces per-route client deadlines (§4.8). Inter-service call to AI Core: **12s** timeout + at most one retry on transient failure, only when the outer client deadline still allows — avoid duplicate scoring work on BNPL. No circuit breakers in v1.
- **Observability:** 100% of requests produce a complete trace + log trail sufficient to reconstruct what was fetched, what fired, what the model output, and what was explained.
- **Portability:** `docker-compose up` with `.env` values is the entire setup.

---

## 7. External Interfaces

### 7.1 Public API (Platform Core)

| Method | Endpoint | Use case |
|---|---|---|
| POST | `/v1/auth/token` | Get a JWT |
| POST | `/v1/scoring/bnpl` | BNPL |
| POST | `/v1/scoring/car-loan` | Car loan |
| POST | `/v1/scoring/home-loan` | Home loan |
| POST | `/v1/scoring/sme-lending` | SME lending |
| GET | `/v1/health` | Liveness |

**Request:**
```json
{
  "customerId": "string",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" }
  ]
}
```

- **`customerId`** — partner’s subject id for holder calls; Gallios does not prompt the end user.
- **`dataHolderConnections`** — `{ domain, institutionId }` only; must cover all domains for the use case (§4.3.1). Partner is responsible for prior user consent for these holders.

**Response:**
```json
{
  "correlationId": "uuid",
  "riskAssessment": { "...": "see §7.2" },
  "explanation": "string",
  "reason": "string"
}
```

### 7.2 Hybrid Score Output Schema

```json
{
  "creditScore": "number",
  "alternativeCreditScore": "number | null",
  "cashFlowScore": "number | null",
  "incomeStabilityScore": "number | null",
  "spendingBehaviourScore": "number | null",
  "businessHealthScore": "number | null",
  "smeCreditScore": "number | null",
  "debtBurdenRatio": "number",
  "defaultProbability": "number",
  "recommendedCreditLimit": "number | null",
  "recommendedLoanTenure": "string | null",
  "riskSegment": "low_risk | medium_risk | high_risk | declined",
  "flags": ["string"],
  "explainableDecisionFactors": ["string"]
}
```

Not every field is populated by every use case — BNPL populates `recommendedCreditLimit`, not tenure; home loan/car loan populate tenure; SME lending populates `smeCreditScore` and `businessHealthScore` as primary fields. Null unused fields rather than omitting them, so consumers have one stable response shape across all four APIs.

### 7.3 Internal API (Platform Core → AI Core)

**Naming:** public JSON uses **camelCase**; AI Core graph state uses **snake_case** (`aggregated_data`). Platform Core maps at the HTTP boundary.

| Method | Endpoint | Body |
|---|---|---|
| POST | `/internal/score` | See below |

**Request body (JSON):**

```json
{
  "correlationId": "uuid",
  "use_case": "bnpl | car_loan | home_loan | sme_lending",
  "aggregatedData": { "banking": {}, "degraded_domains": [], "...": "..." }
}
```

**Response body (JSON):**

```json
{
  "riskAssessment": { "...": "§7.2 hybrid score fields" },
  "explanation": "string",
  "reason": "string"
}
```

**Mapping:** LangGraph `hybrid_score` (snake_case keys internally) is serialized to **`riskAssessment`** (camelCase per §7.2) in the HTTP response. Platform Core caches and returns the same three top-level fields to the public client (§7.1).

---

## 8. Per-Use-Case Technical Walkthrough

All **domains fetched** rows refer to **domain types** from §4.1. Holders are invoked only via **`dataHolderConnections`** (§4.3.1). The partner must supply connections covering each required domain.

**BNPL example:** partner already holds consents → sends five `{ domain, institutionId }` pairs (banking + two wallets + bureau + telco) → Platform Core calls connector stub API five times → aggregate → score.

| | **BNPL** | **Car loan** | **Home loan** | **SME lending** |
|---|---|---|---|---|
| **Domains fetched** | banking, wallet, bureau, telco | banking, bureau, fbr | banking, bureau, fbr, utility, investment | banking, bureau, fbr, ecommerce, utility |
| **Rules variant** | `bnpl` — light DTI check, delinquency flag | `car_loan` — stricter DTI, credit-utilization ceiling | `home_loan` — strictest DTI + employment-stability check | `sme_lending` — revenue volatility, **FBR** / tax-compliance flags |
| **Model variant** | `bnpl_v1` — weights wallet, telco tenure/bills | `car_loan_v1` — weights bureau, FBR income | `home_loan_v1` — banking-led + FBR, utility, investment | `sme_lending_v1` — weights FBR, utility, ecommerce business cash flow |
| **Primary output** | `recommendedCreditLimit`, `riskSegment` | `creditScore`, `recommendedLoanTenure` | `debtBurdenRatio`, full `explainableDecisionFactors` | `smeCreditScore`, `businessHealthScore` |
| **Explanation depth** | Terse — may reach the end customer | Fuller — internal financing officer | Fullest — underwriter needs every factor | Business-framed, not personal-framed |
| **Latency sensitivity** | Highest (checkout-time) | Moderate | Lowest priority (underwriting is not real-time) | Moderate |
| **Provider DB source** | [use case → DB mapping](./use%20case%20to%20db%20mapping.md) §1–4 | same | same | same |

**Team note:** car loan and SME lending both rely on **banking**, **bureau**, and **fbr** but SME also pulls **ecommerce** + **utility**; they must never share a `rules_variant` or `model_variant`. Test that boundary explicitly.

---

## 9. Module Design (SRP)

### Platform Core (NestJS)

| Module | Responsibility |
|---|---|
| `GatewayModule` | Route requests to controllers |
| `AuthModule` | Issue/validate JWT + API keys |
| `RateLimitMiddleware` | Per-key request limits |
| `ConnectionsModule` | Validate `dataHolderConnections` vs `USE_CASE_CONFIG` for the route (FR-3) |
| `ConnectorsModule` | `ConnectorStubClient` → `POST {CONNECTOR_STUB_BASE_URL}/v1/fetch` per `{ domain, institutionId }` |
| `ConnectorStubClient` | HTTP client to internal stub API (or in-process adapter in minimal dev) |
| `UseCaseConfigModule` | Loads shared `packages/use-case-config` (read-only) |
| `AggregationService` | Assemble connector outputs into **aggregated data** (config ∩ connection list) |
| `ScoreCacheService` | Hash `use_case` + variants + `aggregatedData`; Redis get/set |
| `AiCoreClient` | HTTP client for `/internal/score` |
| `LoggingInterceptor` | Correlation IDs, structured logs |
| `4 × ScoringController` | Thin route handlers, one per use case |

### AI Core (FastAPI)

| Module | Responsibility |
|---|---|
| `config/use_cases.py` | Re-exports shared `USE_CASE_CONFIG` from `packages/use-case-config` |
| `orchestrator/graph.py` | Graph definition, parallel rules + ML, compilation |
| `scoring/rules_engine.py` | Deterministic rules on `aggregated_data`, keyed by `rules_variant` |
| `scoring/ml_model.py` | Loads/runs model artifact, keyed by `model_variant` |
| `scoring/aggregator.py` | Combine rules + ML, apply hard-stop |
| `explainability/llm_agent.py` | Score → prose |
| `tracing/langfuse_hooks.py` | Callback handler setup |
| `api/router.py` | Exposes `/internal/score` |

---

## 10. Docker & Local Development

Compose: **`infra/docker/docker-compose.providers.yml`** (providers + Postgres) and **`infra/docker/docker-compose.yml`** (platform). From repo root: **`pnpm stack:up`**. **Authoritative layout:** [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [infra/docker/README.md](../infra/docker/README.md).

**Phase 1 stack (two Docker Compose projects):**

| Project / service | Purpose |
|-------------------|---------|
| **gallio** → `platform-core` | Public API `:3000`; `AI_CORE_STUB_MODE=golden` (no ai-core container required) |
| **gallio** → `connector-stubs` | `POST /v1/fetch` → registry → provider `POST /api/export` |
| **gallio** → `redis` | Derived score cache |
| **gallio-providers** → `postgres` | One server, **28 databases** ([init-databases.sh](../infra/docker/postgres/init-databases.sh); host **5434**) |
| **gallio-providers** → `{provider_id}-server` | **8 domain images**, 28 containers (`bank001-server` … `eco003-server`; host **3001–3028**) |

```yaml
# Illustrative — see infra/docker/*.yml when in doubt
# Project gallio-providers:
services:
  postgres:
    image: postgres:16-alpine
    ports: ["5434:5432"]
    volumes:
      - ./postgres/init-databases.sh:/docker-entrypoint-initdb.d/01-init-databases.sh:ro
  bank001-server:
    image: gallio-providers/bank-service:latest
    environment:
      PROVIDER_ID: BANK001
      DB_NAME: bank001_db
      API_KEY: ${API_KEY_HBL}
    ports: ["3001:3000"]
  # … 27 more *-server services (see institution-registry.json)

# Project gallio (external network gallio-providers):
services:
  platform-core:
    build: ../../apps/platform-core
    ports: ["3000:3000"]
    environment:
      CONNECTOR_STUB_BASE_URL: http://connector-stubs:8080
      REDIS_URL: redis://redis:6379
      AI_CORE_STUB_MODE: golden
  connector-stubs:
    build: ../../apps/connector-stubs
    volumes:
      - ./institution-registry.json:/config/institution-registry.json:ro
    networks: [default, gallio-providers]
```

No **Platform Core customer database**, no message broker — matches §2.2. Redis is cache-only for derived scores. Institution Postgres is **provider-scoped** (each `*-service` connects only to its `DB_NAME`; Platform Core never opens provider Postgres).

**Langfuse note:** the snippet above is a minimal local placeholder. Full Langfuse typically requires Postgres and extra env; for v1, structured logs + optional cloud Langfuse credentials are acceptable if the container is not used.

---

## 11. Design Decisions Reference

| Decision | Reasoning |
|---|---|
| Two scoring services + connector sidecar | Platform Core + AI Core split by concern; **connector-stubs** routes to **Gallios provider export APIs** + Postgres (v1 PoC) |
| Sync HTTP, no queue | One request, one response — a queue adds nothing v1 needs |
| One shared graph, four thin APIs | Difference between use cases is data (`USE_CASE_CONFIG`), not code |
| Aggregate in Platform Core | Single fetch path via partner boundary; AI Core only calculates on `aggregatedData` |
| Redis hash cache after aggregation | Hash includes `rules_variant` + `model_variant` so cache stays correct after deploys |
| Shared `use-case-config` package | One domain list for fetch and score; prevents Platform Core / AI Core drift |
| Connector stub API | Partner sends domain + institutionId only; Gallios routes to fixed internal stub service |
| Partner connection list | Request-scoped `{ domain, institutionId }[]`; no external bank URLs; no Gallios consent token |
| Holder consent outcome | Reported in `holderStatus` per institution; feeds `degraded_domains` — not a platform 403 |
| Connector failure → degraded_domains | One flaky stub shouldn't fail the whole request; missing data is itself a signal |
| Banking highest priority | Core underwriting signal; missing banking when requested → default `hard_stop` (§4.3) |
| Rules `hard_stop` overrides ML | A deterministic "no" should never be overridden by a model |
| LLM sees score, not raw aggregated data | Bounds cost, prevents hallucinated grounding |
| No checkpointer, no customer DB | Per-request graph state; Redis holds optional derived cache only |
| Tracing at the call boundary | Nodes stay testable without a Langfuse dependency |
| Config dict over plugin system | Four use cases don't justify a generic abstraction — see §1.2 |

---

## 12. Open Questions for the Team

- Exact rate-limit thresholds per partner tier.
- Redis cache TTL and behavior when Redis is unavailable (fail closed vs bypass cache).
- LLM provider/model choice for explainability.
- Model artifact loading strategy (bundled in image vs. pulled at startup) — four variants; cache hash already keys on `model_variant`.
- Canonical **primary subject ID** format per domain (CNIC vs MSISDN vs FBR NTN).
- Whether **home loan** should relax the banking `hard_stop` default (§4.3) or require manual review when optional alt-data domains are degraded.
- Column-level fidelity between [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) and [provider_db_diagrams.md](./provider_db_diagrams.md) (some mapping columns are not yet on ERDs).

---

*End of SRS v1.8*

Implementation layout, connector stub ports, and monorepo setup: [IMPLEMENTATION_BLUEPRINT.md](./IMPLEMENTATION_BLUEPRINT.md).  
Partner fetch and **aggregatedData** field planning (pre–Platform Core): [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md).