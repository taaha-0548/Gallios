# Platform Core — Implementation Requirements (Phase 1)

**Status:** Engineering specification (implemented in monorepo).  
**Scope:** `apps/platform-core`, `apps/connector-stubs`, **Gallios `apps/*-service` providers**, shared packages, Docker — **AI Core deferred** (stub client on Platform Core).  
**Authority:** [srs.md](./srs.md) v1.8, [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md), [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md).

---

## 1. Goals and non-goals

### 1.1 Phase 1 goals

| ID | Requirement |
|----|-------------|
| G1 | Public scoring API for four use cases with JWT auth, rate limits, and connection-list validation |
| G2 | Parallel fetch to internal **connector-stubs** (`POST /v1/fetch`) per `{ domain, institutionId }`; connector-stubs calls **live institution APIs** (not static JSON) |
| G3 | Merge connector fragments into **`aggregatedData`** with **`institutions[]`** per domain ([AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md)) |
| G4 | Redis cache of derived **score + explanation + reason** keyed by hash(`use_case`, variants, canonical `aggregatedData`) |
| G5 | Pluggable **`AiCoreClient`**: stub in dev (`AI_CORE_STUB_MODE=golden`); HTTP client when `AI_CORE_URL` is set |
| G6 | **`pnpm stack:up`** runs **gallio-providers** (Postgres + 28 provider containers) and **gallio** (platform-core, connector-stubs, redis) — no AI Core container when `AI_CORE_STUB_MODE=golden` |
| G7 | Each institution holds data in a **dedicated database** (schema family per [provider_db_diagrams.md](./provider_db_diagrams.md)); Gallios reads it only via that institution’s **exposed HTTP API** |

### 1.2 Non-goals (Phase 1)

- `apps/ai-core` (LangGraph, rules, ML, LLM)
- Customer/partner database on Platform Core; consent tokens on public API
- Partner-supplied holder URLs (partners send `institutionId` only; Gallios resolves URLs from an **internal institution registry**)
- Kafka, circuit breakers
- Production partner registry (use env-based client id/secret for JWT)
- Gallios Platform Core or connector-stubs opening institution Postgres directly (always HTTP to holder API)

---

## 2. System context

```mermaid
flowchart TB
  Partner[Platform partner]
  subgraph gallio_edge [Compose project gallio]
    PC[platform-core :3000]
    ST[connector-stubs :8080]
    RD[(redis :6379)]
  end
  subgraph providers [Compose project gallio-providers]
    PG[(postgres :5432 host 5434)]
    P1[bank001-server … eco003-server]
  end
  Partner -->|POST /v1/scoring/* JWT| PC
  PC -->|POST /v1/fetch| ST
  PC --> RD
  ST -->|POST /api/export x-api-key| P1
  P1 --> PG
  PC -.->|cache miss stub or HTTP| AIC[AiCoreClient port]
  AIC -.->|later| AI[ai-core :8000]
```

**Boundary:** Platform Core talks only to **connector-stubs**. Connector-stubs loads **institution-registry.json**, calls **`POST {baseUrl}/api/export`**, and maps responses via **`@gallio/export-to-features`**. Each **Gallios provider container** owns one Postgres database (`DB_NAME`); Platform Core and connector-stubs **never** connect to provider Postgres.

**Domain alignment:** Fetch and validate only domains listed in [packages/use-case-config/use_case_config.json](../packages/use-case-config/use_case_config.json), derived from [use case to db mapping.md](./use%20case%20to%20db%20mapping.md).

| Use case | Route | Domains |
|----------|-------|---------|
| BNPL | `POST /v1/scoring/bnpl` | `banking`, `wallet`, `bureau`, `telco` |
| Car loan | `POST /v1/scoring/car-loan` | `banking`, `bureau`, `fbr` |
| Home loan | `POST /v1/scoring/home-loan` | `banking`, `bureau`, `fbr`, `utility`, `investment` |
| SME lending | `POST /v1/scoring/sme-lending` | `banking`, `bureau`, `fbr`, `ecommerce`, `utility` |

---

## 3. Monorepo layout

