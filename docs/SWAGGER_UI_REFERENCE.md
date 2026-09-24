# Swagger / OpenAPI UI Reference

Companion to [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) and [`PAYLOADS_BY_USE_CASE.md`](./PAYLOADS_BY_USE_CASE.md): **where to open `/docs`** for each hop in the pipeline.

**Hop letters:** This doc uses **A → I** aligned with Platform Core `/docs` landing text. [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) splits the connector/provider hop into extra steps (export JSON vs `NormalizedFragment`); field names and routes match.

---

## Consistency checklist (code vs Swagger)

| Check | Status |
|-------|--------|
| Platform routes: auth, 4× scoring, health, debug aggregate | Matches Nest controllers |
| Platform scoring **201** examples | One per use case (stub golden shapes) |
| Connector: `POST /v1/fetch`, `GET /health` | Matches |
| Connector **fetch** examples | 8 request + 8 response (`features`) examples |
| Providers: `POST /api/export`, `GET /health`, `x-api-key`, **201** | Per container: **`include[]` enum**, **full/minimal** request + 201 examples |
| Column Projection Filtering | Enforces exact column pull lists from `docs/use case to db mapping.md` |
| Master export schemas (domain `oneOf`) | [`openapi.yaml`](./openapi.yaml) — 8 request + 8 response examples |
| AI Core | No in-repo Swagger when `AI_CORE_STUB_MODE=golden` |
| Legacy `:9001` data-holder | Not in stack — see DEPRECATED.md |

---

## Platform Core — `http://localhost:3000/docs`

**Export catalog (all 8 domains, conditional `include` + examples):** http://localhost:3000/docs/export  
Served from [`openapi.yaml`](./openapi.yaml) when platform-core runs (restart `pnpm dev` after YAML edits).

**Title:** Gallios — Open Finance & Risk Scoring Platform API  
**Auth:** JWT (`POST /v1/auth/token` → Bearer on scoring routes)

| Tag | Route | Hop |
|-----|-------|-----|
| `Auth` | `POST /v1/auth/token` | Prerequisites |
| `Scoring` | `POST /v1/scoring/{bnpl\|car-loan\|home-loan\|sme-lending}` | **A** (request) / **I** (response) |
| `Debug` | `POST /internal/debug/aggregate` | **D** (`aggregatedData`) — requires `ENABLE_DEBUG_ROUTES=true` |
| `Health` | `GET /v1/health` | — |

Landing description includes architecture diagram, payload pipeline table, use-case domain matrix, and provider Swagger port hints.

---

## Connector Stubs — `http://localhost:8080/docs`

**Title:** Gallios — Connector Stub Gateway

| Tag | Route | Hop |
|-----|-------|-----|
| `Connector` | `POST /v1/fetch` | **B** → builds export request, calls provider, returns `NormalizedFragment` |
| `Health` | `GET /health` | — |

Documents the **export hop** (`POST /api/export` + `x-api-key`), not legacy open-finance fetch. **Examples** dropdown: one request per `domain`, one **200** response per domain showing projected `features`.

---

## Gallios providers — `http://localhost:3001/docs` … `http://localhost:3028/docs`

Each of the **28** containers serves the same route shape; Swagger title includes `PROVIDER_ID` and `PROVIDER_NAME`.

| Tag | Route | Auth | Hop |
|-----|-------|------|-----|
| `Export` | `POST /api/export` | `x-api-key` | **C** (raw export JSON before connector projection) |
| `Health` | `GET /health` | — | — |

Nest tag is **`Export`**; static [`openapi.yaml`](./openapi.yaml) uses tag **`Data Export`** — same path and body fields.

On **`POST /api/export`**: open **Schema** for this domain's `include` enum; use **Examples** on request and **201** (`full_include` vs `minimal_include`, plus identity variants where shown).

**Not seeing Swagger changes?** Provider UI is baked into Docker images — run `pnpm swagger:refresh` then hard-refresh the browser (Ctrl+F5). Platform export catalog updates after restarting `pnpm dev`.

**Example host URLs (after `pnpm stack:up`):**

| Port | Provider | institutionId (examples) |
|------|----------|----------------------------|
| 3001 | BANK001 HBL | `hbl` |
| 3006 | CB001 Bureau | `datacheck` |
| 3007 | WAL001 JazzCash | `jazzcash` |
| 3016 | FBR001 | `fbr` |

Full port map: [`docker-compose.providers.yml`](../infra/docker/docker-compose.providers.yml).  
Master OpenAPI: [`openapi.yaml`](./openapi.yaml).

Implementation: shared `ExportController` + `setupProviderSwagger()` in `@gallio/provider-common`.

---

## Hop → Swagger cross-reference

| Hop | Payload | Where |
|-----|---------|--------|
| 0 | Auth token | Platform Core `Auth` |
| A | `ScoringRequestDto` | Platform Core `Scoring` |
| B | `ConnectorFetchRequest` → `NormalizedFragment` | Connector `POST /v1/fetch` |
| C | Export request/response body | Provider `POST /api/export` (per port `/docs`) |
| D | `AggregatedData` | Platform Core `Debug` (`ENABLE_DEBUG_ROUTES=true`) |
| G/H | AI Core (or stub) | In-process stub in PoC; no `/docs` in repo |
| I | Public score response | Platform Core `Scoring` (HTTP **201**) |

---

## Removed (legacy)

**Data Holder API** `http://localhost:9001/docs` (`POST /v1/open-finance/fetch`) is **not** part of the current Docker stack and has been removed from the repository.

---

## AI Core

No Swagger in this repo when using `AI_CORE_STUB_MODE=golden`. Payload D shape is visible via Platform Core **Debug** tag.
