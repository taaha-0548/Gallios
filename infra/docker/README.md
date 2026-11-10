# Docker — local stack

**Design:** [docs/HOLDER_DEPLOYMENT.md](../../docs/HOLDER_DEPLOYMENT.md).

## Two compose files

| File | Contents |
|------|----------|
| `docker-compose.providers.yml` | **Provider Postgres (:5434)** + **28** Gallios export APIs (:3001–3028) |
| `docker-compose.yml` | `platform-core`, `connector-stubs`, `redis`, `ai-core`, **Platform Postgres (:5433)** |

Connector-stubs uses [institution-registry.json](./institution-registry.json) (28 entries) and joins network **`gallio-providers`**.

**Database isolation:** the providers and the platform each have their own Postgres on separate networks — provider Postgres (`gallio-providers`, 5434, creds `gallio/gallio`, 28 `*_db`) and platform Postgres (`gallio_default`, 5433, creds `platform/platform-secret`, `platform_core_db`). Neither network can reach the other's database.

## Commands (repo root)

```bash
cp .env.example .env   # required: stack:up and the compose files read it
pnpm install
pnpm stack:up          # built images (dist/, no hot reload)
pnpm stack:up:dev      # watch mode — edit src on host, containers reload (recommended for daily dev)
pnpm stack:down
```

### Hybrid dev (cooler on laptop)

**Providers + DB in Docker**, **platform on your machine** with hot reload:

```bash
pnpm providers:up:lite    # once — export APIs + Postgres (scoring profile)
pnpm dev                  # redis + connector + platform Postgres (:5433) in Docker, platform-core via nest --watch :3000
```

No `gallio-platform-core` container — that is expected. Optional: `pnpm dev:deps` (Docker only, no Nest).

Connector + Redis only: `docker compose -f infra/docker/docker-compose.yml up -d redis connector-stubs`


| Service | Mechanism |
|---------|-----------|
| `platform-core` | `nest start --watch` + mounted `apps/platform-core/src` and shared `packages/*/src` |
| `connector-stubs` | Same pattern under `apps/connector-stubs` |
| Gallios providers | `provider.Dockerfile.dev` — `nest --watch` + `tsc --watch` on `@gallio/provider-common` |

Compose files: `docker-compose.dev.yml` (platform stack) and `docker-compose.providers.dev.yml` (generated via `tooling/scripts/generate-providers-dev-compose.mjs`).

On **Docker Desktop (Windows/macOS)**, dev compose sets `CHOKIDAR_USEPOLLING` / `WATCHPACK_POLLING` so bind mounts pick up saves reliably.

- **Scoring subset (faster):** `pnpm stack:up:dev` — providers `--profile scoring` + platform stack  
- **All 28 providers + watch:** `pnpm stack:up:dev:all`  
- **Built images, no watch:** `pnpm stack:up` or `pnpm dev:docker:prod`

After changing **`package.json` dependencies** or adding workspace packages, rebuild dev images once:  
`node tooling/scripts/compose-platform-dev-build.mjs` (platform) and provider dev compose `build`.

If **`pnpm install` / Corepack** fails with `ETIMEDOUT` or `terminated` during build, retry the same command — builds use **retries**, a **pnpm store cache**, and platform images build **one service at a time** to reduce registry load.

- Platform API: http://localhost:3000/docs  
- Connector (debug): http://localhost:8080  
- Example provider: http://localhost:3001/api/export (HBL / BANK001)

Lighter provider set: `pnpm providers:up:lite` (scoring profile only).

Platform-only (providers already running): `pnpm docker:up`.

### Provider images (8, not 28)

Each domain Nest app is built **once** (`gallio-providers/bank-service:latest`, …). All 28 compose services reuse those eight images with different env (provider id, API key, DB name).

### Clean up old Docker images

After migrating from the legacy `data-holder-api` stack or from older compose (one image per `*-server` service):

```bash
pnpm stack:down
pnpm stack:clean
```

This removes stopped `holder-*` / `data-holder` containers and tags like `gallio-providers-bank001-server`, plus optional dangling layers (`--dangling`).

### Provider image build (28 services)

Compose builds provider images with **`COMPOSE_PARALLEL_LIMIT=4`** (see `tooling/scripts/compose-providers-build.mjs`) so Docker is not running 28 `pnpm install` steps against npm at once.

If a build still fails after retries: free disk space in Docker Desktop, restart Docker, then run `pnpm providers:up` again (BuildKit reuses the shared pnpm store cache from `provider.Dockerfile`).