```
gallio/
├── apps/
│   ├── platform-core/          # NestJS — public API + orchestration
│   ├── connector-stubs/        # NestJS — /v1/fetch → export HTTP + feature mapping
│   └── bank-service/ … ecommerce-service/   # 8 Gallios domain apps (28 containers in Compose)
├── libs/
│   └── provider-common/        # TypeORM entities, ExportController, ApiKeyGuard, seeds
├── packages/
│   ├── use-case-config/
│   ├── connector-contracts/
│   ├── export-to-features/     # buildExportRequest + mapExportToFragment
│   ├── http-logging/
│   └── fixtures/aggregated/
├── infra/docker/
│   ├── docker-compose.yml              # platform-core, connector-stubs, redis
│   ├── docker-compose.providers.yml    # postgres + 28 providers
│   ├── institution-registry.json
│   └── postgres/init-databases.sh
└── docs/
    ├── HOLDER_DEPLOYMENT.md
    ├── PAYLOAD_FLOW.md
    └── PLATFORM_CORE_IMPLEMENTATION.md   # this file
```

**Institution identity:** **`{ domain, institutionId }`** on the public API; registry maps to **`{provider_id}-server`** Docker DNS + API key. **Eight Nest apps**, **28 containers**, **28 databases**. Full topology: [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md).

---

## 4. Shared packages

### 4.1 `packages/use-case-config`

- **Single file:** `use_case_config.json` — domains, `rules_variant`, `model_variant` per use case.
- **TS export (required):** `@gallio/use-case-config` loads JSON at build/runtime; no duplicate config in apps.
- **Consumers:** Platform Core (`ConnectionsValidator`, cache hash), **export-to-features** (include lists), future AI Core.

### 4.2 `packages/connector-contracts`

Shared TypeScript types (and optional JSON Schema for CI):

| Type | Purpose |
|------|---------|
| `DataDomainKey` | `ecommerce` \| `utility` \| `telco` \| `investment` \| `banking` \| `wallet` \| `bureau` \| `fbr` |
| `UseCaseKey` | `bnpl` \| `car_loan` \| `home_loan` \| `sme_lending` |
| `DataHolderConnection` | `{ domain, institutionId }` |
| `ScoringRequestBody` | `{ customerId, dataHolderConnections[] }` |
| `ConnectorFetchRequest` | `correlationId`, `customerId`, `domain`, `institutionId`, `useCase`, optional `lookbackDays` |
| `HolderFetchRequest` | Same fields as connector fetch except `domain` (holder knows its domain from env) |
| `HolderFetchResponse` | `holderStatus`, `features` (domain-specific object per PARTNER §2.C) |
| `NormalizedFragment` | PARTNER §2.C: `schemaVersion`, `domain`, `institutionId`, `fetchedAt`, `holderStatus`, `features` |
| `DomainAggregate` | `{ institutions[], rollup? }` |
| `AggregatedData` | envelope + domain keys + `degraded_domains[]` |
| `InternalScoreRequest` | `{ correlationId, use_case, aggregatedData }` |
| `PublicScoreResponse` | `{ correlationId, riskAssessment, explanation, reason }` |

### 4.3 `packages/export-to-features`

Maps **`ConnectorFetchRequest`** → Gallios **export body** and provider **export JSON** → **`NormalizedFragment`** (`holderStatus` + domain `features`). Used by `apps/connector-stubs` only.

### 4.4 `packages/fixtures` (aggregated only)

| Path | Owner | Purpose |
|------|-------|---------|
| `aggregated/{useCase}_golden.json` | platform-core tests / stub AI | Expected **`aggregatedData`** + optional mock score response after live holder + connector path |

**Removed from current stack:** static connector JSON catalogs — institution data comes from provider Postgres via **`POST /api/export`**.

---

## 5. `apps/connector-stubs` (NestJS)

### 5.1 HTTP surface

| Method | Path | Auth | Body / response |
|--------|------|------|-----------------|
| GET | `/health` | none | `{ status: "ok" }` |
| POST | `/v1/fetch` | none (internal network) | Request: `ConnectorFetchRequest` → Response: `NormalizedFragment` |

**Port:** `8080`.

### 5.2 Modules

