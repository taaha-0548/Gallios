# Gallios System Overview

End-to-end documentation of the **Gallios Open Finance & AI Credit Scoring Platform** — the full simulated stack from web portal to provider databases.

> Related docs: [BACKEND.md](./BACKEND.md) (provider layer), [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md), [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md), [SRS v1.8](./srs.md), [Bank AIS consent PoC](./BANK_CONSENT_POC.md) (stub implemented — banking Allow on `:3001`).

---

## 1. The Big Picture

Gallios is a **simulated Open Finance credit-scoring platform** that models a real-world flow:

1. A **fintech platform** (Gallios) wants to assess a customer's creditworthiness.
2. It collects the customer's financial data from **external institutions** (banks, wallets, tax authority, e-commerce, etc.) via Open Finance–style APIs.
3. A **connector layer** normalizes the heterogeneous provider responses.
4. A **platform core** aggregates the data, checks a cache, and calls an **AI scoring engine**.
5. The result — a credit score, risk segment, and natural-language explanation — is returned to the UI and recorded in an audit log.

Everything runs in Docker: **28 simulated institutions**, the platform, the connector, the AI engine, two Postgres instances, and Redis.

---

## 2. Architecture Overview

The system is a **layered architecture** — each layer is decoupled and communicates only with its neighbors over HTTP:

```
┌─────────────────────────────────────────────────────────────┐
│  PRESENTATION     gallio-web (Next.js :3030)                 │
├─────────────────────────────────────────────────────────────┤
│  API / ORCHESTRATION  platform-core (NestJS :3000)           │
│    auth → validate → fetch → aggregate → cache → audit       │
├─────────────────────────────────────────────────────────────┤
│  CONNECTOR        connector-stubs (NestJS :8080)             │
│    registry resolve → build export req → normalize fragment  │
├─────────────────────────────────────────────────────────────┤
│  PROVIDERS        28 Gallios servers (:3001–:3028)            │
│    bank/bureau/wallet/utility/fbr/telco/investment/ecommerce │
│    each backed by its own DB in provider Postgres (:5434)    │
├─────────────────────────────────────────────────────────────┤
│  AI ENGINE        ai-core (FastAPI + LangGraph :8000)        │
│    scoring agents + Groq LLM explainability                  │
└─────────────────────────────────────────────────────────────┘
```

**Data flow (logical):** UI → platform-core → connector-stubs → providers → back up with normalized data → aggregation → Redis cache check → ai-core scoring → response + audit log.

### Platform-core pipeline — what happens at each stage

`auth → validate → fetch → aggregate → cache → audit` is the request lifecycle inside `platform-core` (implemented by [`ScoringOrchestratorService`](../apps/platform-core/src/scoring/scoring-orchestrator.service.ts) and [`ScoringController`](../apps/platform-core/src/scoring/scoring.controller.ts)):

**1. Auth — who is calling?**
- [`AuthController`](../apps/platform-core/src/auth/auth.controller.ts) — `POST /v1/auth/token` exchanges `clientId`/`clientSecret` (env-configured) for a **JWT** (1h expiry, HS256 signed with `JWT_SECRET`).
- [`JwtAuthGuard`](../apps/platform-core/src/auth/jwt-auth.guard.ts) + [`Protected()`](../apps/platform-core/src/auth/protected.decorator.ts) — every scoring route is guarded; the request must carry `Authorization: Bearer <token>`.
- [`AuthModule`](../apps/platform-core/src/auth/auth.module.ts) — JWT secret resolution + signing config (fails startup on default/missing secret in production).
- Purpose: ensure only authenticated partners can trigger expensive provider fetches and consume scoring results.

**2. Validate — is the request well-formed and allowed?**
- [`ConnectionsValidatorService`](../apps/platform-core/src/connections/connections-validator.service.ts) checks the request against the use case:
  - All **required domains** present (e.g. BNPL needs banking + wallet + bureau + telco).
  - No **disallowed domains** (e.g. `ecommerce` on BNPL is rejected).
  - Every `institutionId` is **registered** in [`institution-registry.json`](../infra/docker/institution-registry.json).
- DTO layer: [`ScoringRequestDto`](../apps/platform-core/src/scoring/dto/scoring-request.dto.ts) with `ValidationPipe` (`whitelist`) strips unknown fields and validates types/lengths.
- Purpose: reject bad/abusive requests before they cost anything — a cheap gate before the expensive fetch.

**3. Fetch — gather the customer's data from external institutions**
- [`ConnectorStubHttpClient`](../apps/platform-core/src/connectors/connector-stub.client.ts) — orders tasks **banking first**, then fetches all domains **in parallel** (`Promise.all`) via connector-stubs `/v1/fetch`.
- Each call goes to connector-stubs, which resolves the provider, builds the export request, calls the provider's `POST /api/export`, and normalizes the response into a `NormalizedFragment` ([`FetchController`](../apps/connector-stubs/src/fetch/fetch.controller.ts), [`HolderHttpClient`](../apps/connector-stubs/src/fetch/holder-http.client.ts), [`RegistryService`](../apps/connector-stubs/src/registry/registry.service.ts)).
- Each fetch has a **3s timeout** (`AbortController`). Per-domain status is tracked (`200_ok` / `degraded`); a failed domain is marked degraded but the request **continues** — partial data still gets scored.
- Purpose: collect the raw financial picture with graceful degradation.

