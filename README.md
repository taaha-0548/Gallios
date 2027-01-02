# Gallios — Open Finance & Risk Scoring Platform

Monorepo for the **Open Finance Data Aggregation & AI Credit/Risk Scoring Platform** (compliant with Engineering **SRS v1.8**).

---

## ⚡ Quick Start Setup

### Prerequisites
* **Node.js**: `v20.x` or later
* **pnpm**: `v9.15.0` or later (`corepack enable pnpm`)
* **Docker & Docker Desktop**: Running on host system

---

### 🚀 Commands to Start the Application

#### Option A: Full Production Stack (All 28 Data Holders + Platform + AI Core + Web Portal)
```bash
# 1. Start all 28 Data Holder containers + Platform Core + AI Core + Redis
pnpm stack:up

# 2. Start the commercial underwriting web portal (http://localhost:3030)
pnpm dev:web
```

#### Option D: Observability Stack (Grafana, Tempo, Prometheus, Loki)
```bash
# Start platform + agent pipeline + observability stack
pnpm stack:obs

# Open Grafana dashboards in browser: http://localhost:3300
# Open Prometheus (+ Alerts):        http://localhost:9090
```

#### Option E: Full Stack with Blockchain Audit Ledger (Anvil EVM + AuditLedger.sol)
```bash
# First time (builds images):
pnpm stack:ledger

# Subsequent starts (instant, no rebuild, ~10 lite providers + platform + obs + ledger):
pnpm stack:lite

# Run end-to-end smoke suite including ledger anchoring & tamper detection
pnpm e2e:smoke:ledger

# Prune dangling/unused Docker images to free disk space:
pnpm stack:clean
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

#### Option D: Observability Stack (Grafana, Tempo, Prometheus, Loki)
```bash
# Start platform + agent pipeline + observability stack
pnpm stack:obs

# Open Grafana dashboards in browser: http://localhost:3300
# Open Prometheus (+ Alerts):        http://localhost:9090
```

#### Option E: Full Stack with Blockchain Audit Ledger (Anvil EVM + AuditLedger.sol)
```bash
# First time (builds images):
pnpm stack:ledger

# Subsequent starts (instant, no rebuild, ~10 lite providers + platform + obs + ledger):
pnpm stack:lite

# Run end-to-end smoke suite including ledger anchoring & tamper detection
pnpm e2e:smoke:ledger

# Prune dangling/unused Docker images to free disk space:
pnpm stack:clean
```

---

### Step-by-Step Launch

1. **Configure Environment Variables**:
   Copy `.env.example` to `.env` and set your API keys:
   ```bash
   cp .env.example .env
   ```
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
| **pipeline-crew** (agent pipeline) | http://localhost:8100/docs | CrewAI Flow agents: consent → aggregation → validation → compliance → features → routing → audit |
| **Grafana** (with `pnpm stack:obs`) | http://localhost:3300 | Pipeline / Model / LLM / Audit dashboards, Tempo traces, Loki logs |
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

---

## 🛠️ Package Manager Scripts

| Command | Action |
|---|---|
| `pnpm dev` / `pnpm dev:api` | Starts `platform-core` locally with watch mode (`nest start --watch`) |
| `pnpm dev:web` / `pnpm --filter @gallio/gallio-web dev` | Starts commercial Web Portal on `http://localhost:3030` |
| `pnpm build:providers` | Builds provider-common, export-to-features, eight `*-service` apps |
| `pnpm stack:up` | Build providers + start all 28 + platform stack |
| `pnpm stack:down` | Stop platform and provider composes |
| `pnpm dev:docker` | Alias for `stack:up` |
| `pnpm providers:up` | All 28 providers + provider Postgres only |
| `pnpm providers:up:lite` | Scoring subset (~10 providers) + Postgres |
| `pnpm docker:up` | Platform + redis + connector (providers must be running) |
| `pnpm test` | Executes Jest unit test suite across all workspace projects |
| `pnpm stack:obs` | Platform + agent pipeline + observability stack (OTel, Tempo, Prometheus, Loki, Grafana) |
| `pnpm stack:ledger` | `stack:obs` + local Anvil chain + `AuditLedger.sol` (blockchain audit ledger) |
| `pnpm e2e:smoke` / `e2e:smoke:ledger` | End-to-end checks against the running Docker stack |
| `pnpm pipeline:test` | pipeline-crew pytest suite (needs its Python venv) |