| Module | Responsibility |
|--------|----------------|
| `RegistryModule` | Load `INSTITUTION_REGISTRY_PATH` — map `"${domain}:${institutionId}"` → `{ baseUrl, apiKey, exportPath }`; **unknown key → 404** |
| `HolderHttpClientModule` | `POST {baseUrl}/api/export` with `x-api-key`; **`@gallio/export-to-features`** → `NormalizedFragment` |
| `FetchModule` | `FetchController` + optional latency sleep (FR-2) before/after holder call |

### 5.3 Behavior (SRS FR-1, FR-2)

- Validate `domain` against eight domain keys.
- Resolve holder `baseUrl` from registry; **no registry entry → HTTP 404** from connector-stubs for that fetch.
- Forward `correlationId`, `customerId`, `useCase`, `lookbackDays` to institution API.
- Set `fetchedAt` on the normalized fragment at connector boundary (ISO-8601).
- Optional simulated latency in `[CONNECTOR_LATENCY_MS_MIN, CONNECTOR_LATENCY_MS_MAX]` in addition to real holder RTT.
- **Do not** query institution Postgres from this app — **HTTP only**.

### 5.4 Environment

| Variable | Default | Meaning |
|----------|---------|---------|
| `PORT` | `8080` | Listen port |
| `INSTITUTION_REGISTRY_PATH` | path to `infra/docker/institution-registry.json` | Holder base URLs |
| `HOLDER_HTTP_TIMEOUT_MS` | `2500` | Per-provider export call (stay under Platform Core 3s connector timeout) |
| `CONNECTOR_LATENCY_MS_MIN` | `0` | FR-2 optional extra delay |
| `CONNECTOR_LATENCY_MS_MAX` | `0` | FR-2 optional extra delay |

---

## 5.5 Gallios provider apps (`apps/*-service`)

Eight domain Nest apps; **one shared image per domain**, **28 Compose services** (env: `PROVIDER_ID`, `DB_NAME`, `API_KEY`, …).

### 5.5.1 HTTP surface (institution-facing, internal network)

| Method | Path | Auth | Body / response |
|--------|------|------|-----------------|
| GET | `/health` | none | Health |
| POST | `/api/export` | `x-api-key` | Export query DTO → **201** export JSON ([openapi.yaml](./openapi.yaml)) |
| GET | `/docs` | none | Swagger UI |

**Port:** `3000` inside container; host **3001–3028** per [docker-compose.providers.yml](../infra/docker/docker-compose.providers.yml).

### 5.5.2 Runtime identity (env per container)

| Variable | Required | Meaning |
|----------|----------|---------|
| `PROVIDER_ID` | yes | e.g. `BANK001` |
| `PROVIDER_NAME` | yes | Display name |
| `PROVIDER_DOMAIN` | yes | Domain key / commercial_bank etc. |
| `DB_NAME` | yes | e.g. `bank001_db` |
| `DB_HOST` / `DB_USER` / `DB_PASSWORD` | yes | Provider Postgres (compose service `postgres`) |
| `API_KEY` | yes | Matches registry entry for connector |
| `SEED_ON_STARTUP` | no | Demo CNIC seed when `true` |

### 5.5.3 Data model

- Entities in **`libs/provider-common`**; TypeORM `synchronize: true` in PoC.
- **One database per institution** on shared Postgres (`init-databases.sh` or `pnpm providers:init-db`).

### 5.5.4 Errors

| Condition | HTTP | Connector behavior |
|-----------|------|-------------------|
| Unknown subject | 404 | `accountMatch: false` fragment |
| Invalid API key | 401 | Upstream error for that fetch |
| DB unavailable | 5xx | Failed fetch → may contribute to `degraded_domains` |

**Deprecated §5.5 legacy:** `apps/data-holder-api` + `POST /v1/open-finance/fetch` on port **9001** — do not use for new work.

---

## 6. `apps/platform-core` (NestJS)

### 6.1 Application bootstrap

| Requirement | Implementation |
|-------------|----------------|
| Framework | NestJS 10+ on Node 20 |
| Validation | Global `ValidationPipe` + class-validator DTOs |
| Config | `@nestjs/config` from env (see §10) |
| Logging | Structured JSON logs; **correlationId** on every line (e.g. nestjs-pino) |
| Routes | Controllers use literal prefix `/v1/...` (no global `/v1` required if paths are full) |

### 6.2 Middleware, guards, interceptors (order)

Execution order for scoring routes:

