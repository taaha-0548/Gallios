# Provider & platform deployment

**Status:** Engineering reference for local, CI, and staging.  
**Authority:** [BACKEND.md](./BACKEND.md), [DATABASE.md](./DATABASE.md), [openapi.yaml](./openapi.yaml).

---

## 1. Design summary

| Principle | Choice |
|-----------|--------|
| Provider apps | **8 Nest domain services** (`apps/*-service`), **28 containers** (one DB each) |
| Provider API | `POST /api/export` + `x-api-key` (see [openapi.yaml](./openapi.yaml)) |
| Platform DB | **None** — Platform Core uses Redis cache only |
| Provider DB | **28 Postgres databases** on provider Postgres (`bank001_db` … `eco003_db`) |
| Data access | Platform Core and connector-stubs **never** connect to provider Postgres |
| Connector path | Platform Core → connector-stubs (`POST /v1/fetch`) → provider `POST /api/export` → `@gallio/export-to-features` → `NormalizedFragment` |
| Registry | [institution-registry.json](../infra/docker/institution-registry.json) — **28** keys `domain:institutionId` → Docker DNS + API key |

Legacy JSONB `data-holder-api` and `stub_*` databases are **removed** from Docker and the repository.

---

## 2. Topology

```mermaid
flowchart TB
  Partner --> PC[platform-core :3000]
  PC --> ST[connector-stubs :8080]
  PC --> RD[(redis)]
  ST --> R[institution-registry.json]
  ST --> P[28 provider containers :3000]
  P --> PG[(provider postgres :5432)]
```

**Compose projects:**

| File | Services |
|------|----------|
| [docker-compose.providers.yml](../infra/docker/docker-compose.providers.yml) | Postgres + 28 providers |
| [docker-compose.yml](../infra/docker/docker-compose.yml) | redis, connector-stubs, platform-core |
| [docker-compose.dev.yml](../infra/docker/docker-compose.dev.yml) | Hot-reload override for platform stack |
| [docker-compose.providers.dev.yml](../infra/docker/docker-compose.providers.dev.yml) | Hot-reload override for providers (generated) |

**Auto-reload local stack:** `pnpm stack:up:dev` — [infra/docker/README.md](../infra/docker/README.md).

Connector joins external network **`gallio-providers`** (created by the provider compose file).

---

## 3. Postgres (providers only)

- **One server** per environment (PoC: container on host port **5434**).
- **28 databases** created on first init via [init-databases.sh](../infra/docker/postgres/init-databases.sh).
- Schema: TypeORM `synchronize: true` per provider container + optional [mock/](../../mock/) bulk load.
- **Demo seed:** `SEED_ON_STARTUP=true` in provider compose (identity `42101-1234567-1` on core domains).

---

## 4. Onboarding a provider instance

For Gallios provider id e.g. `BANK003`:

1. **Compose service** — already defined (`bank003-server`, port 3003).
2. **Registry** — `"banking:ubl": { "baseUrl": "http://bank003-server:3000", "providerId": "BANK003", "apiKey": "...", "exportPath": "/api/export" }`.
3. **Partner surface** — partners send `institutionId: "ubl"` (no provider id in public API).
4. **Verify** — `curl` export on host port; connector `POST /v1/fetch`; scoring with that connection.

---

## 5. Docker commands (repo root)

```bash
pnpm install
pnpm stack:up          # build providers + all 28 + platform + redis
pnpm stack:down        # stop both compose projects

# Subsets:
pnpm providers:up:lite # scoring profile (~10 providers) + postgres only
pnpm docker:up         # platform only (providers must already be up)
pnpm dev               # platform-core on host :3000
```

**Order:** provider compose **first** (creates `gallio-providers` network), then platform compose.

If provider containers **exit immediately** and logs say `database "bank001_db" does not exist`, the Postgres volume was created before Gallios init ran. With Postgres up: `pnpm providers:init-db`, then `docker compose -f infra/docker/docker-compose.providers.yml --profile all up -d`. For a clean slate: `docker compose -f infra/docker/docker-compose.providers.yml down -v` (wipes provider data) and `pnpm stack:up` again.

---

## 6. Naming conventions

| Artifact | Pattern | Example |
|----------|---------|---------|
| Postgres database | `{provider_id_lower}_db` | `bank001_db` |
| Compose service | `{provider_id_lower}-server` | `bank001-server` |
| Internal URL | `http://bank001-server:3000` | registry `baseUrl` |
| Host debug port | 3001–3028 | HBL → 3001 |
| Registry key | `{domain}:{institutionId}` | `banking:hbl` |

---

## 7. Institutions (registry = 28)

See [institution-registry.json](../infra/docker/institution-registry.json). Use-case fixtures may reference subsets; any registered `institutionId` is routable when its container is running.

---

## 8. CI vs local

| Environment | Providers | Platform |
|-------------|-----------|----------|
| Local full | `--profile all` | compose or `pnpm dev` |
| Local lite | `--profile scoring` | same |
| CI unit/e2e | often mocked orchestrator | no providers required |

---

## 9. Production evolution

Holder runs export API + their Postgres; registry stores **HTTPS** URL and secrets. Platform Core and aggregation unchanged.

---

## 10. Related documents

| Document | Role |
|----------|------|
| [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md) | End-to-end payloads (Steps 0–I) |
| [PAYLOADS_BY_USE_CASE.md](./PAYLOADS_BY_USE_CASE.md) | Per product payload A / I |
| [srs.md](./srs.md) | Requirements (Docker §10 updated for Gallios) |
| [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md) | Platform + connector + provider implementation spec |
| [IMPLEMENTATION_BLUEPRINT.md](./IMPLEMENTATION_BLUEPRINT.md) | Repo layout and request path |
| [SWAGGER_UI_REFERENCE.md](./SWAGGER_UI_REFERENCE.md) | Which `/docs` URL maps to which hop |
| [BACKEND.md](./BACKEND.md) | Gallios provider Nest apps |
| [IDENTITY_SEED_MAPPING.md](./IDENTITY_SEED_MAPPING.md) | Test CNIC / mobile |
| [infra/docker/README.md](../infra/docker/README.md) | Docker quick start |
| [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md) | Public API + normalized fragments |
| [PROVIDER_PAYLOAD_ALIGNMENT.md](./PROVIDER_PAYLOAD_ALIGNMENT.md) | Schema vs payload review |
