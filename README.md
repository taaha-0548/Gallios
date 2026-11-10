# Gallios — Open Finance & Risk Scoring Platform

[![CI](https://github.com/taaha-0548/Gallios/actions/workflows/ci.yml/badge.svg?branch=dev_shazan)](https://github.com/taaha-0548/Gallios/actions/workflows/ci.yml?query=branch%3Adev_shazan)

Monorepo for the **Open Finance Data Aggregation & AI Credit/Risk Scoring Platform** (compliant with Engineering **SRS v1.8**).

---

## ⚡ Quick Start Setup

### Prerequisites
* **Node.js**: `v20.x` or later
* **pnpm**: `v9.15.0` or later (`corepack enable pnpm`)
* **Docker & Docker Desktop**: Running on host system

---

### 🚀 Commands to Start the Application

First time on a fresh clone: run `pnpm install` and `cp .env.example .env` (see [Step-by-Step Launch](#step-by-step-launch)).

#### Option A: Full Stack (All 28 Data Holders + Platform + AI Core + Web Portal)
```bash
# 1. Start all 28 Data Holder containers + Platform Core + AI Core + Redis
pnpm stack:up

# 2. Start the commercial underwriting web portal (http://localhost:3030)
pnpm dev:web
```

#### Option B: Lightweight / Fast Dev Stack (~10 Core Data Holders + Platform + AI Core + Web Portal)
If you want to save RAM and start only the essential scoring subset of data holders (`HBL`, `JazzCash`, `DataCheck`, `FBR`, `LESCO`, etc.):
```bash
# 1. Start lightweight subset of ~10 data holders + Postgres
pnpm providers:up:lite

# 2. Start platform core, redis, and AI core
pnpm docker:up

# 3. Start the commercial underwriting web portal
pnpm dev:web
```

#### Option C: Instant Start (Pre-built Docker Images)
If you have already built the containers once and want to launch instantly without rebuilding:
```bash
# 1. Start existing containers instantly without build overhead
pnpm stack:start

# 2. Start the commercial underwriting web portal (http://localhost:3030)
pnpm dev:web
```

---

### Step-by-Step Launch

1. **Configure Environment Variables**:
   Copy `.env.example` to `.env` and set your API keys:
   ```bash
   cp .env.example .env
   ```
   Its placeholder secrets (`JWT_SECRET`, `API_KEY_*`) are local-only and work as-is locally; a deployed platform-core refuses the default `JWT_SECRET`.
   * **`GROQ_API_KEY`**: Set your live key from [console.groq.com](https://console.groq.com) for AI prose explanations.
   * **`API_KEY_*`**: Provider microservice API keys (mapped dynamically in `infra/docker/institution-registry.json`).

2. **Start the Platform Stack**:
   ```bash
   pnpm install
   pnpm stack:up    # Gallios providers (28) + platform-core + connector + redis + ai-core
   ```

3. **Launch the Commercial Underwriting Web Portal**:
   ```bash
   pnpm dev:web     # Commercial Credit Web Portal on http://localhost:3030
   ```

Stop everything: `pnpm stack:down`.

**Database topology** (two isolated Postgres instances — see [docs/HOLDER_DEPLOYMENT.md](./docs/HOLDER_DEPLOYMENT.md)):

| Postgres | Host port | Credentials | Holds |
|---|---|---|---|
| Provider Postgres (`gallio-providers-postgres`) | **5434** | `gallio` / `gallio` | 28 provider DBs (`bank001_db` … `eco003_db`) |
| Platform Postgres (`gallio-postgres`) | **5433** | `platform` / `platform-secret` | `platform_core_db` (audit logs only) |

The Gallios providers and the fintech platform are on **separate Docker networks** (`gallio-providers` vs `gallio_default`) so neither can reach the other's database. Bulk synthetic data for the provider DBs: see [mock/README.md](./mock/README.md).

#### Legacy removed

JSONB `data-holder-api`, `stub_*` databases, and `pnpm docker:init` are no longer part of Docker or this repository.

---

## 📖 Interactive Applications & API Documentation

| Application / Service | URL / Port | Description |
|---|---|---|
| **Gallios Web Portal** | **http://localhost:3030** | Commercial Credit Portal & Underwriting Dashboard |
| **Platform Core** (partner API) | http://localhost:3000/docs | Public Open Finance Gateway & Scoring Endpoint |
| **AI Core** (FastAPI Engine) | http://localhost:8000/docs | LangGraph Risk Engine & Groq LLM Explainability |
| **Connector stubs** | http://localhost:8080/docs | Adapter: `/v1/fetch` $\rightarrow$ provider `POST /api/export` |
| **Gallios providers** (export) | http://localhost:3001/docs … :3028/docs | 28 Open Finance Data Holders (Banking, Bureau, FBR, etc.) |

See [docs/SWAGGER_UI_REFERENCE.md](./docs/SWAGGER_UI_REFERENCE.md) for hop mapping (A–I).

### Quick API Exploration Flow
1. **Get Authorization Token**:
   ```bash
   curl -X POST http://localhost:3000/v1/auth/token \
     -H "Content-Type: application/json" \
     -d '{"clientId": "dev-partner", "clientSecret": "dev-secret-change-me"}'
   ```
2. **Execute Scoring Request (BNPL)**:
   ```bash
   curl -X POST http://localhost:3000/v1/scoring/bnpl \
     -H "Authorization: Bearer <YOUR_ACCESS_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{
       "customerId": "42101-1234567-1",
       "dataHolderConnections": [
         { "domain": "banking", "institutionId": "hbl" },
         { "domain": "wallet", "institutionId": "jazzcash" },
         { "domain": "wallet", "institutionId": "sadapay" },
         { "domain": "bureau", "institutionId": "datacheck" },
         { "domain": "telco", "institutionId": "jazz" }
       ]
     }'
   ```
3. **Verify Redis Cache Hit**: Repeat the exact request above. The response returns instantly from Redis cache without invoking external data fetches.

### HTTP request/response logs

With `HTTP_LOG_ENABLED=true` (default in local/dev Docker via `.env`), each Nest service logs **incoming** API calls and **outbound** fetches with JSON bodies (secrets redacted). Health checks are skipped unless `HTTP_LOG_HEALTH=true`.

- Local `pnpm dev` → logs in that terminal (`platform-core`).
- Docker → `docker compose -f infra/docker/docker-compose.yml logs -f platform-core connector-stubs`

See `.env.example` for `HTTP_LOG_MAX_BODY_CHARS` and `HTTP_LOG_SKIP_PATHS`.

### Operator: list, disable and re-enable a fintech

```bash
pnpm --filter @gallio/platform-core fintechs list                          # name, client ID, status, subscriptions
pnpm --filter @gallio/platform-core fintechs disable <client ID or email>  # email = the developer's sign-up email
pnpm --filter @gallio/platform-core fintechs enable  <client ID or email>
```

A disabled fintech gets `403 FINTECH_DISABLED` from `POST /v1/auth/token` (once its secret checks out) and from every
call made with an access token it already holds, on the very next call. Re-enabling restores access with the same
credentials and tokens (unless the secret was rotated meanwhile). A disabled fintech's developer can still sign in and
see the status. The script connects with `DB_*` like the app does, so on the host point those at the platform
Postgres (`DB_PORT=5433 DB_USER=platform DB_PASSWORD=platform-secret DB_NAME=platform_core_db`), not the provider one the
root `.env` sets.

---

## 🛠️ Package Manager Scripts

| Command | Action |
|---|---|
| `pnpm dev` / `pnpm dev:api` | Starts `platform-core` locally with watch mode (`nest start --watch`) |
| `pnpm dev:web` / `pnpm --filter @gallio/gallio-web dev` | Starts commercial Web Portal on `http://localhost:3030` |
| `pnpm build:providers` | Builds provider-common, export-to-features (and the packages it needs), eight `*-service` apps |
| `pnpm stack:up` | Build providers + start all 28 + platform stack |
| `pnpm stack:down` | Stop platform and provider composes |
| `pnpm dev:docker` | Alias for `stack:up` |
| `pnpm providers:up` | All 28 providers + provider Postgres only |
| `pnpm providers:up:lite` | Scoring subset (~10 providers) + Postgres |
| `pnpm docker:up` | Platform + redis + connector (providers must be running) |
| `pnpm test` | Executes Jest unit test suite across all workspace projects |

---

## 🏗️ Architecture & Monorepo Structure (SRS v1.8)

```
apps/
  platform-core/       # NestJS — Public Gateway, Auth JWT, Aggregation, Redis Cache, AI Core Client
  connector-stubs/     # NestJS — Adapter: /v1/fetch → provider POST /api/export
  ai-core/             # FastAPI + LangGraph — AI risk engine + Groq explainability
  gallio-web/          # Next.js — Commercial Credit Portal & Underwriting Dashboard (:3030)
  bank-service/ … ecommerce-service/   # 8 Gallios domain provider apps (28 containers)
libs/
  provider-common/     # Shared TypeORM entities, ApiKeyGuard, export DTOs
packages/
  export-to-features/  # Export JSON → NormalizedFragment for connector-stubs
  connector-contracts/ # Shared TypeScript interfaces, contracts & use-case schemas
  use-case-config/     # Authoritative rules_variant & model_variant mapping
  http-logging/        # Shared Nest HTTP request/response logging interceptor
  fixtures/            # Test / golden aggregatedData payloads for scoring
infra/docker/          # Docker Compose, institution registry, Postgres SQL setup
tooling/               # Build & dev helper scripts (compose generators, verifiers)
mock/                  # Synthetic population generators + Postgres loader
```

---

## 📑 Core Documentation

| Document | Purpose |
|---|---|
| **[SRS v1.8](docs/srs.md)** | **Authoritative Specification** — architecture, APIs, Redis cache, connections list |
| **[System Overview](docs/SYSTEM_OVERVIEW.md)** | **End-to-end walkthrough** — components, topology, scoring flow, security|
| **[Platform Core Spec](docs/PLATFORM_CORE_IMPLEMENTATION.md)** | Implementation guide — gateway, middleware, modules, connector-stubs, tests |
| **[Data Holder Deployment](docs/HOLDER_DEPLOYMENT.md)** | Multi-tenant hosting specs & institution registry layout |
| **[Partner Payload Spec](docs/PARTNER_PAYLOAD_SPEC.md)** | Data fetch contracts & aggregatedData JSON schemas |
| **[Aggregated Data → AI Core](docs/AGGREGATED_DATA_TO_AI_CORE.md)** | Multi-institution data merging & golden payloads |
| **[Provider DB Diagrams](docs/provider_db_diagrams.md)** | Entity-Relationship Diagrams (ERDs) for all 8 domains |