**4. Aggregate — merge fragments into one scoring envelope**
- [`AggregationService`](../apps/platform-core/src/aggregation/aggregation.service.ts) merges every `NormalizedFragment` into a single **`AggregatedData`** object:
  - per-domain `institutions[]` (which provider, holder status, normalized features)
  - **rollups** per domain (banking → `totalBalance` / `monthlyIncomeEstimate` / `monthlyDebtService`; wallet → `totalAvgMonthlyInflow` / `Outflow`)
  - `degraded_domains[]` (which domains failed or denied sharing)
  - `loanContext` + Chapter-12 data passed through verbatim
- Purpose: produce exactly the payload the AI engine consumes (Payload D) — one consistent envelope regardless of which providers answered.

**5. Cache — avoid re-scoring identical requests**
- [`ScoreCacheService`](../apps/platform-core/src/score-cache/score-cache.service.ts) — `hash()` computes a **SHA-256** of useCase + rule/model variant + canonical `aggregatedData` (loanContext included — different sliders ⇒ different key).
- **HIT** → return the stored score instantly (24h TTL in Redis) — no provider fetch cost on the happy path.
- **MISS** → call ai-core, store the result, return it.
- Purpose: identical requests (same customer, same data, same sliders) return in milliseconds without repeating provider fetches or LLM calls.

**6. Audit — record what happened**
- [`AuditLogService`](../apps/platform-core/src/audit-log/audit-log.service.ts) + [`ScoringAuditLogEntity`](../apps/platform-core/src/audit-log/scoring-audit-log.entity.ts) — asynchronously (non-blocking) writes to `scoring_audit_log` in the **platform Postgres**:
  - `correlationId`, `customerId`, `useCase`
  - per-domain **source statuses** (which providers succeeded/failed)
  - `cacheResult` (HIT/MISS), `riskSegment`, `creditScore`, `flags`, `reason`, `durationMs`
- Purpose: immutable record of every scoring event for compliance, debugging, and per-customer tracking.

> **Note on correlation IDs:** they are **per-request** (one UUID threaded through the whole request) — they tie the hops of a single request together for tracing. Per-*user* tracking is done via `customer_id` in the audit log, not the correlation ID.

**Monorepo structure:**

```
apps/
  platform-core/       # NestJS gateway — auth, orchestration, aggregation, cache, audit
  connector-stubs/     # NestJS — stateless connector + normalizer
  ai-core/             # Python FastAPI + LangGraph — risk engine + explainability
  gallio-web/          # Next.js — commercial credit portal (:3030)
  {bank,bureau,wallet,utility,fbr,telco,investment,ecommerce}-service/  # 8 provider apps (28 instances)
libs/
  provider-common/     # Shared provider SDK — export endpoint, entities, DB wiring, API-key guard
packages/
  connector-contracts/ # Shared TypeScript contracts (LoanContext, AggregatedData, …)
  export-to-features/  # Provider export → NormalizedFragment normalization
  use-case-config/     # Authoritative rules_variant / model_variant per use case
  http-logging/        # Redacting request/response logging interceptor
  fixtures/            # Golden aggregatedData test payloads
infra/docker/          # Compose files, institution registry, Postgres init
tooling/               # Build/dev helper scripts
mock/                  # Synthetic population generators + Postgres loader
```

**Key architectural decisions:**

- **One codebase → 28 providers**: the same 8 provider images are launched with different env (`PROVIDER_ID`, `DB_NAME`, `API_KEY`) — realistic multi-institution simulation without 28 separate codebases.
- **Connector as a separate service**: keeps provider-specific normalization out of the platform gateway and mirrors the real-world "bank aggregation" layer.
- **Stateless connector**: connector-stubs persists nothing — it is a pure HTTP proxy + in-memory normalizer (no DB, no breach surface).
- **Two Postgres instances**: providers and platform are data-isolated at the infrastructure level (separate containers + networks), not just logically.
- **Normalized envelope**: every provider speaks a common `NormalizedFragment` / `AggregatedData` shape, so scoring agents are provider-agnostic.

---

## 3. Component Inventory

| Component | Directory | Tech | Port | Role |
|---|---|---|---|---|
| Web Portal | `apps/gallio-web` | Next.js 14 | 3030 | Commercial underwriting UI (sliders, dashboard) |
| Platform Core | `apps/platform-core` | NestJS | 3000 | Auth, orchestration, aggregation, cache, audit |
| Connector Stubs | `apps/connector-stubs` | NestJS | 8080 | Stateless adapter + normalizer to providers |
| AI Core | `apps/ai-core` | Python FastAPI + LangGraph | 8000 | Risk scoring agents + Groq LLM explainability |
| Provider apps (8) | `apps/{bank,bureau,wallet,utility,fbr,telco,investment,ecommerce}-service` | NestJS | 3001–3028 (28 instances) | Simulated external data holders |
| Provider SDK | `libs/provider-common` | NestJS lib | — | Shared export endpoint, entities, DB wiring, API-key guard |
| Provider Postgres | `infra/docker/docker-compose.providers.yml` | postgres:16 | 5434 | 28 institution databases |
| Platform Postgres | `infra/docker/docker-compose.yml` | postgres:16 | 5433 | `platform_core_db` (audit log only) |
| Redis | `infra/docker/docker-compose.yml` | redis:7 | 6379 | Score cache (24h TTL) |

