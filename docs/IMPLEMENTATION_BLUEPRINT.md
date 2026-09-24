# Implementation Blueprint — Gallios v1 (SRS v1.8)

Engineering companion to [srs.md](./srs.md). Use the **SRS** for requirements; use this doc for **repo layout, connector + Gallios provider stack, and monorepo setup**.

**Authority:** For v1, **SRS v1.8** + [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) + [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md). Legacy `data-holder-api` path is **deprecated**.

**Deploy topology:** [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) — 28 databases, 28 provider containers, 8 domain Nest apps, two Compose projects.

---

## 1. Repository snapshot

Application services are **implemented** in the monorepo. **Build spec:** [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md). Layout matches SRS modules (§9) and shared config (§4.1, FR-11).

---

## 2. Connector + Gallios provider architecture

### 2.1 Goals (SRS)

| Requirement | Detail |
|-------------|--------|
| FR-1 | Eight domain types: `ecommerce`, `utility`, `telco`, `investment`, `banking`, `wallet`, `bureau`, `fbr` |
| FR-1a | Banking: priority logging, always in `degraded_domains` on failure, rules default hard_stop (§4.3) |
| FR-1b | Each institution: **Postgres DB** + **Gallios provider** (`POST /api/export`); connector maps export → `NormalizedFragment` |
| FR-2 | Optional latency simulation on connector-stubs (env) |
| §3.1 | Provider APIs = **data partner** boundary; AI Core does not fetch partners |

### 2.2 Request path

```text
Platform Core  →  connector-stubs POST /v1/fetch
               →  institution registry lookup (domain:institutionId)
               →  Gallios provider POST /api/export (x-api-key)
               →  @gallio/export-to-features → holderStatus + features
               →  NormalizedFragment → AggregationService
```

### 2.3 Port pattern

`AggregationService` validates connections, then calls **`ConnectorStubClient`** once per `{ domain, institutionId }` (HTTP to `CONNECTOR_STUB_BASE_URL/v1/fetch` in v1).

```typescript
export type DataDomainKey =
  | 'ecommerce' | 'utility' | 'telco' | 'investment'
  | 'banking' | 'wallet' | 'bureau' | 'fbr';

export interface ConnectorFetchRequest {
  correlationId: string;
  customerId: string;
  domain: DataDomainKey;
  institutionId: string;
  useCase: string;
}

export interface IConnectorStubClient {
  fetch(req: ConnectorFetchRequest, signal?: AbortSignal): Promise<NormalizedFragment>;
}
```

**connector-stubs:** registry + HTTP client to **`/api/export`** — **no fixture JSON**, no direct Postgres.

**Gallios providers:** eight `apps/*-service` images; Compose env sets `PROVIDER_ID`, `DB_NAME`, `API_KEY`.

**Production (later):** registry points to holder-hosted HTTPS export URL; Platform Core contract unchanged.

### 2.4 NestJS layout (`apps/platform-core`)

```
src/
  connectors/connector-stub.client.ts      # POST /v1/fetch
  aggregation/aggregation.service.ts
  connections/connections.module.ts
  score-cache/score-cache.service.ts
  ai-core/                               # stub or HTTP client
  scoring/                               # 4 controllers
```

**`apps/connector-stubs`:** `POST /v1/fetch`, [institution-registry.json](../infra/docker/institution-registry.json), `@gallio/export-to-features`.  
**`apps/*-service`:** `POST /api/export`, TypeORM + `libs/provider-common`.

See [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md) §2, [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md) §5–5.5.

### 2.5 Aggregation flow (§4.3.1, §5.2)

1. Validate `dataHolderConnections` covers every domain in `USE_CASE_CONFIG[useCase].domains`
2. If missing domain or invalid domain → **400**
3. Parallel fetch: one **`POST /v1/fetch`** per `{ domain, institutionId }`
4. Failures → `degraded_domains`; never abort HTTP (unless step 2)
5. Build `aggregatedData` (camelCase for cache + AI Core §7.3)

### 2.6 Data & test fixtures

| Path | Purpose |
|------|---------|
| `libs/provider-common` + [DATABASE.md](./DATABASE.md) | Provider schema + seeds |
| `packages/fixtures/aggregated/{use_case}_golden.json` | Expected aggregatedData after live provider path |

Do not store raw connector blobs in Redis (§4.4).

---

## 3. Enterprise repo structure

```
gallio/
├── apps/
│   ├── platform-core/
│   ├── connector-stubs/
│   ├── bank-service/ … ecommerce-service/   # 8 Gallios domain apps
│   └── data-holder-api/                     # DEPRECATED
├── libs/provider-common/
├── packages/
│   ├── use-case-config/
│   ├── connector-contracts/
│   ├── export-to-features/
│   └── fixtures/
├── infra/docker/
│   ├── docker-compose.yml
│   ├── docker-compose.providers.yml
│   ├── institution-registry.json
│   └── postgres/init-databases.sh
├── docs/ …
├── tooling/scripts/
├── pnpm-workspace.yaml
└── package.json
```

**Out of scope for v1 Platform Core:** customer DB on gateway, Kafka, K8s manifests.

---

## 4. Monorepo tooling

| Tool | Choice |
|------|--------|
| Package manager | **pnpm workspaces** |
| Orchestration | **Turborepo** |
| Python | **uv** / Poetry in `apps/ai-core` (Phase 2) |

**CI gates:** `pnpm verify:config`; turbo build/test; optional Compose smoke with providers + platform.

---

## 5. PoC → production evolution

1. Public scoring API stays **`{ domain, institutionId }` only**.
2. **Institution registry** gains production HTTPS **`/api/export`** (or certified adapter).
3. Platform Core keeps **`ConnectorStubClient`** → `POST /v1/fetch` unchanged.

---

## 6. AI Core + shared config

- **Canonical:** `packages/use-case-config/use_case_config.json`
- **Platform Core:** domains for fetch; variants for cache hash
- **Docker:** `AI_CORE_STUB_MODE=golden` on platform-core for local PoC

---

## 7. Local dev & Docker (SRS §10)

**`pnpm stack:up`** — builds providers (`gallio-providers`) then platform (`gallio`).

| Project | Services |
|---------|----------|
| `gallio-providers` | postgres :5434, 28 × `*-server` :3001–3028 |
| `gallio` | platform-core :3000, connector-stubs :8080, redis :6379 |

See [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md), [infra/docker/README.md](../infra/docker/README.md), [`.env.example`](../.env.example).

---

## 8. SRS vs PRD

| Topic | SRS v1.8 |
|-------|----------|
| Aggregation | Platform Core |
| Connectors | Stub API → **Gallios export** by `domain` + `institutionId` |
| Partner routing | Connection list only |