---

## 🏗️ Architecture & Monorepo Structure (SRS v1.8)

```
apps/
  platform-core/       # NestJS — Public Gateway, Auth JWT, Aggregation, Redis Cache, AI Core Client
  connector-stubs/     # NestJS — Adapter: /v1/fetch → provider POST /api/export
  ai-core/             # FastAPI + LangGraph — AI risk engine (stacked models, federated learning) + Groq explainability
  pipeline-crew/       # FastAPI + CrewAI Flow — platform-core agent pipeline (consent … audit) + ledger anchoring
contracts/             # Foundry project — AuditLedger.sol (blockchain audit ledger), tests, deploy script
  gallio-web/          # Next.js — Commercial Credit Portal & Underwriting Dashboard (:3030)
  bank-service/ … ecommerce-service/   # 8 Gallios domain provider apps (28 containers)
libs/
  provider-common/     # Shared TypeORM entities, ApiKeyGuard, export DTOs
packages/
  export-to-features/  # Export JSON → NormalizedFragment for connector-stubs
  connector-contracts/ # Shared TypeScript interfaces, contracts & use-case schemas
  use-case-config/     # Authoritative rules_variant & model_variant mapping
  http-logging/        # Shared Nest HTTP request/response logging interceptor
  otel-node/           # @gallio/otel — OpenTelemetry bootstrap, application-id traces, JSON logger
  fixtures/            # Test / golden aggregatedData payloads for scoring
infra/docker/          # Docker Compose (incl. docker-compose.observability.yml), registry, Postgres setup
infra/observability/  # OTel collector, Tempo, Loki/Alloy, Prometheus + alerts, Grafana dashboards
tooling/               # Build & dev helper scripts (compose generators, verifiers)
mock/                  # Synthetic population generators + Postgres loader
```

---

## 🧠 Credit Models, Datasets & Federated Learning

### Datasets
No public Pakistani source has borrower-level loan outcomes, so each product is trained on **one real published loan
book** (never pooled); the Pakistani data sets are used for Pakistani-only models and calibration. Datasets live under
`data/` (git-ignored; Git LFS) and are rebuilt by the scripts below.

| Product / task | Source | Rows | Default (label) rate |
|---|---|---|---|
| BNPL | Home Credit (consumer loans + bureau/instalment history) | 307,511 | 8.1% |
| Car loan | L&T vehicle loans (India) | 233,154 | 21.7% |
| Home loan | LendingClub home-purpose loans 2007–2016 (US) | 74,467 | 17.9% |
| SME | SBA 7(a) loans FY2010–2016 (US) | 309,234 | 7.3% |
| PK credit access | PBS HIES 2024-25 households (label: owes a loan) | 30,108 | 17.5% |
| PK COD non-payment | Pakistani e-commerce COD orders (cancelled/refunded) | 182,187 | 31.6% |
| PK order failure | Pakistani e-commerce, all orders | 407,460 | 49.5% |

Model-ready files: `data/model_ready/` (loan books, `scripts/model_v2/build_model_datasets.py`) and
`data/model_ready_pk/` (Pakistani tasks, `scripts/model_pk/`). Each product has a **research** feature set (every
origination-time field) and a **deployable** set (unit-free fields the consented connector payload can supply).

### Final (live) models: `apps/ai-core/app/models/`
One **GalliosStack** per product (`app/ml/stack.py`): logistic regression + random forest + XGBoost, trained on 5-fold
out-of-fold predictions and combined by a logistic meta-learner with non-negative weights. Risk features are monotone in
every learner (monotone RF/XGBoost, sign-constrained LR), so a riskier value can never lower the PD. Decisions use the
hybrid rule: the rules scorecard (SBP limits) has the final say on declines, out-of-range inputs and strong rules/model
disagreement. Every model file and its training data are hashed in `model_registry.json` and anchored on-chain.