1. **CorrelationMiddleware** — Read `X-Correlation-Id` or generate UUID v4; store on request + async context (FR-14).
2. **JwtAuthGuard** — Skip for `@Public()` routes (FR-12).
3. **Rate limiting** — `@nestjs/throttler` or custom middleware keyed by JWT `sub` / `partnerId` (FR-13) → **429**.
4. **ValidationPipe** — Body DTO validation → **400**.
5. **DeadlineInterceptor** — Route-specific timeout (§6.5) → **504** if exceeded.

Public routes (`@Public()`): `POST /v1/auth/token`, `GET /v1/health`.

### 6.3 Modules and services (SRP)

| Module | Service / component | Responsibility |
|--------|---------------------|----------------|
| `AuthModule` | `AuthController`, `AuthService`, `JwtStrategy` | Issue JWT; validate on protected routes |
| `HealthModule` | `HealthController` | Liveness |
| `UseCaseConfigModule` | `UseCaseConfigService` | Load JSON; `getDomains(useCase)`, `getVariants(useCase)` |
| `ConnectionsModule` | `ConnectionsValidatorService` | FR-3: coverage, allowed domains, dedupe |
| `ConnectorsModule` | `ConnectorStubHttpClient` | HTTP `POST {CONNECTOR_STUB_BASE_URL}/v1/fetch`, 3s timeout per call |
| `AggregationModule` | `AggregationService` | Fragments → `aggregatedData` with `institutions[]`, rollups, `degraded_domains` |
| `ScoreCacheModule` | `ScoreCacheService` | Canonical hash + Redis GET/SET |
| `AiCoreModule` | `AiCoreClient` (interface), `StubAiCoreClient`, `HttpAiCoreClient` | Score on cache miss |
| `ScoringModule` | 4 controllers + `ScoringOrchestratorService` | Thin HTTP + single workflow |

### 6.4 Public API controllers

| Controller | Method | Path | `UseCaseKey` |
|------------|--------|------|--------------|
| `AuthController` | POST | `/v1/auth/token` | — |
| `HealthController` | GET | `/v1/health` | — |
| `BnplScoringController` | POST | `/v1/scoring/bnpl` | `bnpl` |
| `CarLoanScoringController` | POST | `/v1/scoring/car-loan` | `car_loan` |
| `HomeLoanScoringController` | POST | `/v1/scoring/home-loan` | `home_loan` |
| `SmeScoringController` | POST | `/v1/scoring/sme-lending` | `sme_lending` |

Each scoring controller delegates to:

```text
ScoringOrchestratorService.execute(useCase, body, correlationId)
```

### 6.5 `ScoringOrchestratorService` workflow

```text
1. ConnectionsValidatorService.validate(useCase, dataHolderConnections)
      → throws 400 with code if missing/invalid domain
2. ConnectorFetchPlanner.buildTasks(connections)
      → schedule banking tasks first (log/ordering FR-1a); parallel Promise.all with AbortSignal per task (3s)
3. AggregationService.aggregate(useCase, customerId, correlationId, fetchResults)
      → AggregatedData per AGGREGATED_DATA_TO_AI_CORE.md
4. ScoreCacheService.get(hash) → if hit, return cached PublicScoreResponse
5. AiCoreClient.score({ correlationId, use_case, aggregatedData })
6. ScoreCacheService.set(hash, response, TTL)
7. Map to PublicScoreResponse (camelCase)
```

**Important:** Holder consent failure → `holderStatus` in fragment → domain may land in `degraded_domains`; **never HTTP 403** for holder consent (SRS §2.3).

**Banking degradation:** If `banking` required and fully degraded, still return HTTP 200 with aggregated payload; rules (future AI Core) apply `hard_stop` — Platform Core does not short-circuit unless product adds policy later.

### 6.6 `ConnectionsValidatorService`

| Check | HTTP | Error code (example) |
|-------|------|----------------------|
| Missing `customerId` or empty connections | 400 | `INVALID_REQUEST` |
| Domain not in `USE_CASE_CONFIG[useCase].domains` | 400 | `DOMAIN_NOT_ALLOWED` |
| Required domain absent from connection list | 400 | `MISSING_REQUIRED_DOMAIN` |
| Duplicate `(domain, institutionId)` | dedupe silently | — |