---

## 4. Docker Topology & Network Isolation

Two compose files define **two isolated Docker networks**:

```
┌────────────────── gallio-providers network ──────────────────┐
│  bank001-server (:3001) … eco003-server (:3028)  (28 servers)│
│  gallio-providers-postgres (:5434)  → 28 institution DBs     │
└──────────────────────────────────────────────────────────────┘

┌──────────────────── gallio_default network ──────────────────┐
│  gallio-platform-core (:3000)   gallio-connector-stubs (:8080)│
│  gallio-ai-core (:8000)         gallio-redis-1 (:6379)       │
│  gallio-postgres (:5433)  →  platform_core_db (audit only)   │
└──────────────────────────────────────────────────────────────┘
```

**Key properties:**

- The **platform and providers are on separate networks**. Verified: platform-core cannot resolve the provider Postgres hostname (`ENOTFOUND`) — neither side can reach the other's database.
- **Connector-stubs bridges both networks** (it is the only path from platform to providers).
- The **8 provider code apps produce 28 running servers**: the same image (e.g. `bank-service`) is launched multiple times with different env (`PROVIDER_ID`, `DB_NAME`, `API_KEY`), e.g. `bank001-server` (HBL), `bank002-server` (Meezan), …

### Databases

| Postgres | Databases | Purpose |
|---|---|---|
| `gallio-providers-postgres` | 28 `*_db` (`bank001_db` … `eco003_db`) + `postgres` admin | One DB per institution |
| `gallio-postgres` | `platform_core_db` | Audit log only |

---

## 5. Data & Mock Population

Before scoring works, the provider DBs are populated by the `mock/` pipeline (see [`mock/README.md`](../mock/README.md)):

1. [`generate_master_population.py`](../mock/generate_master_population.py) — 1000 individuals + 100 businesses across archetypes (salaried professional, gig worker, SME owner, high-net-worth, distressed defaulting, …).
2. [`generate_*_data.py`](../mock/generate_bank_data.py) (8 generators) — per-provider JSON: accounts, transactions, cards, loans, credit accounts, tax returns, utility bills, orders, etc.
3. [`loader_projection.js`](../mock/loader_projection.js) — maps the generator output onto the **current slim `provider-common` schema** (renames columns, drops non-existent tables, fills required fields).
4. [`load_data_to_pg.js`](../mock/load_data_to_pg.js) — bulk-inserts into all 28 DBs (~700k rows).
5. On boot, each provider's **seed runner** (`SEED_ON_STARTUP=true`) inserts the **TEST identities** (defined in [`test-identities.ts`](../libs/provider-common/src/identity/test-identities.ts)):
   - `42101-1234567-1` — consumer (Ali Khan)
   - `BRN-424012222224` — business (Khan Textiles)
   - `TEST_NTN` / `TEST_MOBILE` for FBR / wallet-telco

Regeneration: `python generate_all.py && node load_data_to_pg.js`.

---

## 6. Web Portal (gallio-web)

Key files: [`app/page.tsx`](../apps/gallio-web/app/page.tsx) (state + scoring handler), [`components/ScoringPlayground.tsx`](../apps/gallio-web/components/ScoringPlayground.tsx) (product selector, sliders, stepper), [`components/RiskDashboard.tsx`](../apps/gallio-web/components/RiskDashboard.tsx) (result display), [`lib/api.ts`](../apps/gallio-web/lib/api.ts) (JWT + scoring API calls).

- Product selector: **BNPL / Car Loan / Home Loan / SME Lending**.
- Customer CNIC field + connection toggles (auto-discovered per identity type via [`lib/registry.ts`](../apps/gallio-web/lib/registry.ts)).
- **Three sliders** — Requested Amount, Declared Monthly Income, Requested Tenure — whose values become the `loanContext` payload.
- "Run Underwriting Engine" flow:
  1. [`fetchJwtToken()`](../apps/gallio-web/lib/api.ts) → `POST /v1/auth/token`
  2. [`executeScoring()`](../apps/gallio-web/lib/api.ts) → `POST /v1/scoring/{useCase}`
  3. Pipeline stepper: JWT → Provider Fetch → Redis Cache → LangGraph Engine → Completed
- "View Payload D" calls the debug aggregate endpoint ([`peekAggregatedData()`](../apps/gallio-web/lib/api.ts)) to inspect the exact `aggregatedData` sent to AI Core.

---

## 7. Scoring Flow — End to End

### Step A — Authentication
[`AuthController`](../apps/platform-core/src/auth/auth.controller.ts) — `POST /v1/auth/token` with `clientId`/`clientSecret` (env-configured). Returns a **JWT** (1h, HS256 signed with `JWT_SECRET`). Every protected route requires `Authorization: Bearer <token>` via [`JwtAuthGuard`](../apps/platform-core/src/auth/jwt-auth.guard.ts).