| Product | Live (deployable) test AUC | Research-set stack AUC |
|---|---|---|
| BNPL | 0.732 | 0.790 |
| Car loan | 0.617 | 0.664 |
| Home loan | 0.643 | 0.733 |
| SME | 0.593 | 0.696 |

Pakistani-only stacks (research features): credit access **0.813**, COD non-payment **0.687**, order failure **0.762**
(test AUC). Accuracy is always reported next to the predict-nobody-defaults baseline, because defaults are rare.

### Federated learning
Lenders train one shared model without sharing customer rows: pairwise-mask secure aggregation, FedAvg/FedProx and
DP-FedAvg logistic regression, and a **lossless federated histogram GBDT** that matches the pooled model's test AUC on
all seven tasks. Every round is hash-chained and its Merkle root is published as an `FL_MODEL_PUBLISHED` audit event;
the federated model runs in shadow mode on live requests. Code: `apps/ai-core/app/federated/`; details:
[docs/FEDERATED_LEARNING_IMPLEMENTATION.md](docs/FEDERATED_LEARNING_IMPLEMENTATION.md).

### Reproduce
```bash
bash apps/ai-core/models_v3/run_all.sh          # loan-book stacks (both feature sets) -> live models in app/models
bash apps/ai-core/models_pk/run_pk.sh           # Pakistani-only models (raw + PCA)
bash apps/ai-core/models_fl/run_fl.sh           # federated experiments (7 tasks)
python -I apps/ai-core/scripts/register_models.py   # refresh model_registry.json
bash docs/ieee_report/build.sh                  # regenerate every table/figure and compile the IEEE report
```
All runs are resumable and seeded (42). Prediction caches and intermediate models are not committed; the result JSONs
(`models_v3/`, `models_pk/`, `models_fl/`) and federated round logs are.

### Reports
- **IEEE paper**: [docs/ieee_report/main.pdf](docs/ieee_report/main.pdf) (system design, agents, models, federated
  learning, SBP alignment, glossary). Diagram style guide: `docs/ieee_report/skills/ieee-diagrams/SKILL.md`.
- **Presentation**: [docs/presentation/Gallios-Presentation.pptx](docs/presentation/Gallios-Presentation.pptx). Slide template and
  style guide: [.claude/skills/gallios-slides/SKILL.md](.claude/skills/gallios-slides/SKILL.md).
- Engine overview and limitations: [docs/ML_CREDIT_SCORING_ENGINE.md](docs/ML_CREDIT_SCORING_ENGINE.md);
  SBP rules: [docs/SBP_REGULATORY_ALIGNMENT.md](docs/SBP_REGULATORY_ALIGNMENT.md).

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
| **[Agent Pipeline](docs/PIPELINE_AGENTS.md)** | CrewAI Flow agents, outcomes, idempotency, audit hash chain |
| **[Observability](docs/OBSERVABILITY.md)** | One trace per application, JSON logs, metrics, dashboards, alerts |
| **[Blockchain Ledger](docs/BLOCKCHAIN_LEDGER.md)** | On-chain Merkle anchoring of the audit trail, verify API, model registry |
| **[ML Credit Scoring Engine](docs/ML_CREDIT_SCORING_ENGINE.md)** | Live models, datasets, hybrid decision rule, limitations |
| **[Federated Learning](docs/FEDERATED_LEARNING_IMPLEMENTATION.md)** | How FL is implemented: secure aggregation, federated GBDT, round log, on-chain registration |
| **[SBP Regulatory Alignment](docs/SBP_REGULATORY_ALIGNMENT.md)** | SBP/SECP limits enforced by the rules layer and their sources |
| **[IEEE Report](docs/ieee_report/main.pdf)** | Full paper: system, agents, models, results, federated learning |