### 6.7 `ConnectorStubHttpClient`

- **URL:** `${CONNECTOR_STUB_BASE_URL}/v1/fetch`
- **Body:** `ConnectorFetchRequest` (no consent field)
- **Timeout:** 3000 ms per call (`AbortController`)
- **Errors:** Network/timeout/holder 404 → treat as failed institution; contribute to `degraded_domains` if all institutions for that domain fail
- **Logging:** Tag banking fetches as `priority=banking`

### 6.8 `AggregationService`

**Input:** List of `{ domain, institutionId, fragment | error }`.

**Output:** `AggregatedData`:

- Envelope: `schemaVersion`, `correlationId`, `useCase`, `fetchedAt`, `subjectContext`, `degraded_domains`
- Per successful domain: `{ institutions: [{ institutionId, holderStatus, features }], rollup? }`
- Sort `institutions[]` by `institutionId` asc for stable cache hash

**Rollups:** Per [AGGREGATED_DATA_TO_AI_CORE.md §4](./AGGREGATED_DATA_TO_AI_CORE.md) (wallet/banking sums; bureau do not sum tradelines).

**DB mapping:** Holder APIs populate `features` from columns in [use case to db mapping.md](./use%20case%20to%20db%20mapping.md); aggregation does not re-query DB.

### 6.9 `ScoreCacheService`

| Requirement | Detail |
|-------------|--------|
| Hash input | `{ use_case, rules_variant, model_variant, aggregatedData }` canonical JSON (sorted keys) |
| Key | `score_cache:{sha256}` |
| Value | JSON: `{ riskAssessment, explanation, reason }` |
| TTL | `SCORE_CACHE_TTL_SECONDS` (default 86400) |
| Hit path | Skip `AiCoreClient` |
| Redis down | `REDIS_UNAVAILABLE_BEHAVIOR=bypass` → always miss AI; `fail` → **503** |

**Note:** Cache hit still runs fetch + aggregate + hash in SRS order rule; only AI Core is skipped on hit.

### 6.10 `AiCoreModule` (Phase 1)

| Implementation | When | Behavior |
|----------------|------|----------|
| `StubAiCoreClient` | `AI_CORE_STUB_MODE=golden` (default in dev) | Return deterministic `riskAssessment`, `explanation`, `reason` from fixture or minimal mock per use case |
| `HttpAiCoreClient` | `AI_CORE_URL` set and stub mode off | `POST /internal/score` per SRS §7.3 |
| None | No URL and stub off | **503** `AI_CORE_UNAVAILABLE` |

Stub must **not** block local E2E when AI Core container is omitted from Compose.

### 6.11 Auth (`AuthModule`)

**`POST /v1/auth/token`** (public):

- Request: `{ clientId, clientSecret }` (or API key pair — team convention)
- v1 validation: look the client ID up in the platform database and compare a hash of the secret (`fintech` table)
- Response: `{ accessToken, expiresIn }` JWT signed with `JWT_SECRET`
- JWT claims: `sub` = partnerId, `iat`, `exp`

Scoring routes: `Authorization: Bearer <token>`.

### 6.12 Optional dev-only endpoint

Behind `ENABLE_DEBUG_ROUTES=true`:

- `POST /internal/debug/aggregate` — same body as scoring but returns `{ aggregatedData }` only (no cache, no AI). **Must not** be enabled in production.

---

## 7. HTTP contracts (summary)