### Step B — Validation
[`ConnectionsValidatorService`](../apps/platform-core/src/connections/connections-validator.service.ts) checks:
- All required domains present for the use case (BNPL → banking, wallet, bureau, telco; Car → banking, bureau, fbr; Home → + utility, investment; SME → banking, bureau, fbr, ecommerce, utility) — rules from [`use-case-config`](../packages/use-case-config/use_case_config.json).
- Domains allowed for that use case.
- `institutionId` registered in [`institution-registry.json`](../infra/docker/institution-registry.json).
- Unknown domain/institution → `400` with a specific error code.

### Step C — Parallel Provider Fetch
[`ScoringOrchestratorService`](../apps/platform-core/src/scoring/scoring-orchestrator.service.ts) via [`ConnectorStubHttpClient`](../apps/platform-core/src/connectors/connector-stub.client.ts):
- Orders **banking first**, then fetches the rest **in parallel** (`Promise.all`).
- Each fetch has a **3s timeout** (`AbortController`).
- Per-domain status recorded (`200_ok` / `degraded`); failures degrade that domain but the request continues.

### Step D — Connector Layer (connector-stubs, stateless)
For each `domain:institutionId` ([`FetchController`](../apps/connector-stubs/src/fetch/fetch.controller.ts) → [`HolderHttpClient`](../apps/connector-stubs/src/fetch/holder-http.client.ts)):
1. Resolve provider URL from [`institution-registry.json`](../infra/docker/institution-registry.json) via [`RegistryService`](../apps/connector-stubs/src/registry/registry.service.ts).
2. [`buildExportRequest()`](../packages/export-to-features/src/index.ts) — build the provider export body (identity mapping: `BRN-`/`NTN-` → `brn`, else `cnic`; FBR also derives `ntn`; `include[]` per domain; 365-day date window).
3. `POST {provider}/api/export` with `x-api-key`.
4. [`mapExportToFragment()`](../packages/export-to-features/src/index.ts) + `projectFeatures()` — **normalize** the provider's raw JSON into a standard `NormalizedFragment` envelope (`schemaVersion`, `domain`, `institutionId`, `fetchedAt`, `holderStatus`, `features`).

Per-domain normalization examples (all in [`packages/export-to-features/src/index.ts`](../packages/export-to-features/src/index.ts)):

| Domain | Derived features |
|---|---|
| Banking | `monthlyIncomeEstimate` (annual ÷ 12), `monthlyDebtService` (sum loan installments), `totalBalance` (sum running balances), camelCase account/loan fields |
| Bureau | `totalOutstanding`, `openTradelines` (count), utilization/delinquency/defaults |
| FBR | latest `declaredAnnualIncome`, `taxPaid`, `filingStatus` |
| Wallet | `wallets` passthrough |
| Telco | `connections`, `tenureMonths`, payment on-time rate |
| Ecommerce | `gmvLast90d` (90-day order total), `refundRate`, `paymentSuccessRate` |
| Investment | `totalPortfolioValue` |

### Step E — Aggregation
[`AggregationService`](../apps/platform-core/src/aggregation/aggregation.service.ts) merges all fragments into one **`AggregatedData`** envelope:
- per-domain `institutions[]` + `rollup` (banking: balance/income/debt; wallet: inflows/outflows)
- `degraded_domains[]`
- `loanContext` passed through verbatim

### Step F — Cache
[`ScoreCacheService`](../apps/platform-core/src/score-cache/score-cache.service.ts) — `hash()` = SHA-256 of useCase + rule/model variant + canonical `aggregatedData` (**including loanContext** — different sliders ⇒ different cache key).
- **HIT** → return stored score instantly (24h TTL in Redis).
- **MISS** → call AI Core, store result, return.

### Step G — AI Scoring (ai-core, LangGraph)
Entry: [`main.py`](../apps/ai-core/app/main.py) → [`graph.py`](../apps/ai-core/app/orchestrator/graph.py). The graph routes to the use-case agent, then to the explainability node:

1. **Hard stops** (instant decline): banking degraded; DBR ≥ threshold; bureau 90d delinquency; active default.
2. **Affordability**: effective income = 50/50 blend of bank estimate + declared income; EMI = amount ÷ tenure; **DBR** = (existing debt + EMI) ÷ effective income.
3. **Feature extraction**: salary flag, banking history months, wallet net cashflow, bureau utilization, telco tenure/payment discipline.
4. **Component scores** (0→1) → **weighted sum** → `credit_score = 500 + weighted × 400` (300–900).
5. **Soft flags**: `high_dti`, `no_salary_credit_detected`, `declared_income_below_bank_estimate`, …
6. **Segment + limit**: ≥700 low_risk; 560–699 medium_risk; <560 high_risk.
7. **Explanation**: [`groq_agent.py`](../apps/ai-core/app/explainability/groq_agent.py) — Groq LLM (`llama-3.3-70b-versatile`) generates natural language from score + flags + DBR (traced via Langfuse).