### 7.1 Scoring request (all four routes)

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" }
  ]
}
```

No `consentToken`. Must cover all domains for the use case.

### 7.2 Scoring response

```json
{
  "correlationId": "uuid",
  "riskAssessment": { },
  "explanation": "string",
  "reason": "string"
}
```

Shape of `riskAssessment`: SRS §7.2 (populate fields per use case; null unused).

### 7.3 Internal connector fetch

Platform Core → connector-stubs: [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md) §2.B.

### 7.4 Internal provider export (connector-stubs → Gallios)

connector-stubs → **`POST {baseUrl}/api/export`** (see [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md) Step C):

**Request** (built by `buildExportRequest`)

```json
{
  "cnic": "42101-1234567-1",
  "include": ["accounts", "loans", "cards", "transactions"],
  "start_date": "2025-08-05",
  "end_date": "2026-08-05"
}
```

Headers: `x-api-key` from registry.

**Response (201)** — domain export JSON (`provider_id`, `identity`, included relations). Connector maps to **`NormalizedFragment`** via `@gallio/export-to-features`.

**Legacy:** `POST /v1/open-finance/fetch` on `data-holder-api` (:9001) is deprecated.

`features` shape is domain-specific (PARTNER §2.C). Connector adds `schemaVersion`, `domain`, `institutionId`, `fetchedAt`.

### 7.5 Internal AI (future / HttpAiCoreClient)

```json
{
  "correlationId": "uuid",
  "use_case": "bnpl",
  "aggregatedData": { }
}
```

---

## 8. Error model

| Status | When |
|--------|------|
| 400 | DTO validation, connection list / domain errors |
| 401 | Missing or invalid JWT |
| 429 | Rate limit exceeded |
| 503 | Redis fail-closed; AI Core unavailable (stub disabled) |
| 504 | Gateway deadline exceeded |

Do **not** use 403 for holder consent denial.

---

## 9. Non-functional requirements (Platform Core)

| NFR | Target |
|-----|--------|
| Client deadline | 15s BNPL / car / SME; 30s home loan (`GATEWAY_DEADLINE_*`) |
| AI Core HTTP timeout | 12s max, ≤1 retry if deadline allows (SRS §6) — applies when Http client enabled |
| Connector per-call timeout | 3s (includes holder API RTT) |
| State | No customer DB on Platform Core; Redis cache only for derived scores; holder data in institution Postgres |
| Observability | correlationId in logs; log cache hit/miss, fetch counts, degraded_domains, holder baseUrl (not secrets) |
| Security | TLS in prod; secrets from env; holder APIs on private network in Compose |

---

## 10. Environment variables

| Variable | Service | Required | Description |
|----------|---------|----------|-------------|
| `JWT_SECRET` | platform-core | yes | JWT signing |
| `DEMO_FINTECH_CLIENT_ID` / `DEMO_FINTECH_CLIENT_SECRET` | platform-core | hosted | Demo fintech seeded for the token endpoint (local: well-known dev pair) |
| `CONNECTOR_STUB_BASE_URL` | platform-core | yes | e.g. `http://connector-stubs:8080` |
| `REDIS_URL` | platform-core | yes | e.g. `redis://redis:6379` |
| `SCORE_CACHE_TTL_SECONDS` | platform-core | no | Default 86400 |
| `REDIS_UNAVAILABLE_BEHAVIOR` | platform-core | no | `bypass` \| `fail` |
| `GATEWAY_DEADLINE_MS` | platform-core | no | 15000 |
| `GATEWAY_DEADLINE_HOME_LOAN_MS` | platform-core | no | 30000 |
| `AI_CORE_URL` | platform-core | no | Future real AI Core |
| `AI_CORE_STUB_MODE` | platform-core | no | `golden` \| `off` |
| `ENABLE_DEBUG_ROUTES` | platform-core | no | `true` for debug aggregate |
| `INSTITUTION_REGISTRY_PATH` | connector-stubs | yes | JSON map — 28 entries |
| `HOLDER_HTTP_TIMEOUT_MS` | connector-stubs | no | Default 2500 |
| `CONNECTOR_LATENCY_MS_*` | connector-stubs | no | FR-2 optional |
| `PROVIDER_ID` / `DB_NAME` / `API_KEY` | each *-service | yes | Per [docker-compose.providers.yml](../infra/docker/docker-compose.providers.yml) |

See [.env.example](../.env.example).

### 10.1 Institution registry (example)

**File:** `infra/docker/institution-registry.json` (**28 keys**)

```json
{
  "banking:hbl": {
    "baseUrl": "http://bank001-server:3000",
    "providerId": "BANK001",
    "apiKey": "${API_KEY_HBL}",
    "exportPath": "/api/export"
  },
  "wallet:jazzcash": {
    "baseUrl": "http://wal001-server:3000",
    "providerId": "WAL001",
    "apiKey": "${API_KEY_JAZZCASH}",
    "exportPath": "/api/export"
  }
}
```

Extend for all institutions in registry. **Missing key → connector 404** for that fetch.

---

## 11. Docker Compose