**Use-case differences** (the agent files):

| Use case | Agent file | Distinct logic |
|---|---|---|
| BNPL | [`bnpl_agent.py`](../apps/ai-core/app/scoring/bnpl_agent.py) | DBR-driven limit (≈15% income × DBR headroom) |
| Car Loan | [`car_loan_agent.py`](../apps/ai-core/app/scoring/car_loan_agent.py) | + Loan-to-Value ratio (vehicle details); 5-yr / 3-yr tenure by segment |
| Home Loan | [`home_loan_agent.py`](../apps/ai-core/app/scoring/home_loan_agent.py) | + asset coverage (savings + FD + investments ÷ loan), explainable decision factors |
| SME Lending | [`sme_lending_agent.py`](../apps/ai-core/app/scoring/sme_lending_agent.py) | **Dual scores** — credit score + business health score; segment from the weaker of the two |

### Step H — Cache Write + Audit Log
- On MISS: store the score in Redis ([`ScoreCacheService`](../apps/platform-core/src/score-cache/score-cache.service.ts)).
- Asynchronously write to `scoring_audit_log` ([`AuditLogService`](../apps/platform-core/src/audit-log/audit-log.service.ts), [`ScoringAuditLogEntity`](../apps/platform-core/src/audit-log/scoring-audit-log.entity.ts)): correlationId, customerId, use case, per-domain source statuses, cache HIT/MISS, risk segment, credit score, flags, reason, duration.

### Step I — Response
`{ correlationId, riskAssessment, explanation, reason }` returned to the UI and rendered by the risk dashboard ([`page.tsx`](../apps/gallio-web/app/page.tsx) → [`RiskDashboard`](../apps/gallio-web/components/RiskDashboard.tsx)).

---

## 8. Provider Layer (`apps/*-service` + `libs/provider-common`)

Each provider app is a thin NestJS wrapper (e.g. [`bank-service/src/main.ts`](../apps/bank-service/src/main.ts), [`bank-service/src/app.module.ts`](../apps/bank-service/src/app.module.ts)):

```
main.ts          → bootstrapProviderApp(AppModule)
app.module.ts    → ProviderAppModule.register({ entities, exportModule, seedModule })
export/          → export.service.ts (domain queries) + seed runner
```

`libs/provider-common` provides the shared framework ([`src/index.ts`](../libs/provider-common/src/index.ts)):
- [`ExportController`](../libs/provider-common/src/export/export.controller.ts) — the unified `POST /api/export` (Gallios Open Finance API), guarded by [`ApiKeyGuard`](../libs/provider-common/src/auth/api-key.guard.ts) (`x-api-key`), throttled.
- [`DatabaseModule`](../libs/provider-common/src/database/database.module.ts) — TypeORM Postgres connection (`DB_HOST`/`DB_NAME`/…), `synchronize: true` auto-creates tables.
- **Entities per domain** — the schema definitions under [`src/entities/`](../libs/provider-common/src/entities/) (customers, accounts, loans, borrowers, taxpayers, subscribers, investors, merchants, …).
- [`ProviderAppModule.register()`](../libs/provider-common/src/provider-app.module.ts) — the standard skeleton (throttle 10 req/min, DB, health, export module, seed).
- Test identities ([`src/identity/test-identities.ts`](../libs/provider-common/src/identity/test-identities.ts)), config, Swagger helpers.

---

## 9. Security Layer

Implemented and verified:

| Control | Detail | Key files |
|---|---|---|
| JWT auth | All scoring + debug routes require a valid Bearer token | [`jwt-auth.guard.ts`](../apps/platform-core/src/auth/jwt-auth.guard.ts), [`auth.module.ts`](../apps/platform-core/src/auth/auth.module.ts) |
| JWT secret hardening | Startup fails if `JWT_SECRET` is unset or the default in production | [`auth.module.ts`](../apps/platform-core/src/auth/auth.module.ts) |
| Institution validation | Unknown `institutionId` rejected before any provider fetch | [`connections-validator.service.ts`](../apps/platform-core/src/connections/connections-validator.service.ts) |
| Debug route protection | `/internal/debug/*` requires a valid JWT (previously open) | [`debug-scoring.controller.ts`](../apps/platform-core/src/scoring/debug-scoring.controller.ts) |
| Error filtering | Internal error messages not leaked to clients in production | [`all-exceptions.filter.ts`](../apps/platform-core/src/common/filters/all-exceptions.filter.ts) |
| Connector fail-closed | Provider without a resolvable API key throws (no empty-key calls) | [`holder-http.client.ts`](../apps/connector-stubs/src/fetch/holder-http.client.ts) |
| Body limit | 256KB request cap (`BODY_LIMIT`) | [`main.ts`](../apps/platform-core/src/main.ts) |
| Correlation ID | Only UUID-shaped IDs accepted (log-injection safe) | [`correlation.middleware.ts`](../apps/platform-core/src/common/middleware/correlation.middleware.ts) |
| Log redaction | `clientsecret`, `apikey`, `authorization`, tokens redacted in HTTP logs | [`packages/http-logging`](../packages/http-logging/src/config.ts) |
| Secrets | Real keys live in `.env` (gitignored); never committed to git history | [`.gitignore`](../.gitignore), [`.env.example`](../.env.example) |
| Rate limiting | 100 req/60s on platform; 10 req/min per provider | [`app.module.ts`](../apps/platform-core/src/app.module.ts), [`provider-app.module.ts`](../libs/provider-common/src/provider-app.module.ts) |
| Network isolation | Platform ⇄ providers on separate Docker networks | [`docker-compose.yml`](../infra/docker/docker-compose.yml), [`docker-compose.providers.yml`](../infra/docker/docker-compose.providers.yml) |