**Files:**

| File | Project name | Services |
|------|--------------|----------|
| [docker-compose.providers.yml](../infra/docker/docker-compose.providers.yml) | `gallio-providers` | `postgres`, 28 × `*-server` |
| [docker-compose.yml](../infra/docker/docker-compose.yml) | `gallio` | `platform-core`, `connector-stubs`, `redis` |

**Command:** `pnpm stack:up` (providers first, then platform). **Detail:** [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [infra/docker/README.md](../infra/docker/README.md).

### 11.1 Platform project (`gallio`)

| Service | Build | Host port |
|---------|-------|-----------|
| `platform-core` | `apps/platform-core/Dockerfile` | 3000 |
| `connector-stubs` | `apps/connector-stubs/Dockerfile` | 8080 |
| `redis` | `redis:7-alpine` | 6379 |

Connector joins external network **`gallio-providers`**.

### 11.2 Provider project (`gallio-providers`)

| Service | Image | Host port |
|---------|-------|-----------|
| `postgres` | `postgres:16-alpine` | **5434** → 5432 |
| `bank001-server` … | `gallio-providers/{domain}-service:latest` (8 images, 28 services) | **3001–3028** |

**DB bootstrap:** `init-databases.sh` on first volume init; if volume predates Gallios: **`pnpm providers:init-db`**.

### 11.3 Network exposure

- **Public:** `platform-core:3000`, optional provider `/docs` on 3001–3028 for debugging.
- **Internal:** connector-stubs ↔ providers on `gallio-providers` network.
- **Omit in Phase 1:** `ai-core`, Langfuse container (stub mode on platform-core).

---

## 12. Testing requirements

| Layer | Scope |
|-------|--------|
| Unit | `ConnectionsValidatorService`, `AggregationService` (multi-wallet), `ScoreCacheService` (hash stability), holder feature mappers |
| Integration | Compose: postgres + one provider + connector-stubs returns fragment from live **`/api/export`** |
| E2E | Auth → BNPL score with domain list; second request cache hit |
| CI | `pnpm verify:config`; turbo `build` / `test` / `lint` |

**Golden references:** [packages/fixtures/aggregated/](../packages/fixtures/aggregated/) — compare orchestrator output after holder DB seeds, not static connector JSON.

---

## 13. Implementation phases (checklist)

- [x] **P1** — `connector-contracts`, `use-case-config`, `export-to-features`, `provider-common` entities
- [x] **P2** — Gallios `apps/*-service` + `POST /api/export` + provider Dockerfiles
- [x] **P3** — `connector-stubs` (registry + export HTTP client) + Dockerfile
- [x] **P4** — `platform-core`: auth, health, scoring routes
- [x] **P5** — Aggregation + Redis + validator + connector client
- [x] **P6** — Orchestrator + stub AI + dual compose + E2E + READMEs
- [ ] **P7** — Real `ai-core` container (optional; stub sufficient for PoC)

---

## 14. Traceability to SRS

| SRS | This document |
|-----|----------------|
| FR-3, FR-3a–d | §6.6, §6.7, §7.1 |
| FR-4, FR-4a–c | §6.5, §6.9 |
| FR-12, FR-13, FR-14 | §6.2, §6.11 |
| FR-1, FR-1a, FR-2 | §5, §5.5, §6.7 — stubs replaced by holder HTTP + DB |
| §4.3.1 connections | §6.6, §7.1 |
| §7.1 public API | §6.4, §7 |
| §9 modules | §6.3 |
| §10 Docker | §11 |

---

## 15. Related documents

| Document | Role |
|----------|------|
| [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) | Postgres + per-institution containers, registry, onboarding |
| [infra/docker/README.md](../infra/docker/README.md) | Compose quick start |
| [srs.md](./srs.md) | Product + system requirements |
| [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md) | Fragment + feature schemas |
| [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md) | Merge rules + golden payloads |
| [IMPLEMENTATION_BLUEPRINT.md](./IMPLEMENTATION_BLUEPRINT.md) | Repo-wide blueprint |
| [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) | Provider columns → holder `features` |
| [provider_db_diagrams.md](./provider_db_diagrams.md) | Provider ERD → domain schemas |

---

*End of Platform Core Implementation Requirements (Phase 1)*