---

## 10. Deployment Setup

### Prerequisites

- **Node.js** `v20.x` or later
- **pnpm** `v9.15.0` or later (`corepack enable pnpm`)
- **Python** `3.10+` (with `numpy`) — only needed for the mock data generators
- **Docker & Docker Desktop** running

### 1. Configure environment

```bash
cp .env.example .env
```

Key variables (see `.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `JWT_SECRET` | — (startup fails if unset/default in production) | Signs platform JWTs |
| `DEMO_FINTECH_CLIENT_ID` / `DEMO_FINTECH_CLIENT_SECRET` | unset (local: seeds `dev-partner` / `dev-secret-change-me`) | Demo fintech credentials for `POST /v1/auth/token`; required on a hosted environment |
| `GROQ_API_KEY` | — | LLM explainability (ai-core) |
| `LANGFUSE_*` | — | LLM tracing |
| `API_KEY_*` | per-institution | Provider `x-api-key` values (28) |
| `PLATFORM_DB_*` | `platform` / `platform-secret` / 5433 | Platform Postgres (audit log) |
| `DB_*` | `gallio` / `gallio` / 5434 | Provider Postgres (mock loader, local tooling) |

### 2. Install dependencies

```bash
pnpm install
```

### 3. Start the stack

**Option A — full production stack (28 providers + platform + AI + redis):**

```bash
pnpm stack:up
```

Builds the 8 provider images (launched 28×), starts the provider Postgres (28 DBs), then the platform stack (platform-core, connector-stubs, ai-core, redis, platform Postgres).

**Option B — lightweight scoring subset (~10 providers):**

```bash
pnpm providers:up:lite    # scoring-profile providers + provider Postgres
pnpm docker:up            # platform-core + connector-stubs + ai-core + redis + platform Postgres
```

**Option C — instant start (pre-built images):**

```bash
pnpm stack:start
```

### 4. Start the web portal

```bash
pnpm dev:web              # Next.js portal on http://localhost:3030
```

### 5. Seed provider data (one-time or re-seed)

Provider DBs ship with just the TEST identities (`42101-1234567-1`, `BRN-424012222224`) via `SEED_ON_STARTUP`. For the full synthetic population:

```bash
cd mock
python generate_master_population.py --seed 42 --out master_population.json
python generate_all.py                     # → ../output/{provider}_data.json
node truncate_all.js                       # wipe all 28 DBs (also removes TEST rows)
node load_data_to_pg.js                    # bulk-insert the population
# restart providers so SEED_ON_STARTUP re-inserts the TEST identities
docker compose -f ../infra/docker/docker-compose.providers.yml --profile all restart
```

### 6. Stop everything

```bash
pnpm stack:down
```

---

## 11. Common Operations & Troubleshooting

| Operation | Command |
|---|---|
| Rebuild platform images | `pnpm docker:build` |
| Verify config (registry ⇄ compose sync) | `pnpm verify:config` |
| Provider-only restart (re-seed TEST ids) | `docker compose -f infra/docker/docker-compose.providers.yml --profile all restart` |
| Tail platform logs | `docker compose -f infra/docker/docker-compose.yml logs -f platform-core connector-stubs` |
| Reset provider DBs fully | `docker compose -f infra/docker/docker-compose.providers.yml down -v` then `pnpm stack:up` |
| Prune legacy containers/images | `pnpm stack:clean` |

**Notes:**

- **Port conflicts**: if a provider port (3001–3028) is taken by a non-Gallios process, the container fails to start with a "bind: address already in use" error. Free the port (or stop the process) and recreate the container.
- **Shell env shadowing**: variables exported in your shell (e.g. `JWT_SECRET`) take precedence over `.env` for compose interpolation. Unset them or rely on `.env` consistently.
- **Provider DB missing**: if a provider exits with `database "bank001_db" does not exist`, the Postgres volume predates the init script — run `pnpm providers:init-db` or recreate the volume.

See [README.md](../README.md) for the full command reference.

---

## 12. Payload Walkthrough — Car Loan

This section traces the **actual payloads** at every hop of a Car Loan scoring request, from the HTTP request to the final response. It mirrors the live code path ([`ScoringOrchestratorService`](../apps/platform-core/src/scoring/scoring-orchestrator.service.ts) → [`connector-stubs`](../apps/connector-stubs/src/fetch/fetch.controller.ts) → providers → [`AggregationService`](../apps/platform-core/src/aggregation/aggregation.service.ts) → ai-core).

### 12.1 HTTP request (from the client / web portal)

```
POST /v1/scoring/car-loan
Authorization: Bearer <JWT>
Content-Type: application/json
```

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "fbr", "institutionId": "fbr" }
  ],
  "vehicleDetails": {
    "vehiclePrice": 4500000,
    "make": "Toyota",
    "model": "Corolla Altis",
    "yearOfManufacture": 2024,
    "downPaymentAmount": 900000
  },
  "loanContext": {
    "requestedAmountPKR": 3600000,
    "declaredMonthlyIncomePKR": 350000,
    "requestedTenureMonths": 48
  }
}
```

**What happens here:** the JWT is verified, [`ConnectionsValidatorService`](../apps/platform-core/src/connections/connections-validator.service.ts) checks that all three required domains (`banking`, `bureau`, `fbr`) are present and registered, and the `ValidationPipe` strips unknown fields. `vehicleDetails` and `loanContext` are passed through as application-time data.

### 12.2 Provider export request (platform-core → connector-stubs → provider)

For **each** domain, connector-stubs builds the provider export body ([`buildExportRequest()`](../packages/export-to-features/src/index.ts)) and calls `POST /api/export` with the `x-api-key`:

**→ HBL (banking)**
```json
{
  "include": ["accounts", "loans", "cards", "fixed_deposits", "transactions"],
  "cnic": "42101-1234567-1",
  "start_date": "2025-08-07",
  "end_date": "2026-08-07"
}
```

**→ DataCheck (bureau)**
```json
{
  "include": ["credit_accounts", "repayment_history", "defaults", "credit_inquiries"],
  "cnic": "42101-1234567-1",
  "start_date": "2025-08-07",
  "end_date": "2026-08-07"
}
```

**→ FBR (fbr)** — note: FBR also derives the `ntn` from the CNIC
```json
{
  "include": ["tax_returns", "tax_payments"],
  "cnic": "42101-1234567-1",
  "ntn": "4210112345671",
  "start_date": "2025-08-07",
  "end_date": "2026-08-07"
}
```

### 12.3 Provider responses (raw, before normalization)

Each provider returns its own JSON shape. **HBL** example:

```json
{
  "provider_id": "BANK001",
  "provider_name": "HBL",
  "identity": {
    "type": "individual",
    "cnic": "42101-1234567-1",
    "first_name": "Ali",
    "last_name": "Khan",
    "annual_income_declared": "4800000.00",
    "employment_type": "salaried"
  },
  "accounts": [
    {
      "account_id": "...",
      "account_type": "salary",
      "currency": "PKR",
      "opened_date": "2019-07-01",
      "status": "Active",
      "transactions": [
        { "transaction_date": "2026-07-25", "amount": 95000, "direction": "credit", "running_balance": 385000 }
      ]
    }
  ],
  "loans": [
    { "loan_type": "personal", "outstanding_balance": 180000, "monthly_installment": 22000, "status": "Active" }
  ]
}
```

### 12.4 Normalized fragments (after `projectFeatures`)

Connector-stubs wraps each raw response into a **`NormalizedFragment`** ([`mapExportToFragment()`](../packages/export-to-features/src/index.ts)):

**banking:hbl**
```json
{
  "schemaVersion": 1,
  "domain": "banking",
  "institutionId": "hbl",
  "fetchedAt": "2026-08-07T09:00:00.000Z",
  "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
  "features": {
    "currency": "PKR",
    "lookbackDays": 365,
    "customerProfile": { "annualIncomeDeclared": "4800000.00", "employmentType": "salaried" },
    "accounts": [{ "accountType": "salary", "status": "active", "openedDate": "2019-07-01", "currentBalance": 0 }],
    "loans": [{ "loanType": "personal", "outstandingBalance": 180000, "monthlyInstallment": 22000, "status": "active" }],
    "cards": [],
    "monthlyIncomeEstimate": 400000,
    "monthlyDebtService": 22000,
    "totalBalance": 385000
  }
}
```

**bureau:datacheck**
```json
{
  "schemaVersion": 1,
  "domain": "bureau",
  "institutionId": "datacheck",
  "fetchedAt": "2026-08-07T09:00:01.000Z",
  "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
  "features": {
    "reportDate": "2026-08-07",
    "totalOutstanding": 890000,
    "utilizationRatio": 0.35,
    "delinquencies30d": 0,
    "delinquencies90d": 0,
    "openTradelines": 1,
    "activeDefaults": 0
  }
}
```

**fbr:fbr**
```json
{
  "schemaVersion": 1,
  "domain": "fbr",
  "institutionId": "fbr",
  "fetchedAt": "2026-08-07T09:00:02.000Z",
  "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
  "features": {
    "taxpayerType": "individual",
    "filingStatus": "compliant",
    "lastReturnPeriod": "2025-06",
    "declaredAnnualIncome": 4650000,
    "taxPaid": 420000
  }
}
```

### 12.5 AggregatedData (the scoring envelope sent to ai-core)

[`AggregationService`](../apps/platform-core/src/aggregation/aggregation.service.ts) merges the fragments + application data into **Payload D**:

```json
{
  "schemaVersion": 1,
  "correlationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "useCase": "car_loan",
  "fetchedAt": "2026-08-07T09:00:02.500Z",
  "subjectContext": { "customerId": "42101-1234567-1", "subjectType": "individual" },
  "degraded_domains": [],
  "loanContext": {
    "requestedAmountPKR": 3600000,
    "declaredMonthlyIncomePKR": 350000,
    "requestedTenureMonths": 48
  },
  "vehicleDetails": {
    "vehiclePrice": 4500000,
    "make": "Toyota",
    "model": "Corolla Altis",
    "yearOfManufacture": 2024,
    "downPaymentAmount": 900000
  },
  "banking": {
    "institutions": [
      {
        "institutionId": "hbl",
        "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
        "features": { "monthlyIncomeEstimate": 400000, "monthlyDebtService": 22000, "totalBalance": 385000, "accounts": [], "loans": [] }
      }
    ],
    "rollup": { "institutionCount": 1, "totalBalance": 385000, "monthlyIncomeEstimate": 400000, "monthlyDebtService": 22000 }
  },
  "bureau": {
    "institutions": [
      {
        "institutionId": "datacheck",
        "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
        "features": { "totalOutstanding": 890000, "utilizationRatio": 0.35, "openTradelines": 1 }
      }
    ],
    "rollup": { "institutionCount": 1 }
  },
  "fbr": {
    "institutions": [
      {
        "institutionId": "fbr",
        "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
        "features": { "filingStatus": "compliant", "declaredAnnualIncome": 4650000, "taxPaid": 420000 }
      }
    ],
    "rollup": { "institutionCount": 1 }
  }
}
```

This exact object is hashed for the cache key and posted to `ai-core /internal/score` as `{ correlationId, use_case, aggregatedData }`.

### 12.6 AI Core request

```json
{
  "correlationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "use_case": "car_loan",
  "aggregatedData": { "…" }
}
```

The LangGraph routes to `car_loan_node` → [`run_car_loan_scoring()`](../apps/ai-core/app/scoring/car_loan_agent.py). Using the numbers above:

- `monthly_income` = 50/50 blend of bank estimate (400k) and declared (350k) = **375,000**
- `emi` = 3,600,000 ÷ 48 = **75,000**
- `dbr` = (22,000 + 75,000) ÷ 375,000 = **0.259**
- `ltv` = (4,500,000 − 900,000) ÷ 4,500,000 = **0.8**
- Hard-stop checks pass → components scored → weighted → credit score computed

### 12.7 AI Core response

```json
{
  "riskAssessment": {
    "creditScore": 720,
    "recommendedLoanTenure": "60_months",
    "loanToValueRatio": 0.8,
    "debtBurdenRatio": 0.259,
    "riskSegment": "low_risk",
    "flags": ["declared_income_below_bank_estimate"],
    "_components": {
      "dti": 0.75,
      "bureau": 0.85,
      "ltv": 0.4,
      "fbr": 1,
      "employment": 0.6
    }
  },
  "explanation": "The applicant presents a low-risk profile with a strong credit score of 720, adequate income-to-debt headroom, and a compliant tax record.",
  "reason": "model_assessment"
}
```

### 12.8 Public response (returned to the client) + audit row

platform-core wraps the AI result with the correlationId ([`ScoringOrchestratorService`](../apps/platform-core/src/scoring/scoring-orchestrator.service.ts)):

```json
{
  "correlationId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "riskAssessment": {
    "creditScore": 720,
    "recommendedLoanTenure": "60_months",
    "loanToValueRatio": 0.8,
    "debtBurdenRatio": 0.259,
    "riskSegment": "low_risk",
    "flags": ["declared_income_below_bank_estimate"],
    "_components": { "dti": 0.75, "bureau": 0.85, "ltv": 0.4, "fbr": 1, "employment": 0.6 }
  },
  "explanation": "The applicant presents a low-risk profile with a strong credit score of 720, adequate income-to-debt headroom, and a compliant tax record.",
  "reason": "model_assessment"
}
```

Meanwhile, the **audit log** row written to `scoring_audit_log` (platform Postgres):

```
correlation_id | customer_id    | use_case | cache_result | risk_segment | credit_score | reason            | duration_ms
a1b2c3d4…      | 42101-1234567-1| car_loan | MISS         | low_risk     | 720          | model_assessment  | 610
```

**Cache behavior:** if the same request (identical `aggregatedData` including loanContext) is repeated, step 12.5's hash **HITs** Redis and steps 12.2–12.7 are skipped — the cached `riskAssessment` is returned instantly.

---

## 13. Banking AIS consent (stub)

Banking fetches require a customer grant **at the bank**, not the partner JWT. Staff `POST /v1/consents`; the customer Allows on the bank host (`http://localhost:3001/consent/authorize`, stub OTP `000000`); Gallios issues a short-lived AccessReceipt. Scoring `POST /v1/scoring/{useCase}` must include `consents[]` for each banking connection. Details: [BANK_CONSENT_POC.md](./BANK_CONSENT_POC.md).

**KL-CONSENT-001:** Revoke does not invalidate already-issued unexpired receipts; mitigated by short TTL; introspection deferred.

