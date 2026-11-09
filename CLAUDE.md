# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**Gallios** is a final-year project: a prototype Open Finance **data aggregator** for Pakistan, in the mould of Plaid.

```
Data providers (banks, bureau, FBR, telcos, wallets, utilities, brokers, e-commerce)
      ↓  consented data pull
Gallios = platform-core + connector-stubs + ai-core
      ↓  open API: score / risk assessment
Fintechs (BNPL apps, car/home lenders, SME lenders)
      ↓  their own decisions
Customers
```

A customer applies at a fintech. The fintech calls Gallios with the customer's identifier and the institutions the
customer has consented to. Gallios pulls data from those providers, normalizes and aggregates it, scores it in ai-core,
and returns the result to the fintech, which makes the lending decision.

- **Everything is a mock prototype**, not production. The provider apps and their 28 Postgres DBs are a **stubbing
  layer** that stands in for real incumbents. They are not part of the Gallios platform.
- Four products only: `bnpl`, `car_loan`, `home_loan`, `sme_lending`.
- **Scope: `docs/srs-v2.md` is the source of truth for what v1 should do** (users, products, who gets scored, what
  ships, requirements with status and AUDIT IDs). `docs/srs.md` (Taaha's SRS v1.8) and the rest of `docs/` describe the
  earlier, out-of-scope build; don't use them for scope or requirements. `docs/poly_docs/` is the long-term
  PolychoronAI vision, and v1 builds a slice of its OFDP, CRP and AIP platforms.
- **Direction:** Gallios should expose a Plaid-style open API that fintechs integrate with: per-fintech credentials,
  a hosted consent/link flow, scoring endpoints, docs. The current `gallio-web` portal is an underwriter
  workspace (a fintech-side tool), which is not what an aggregator ships. Treat it as a demo client, not the product.
- Keep docs lean. Don't add new markdown files under `docs/` unless asked; update the existing ones instead.

## Monorepo layout (pnpm workspaces + Turbo)

```
apps/
  platform-core/      NestJS :3000 — public partner API: auth, consent, applications, staff auth, scoring orchestration,
                      aggregation, Redis score cache, audit log (Postgres :5433, TypeORM synchronize:true)
  connector-stubs/    NestJS :8080 — stateless adapter: POST /v1/fetch → registry lookup → provider POST /api/export
                      → NormalizedFragment. No auth of its own (internal-network only).
  ai-core/            Python FastAPI :8000 — POST /internal/score. LangGraph router → per-use-case scorer → Groq LLM
                      explanation. Rules scorecards + a demo logistic-regression model.
  gallio-web/         Next.js 14 App Router :3030 — staff underwriting portal (queue, intake, case workspace).
  {bank,bureau,wallet,utility,fbr,telco,investment,ecommerce}-service/
                      8 provider apps, run as 28 containers (:3001–:3028), one Postgres DB each (provider PG :5434).
libs/provider-common/ Shared provider SDK: ExportController (POST /api/export), ApiKeyGuard, ConsentReceiptGuard,
                      stub bank OTP consent pages, TypeORM entities per domain, persona seeders.
packages/
  connector-contracts/  Shared TS types (NormalizedFragment, AggregatedData, LoanContext, UseCaseKey …)
  export-to-features/   buildExportRequest() + mapExportToFragment()/projectFeatures(): raw export → features
  use-case-config/      use_case_config.json — required domains + rules/model variant per use case (read by TS AND Python)
  http-logging/         Redacting request/response logging interceptor for Nest services
  fixtures/             Golden aggregatedData payloads per use case
infra/docker/         Compose files, institution-registry.json (domain:institutionId → URL + apiKeyEnv), PG init
infra/render/         Render blueprint generator (render.yaml at root is generated — edit the .mjs, not the yaml)
mock/                 Python synthetic-population generators + Node bulk loader into the 28 provider DBs
tooling/scripts/      dev-local.mjs, compose generators, config verifiers
docs/                 srs-v2.md (v1 scope, source of truth), poly_docs/ (long-term vision); the rest is stale,
                      see "Docs drift" below
```

## Commands

```bash
pnpm install
cp .env.example .env

# Full stack (28 providers + platform-core + connector + ai-core + redis + both Postgres)
pnpm stack:up                        # builds providers, then compose up
pnpm stack:start                     # same, no rebuild
pnpm stack:down

# Lighter: ~10 providers used by scoring
pnpm providers:up:lite && pnpm docker:up

pnpm dev                             # platform-core on host with watch (tooling/scripts/dev-local.mjs)
pnpm dev:web                         # portal on http://localhost:3030

pnpm build                           # turbo build
pnpm test                            # turbo test (Jest for Nest apps, Vitest for gallio-web)
pnpm verify:config                   # use-case-config ⇄ registry ⇄ compose consistency

# Single package / single test
pnpm --filter @gallio/platform-core test -- consent.service
pnpm --filter @gallio/platform-core test:e2e
pnpm --filter @gallio/gallio-web test -- QueueTable
cd apps/ai-core && pytest tests/test_scoring_engine.py -k bnpl
node --test tooling/scripts/platform-db-env.test.mjs   # not part of pnpm test

# Retrain the demo model (writes app/models/*.joblib + model_summary.json)
cd apps/ai-core && pip install -r requirements-train.txt && python scripts/train_models.py
```

`lint` is a no-op (`echo "lint skipped"`) in most packages. CI (`.github/workflows/ci.yml`) builds and tests every PR and
every push to `dev`, `dev_shazan` and `main`, but doesn't run lint, or anything that needs the providers, the connector
or ai-core running. Its platform-core e2e step needs a Postgres: locally, point `DB_*` at one.

Swagger: platform-core `:3000/docs` (+ `/docs/export`), connector `:8080/docs`, each provider `:30xx/docs`,
ai-core `:8000/docs`.

## Request flow (POST /v1/scoring/{bnpl|car-loan|home-loan|sme-lending})

1. `JwtAuthGuard` — access token from `POST /v1/auth/token`, issued for a fintech's client ID and secret (`fintech` table, secret stored as a SHA-256 hash). The guard sets `req.fintech` (`@CurrentFintech()`). Platform-core seeds a demo fintech on start-up: `dev-partner` / `dev-secret-change-me` locally, `DEMO_FINTECH_CLIENT_ID`/`DEMO_FINTECH_CLIENT_SECRET` when `NODE_ENV=production`.
2. `ConnectionsValidatorService` — every domain in `use_case_config.json[useCase].domains` must be present in
   `dataHolderConnections`; institutions must exist in `institution-registry.json`.
3. `ConsentService.assertBankingReceipts` — each **banking** connection needs a `consents[]` entry whose consent is
   `granted` and has an unused, unexpired AccessReceipt. Non-banking domains need no consent.
4. `ConnectorStubHttpClient` → connector-stubs `/v1/fetch` per connection, in parallel (3 s abort each).
   Failures become `null` fragments → domain listed in `degraded_domains`.
5. `AggregationService` → `AggregatedData` ("Payload D"): per-domain `institutions[]` + `rollup`, plus pass-through
   `loanContext`, `vehicleDetails`, `propertyDetails`, `applicantFinancials`.
6. `ScoreCacheService` — SHA-256 of use case + variants + `SCORING_ENGINE` + canonical aggregatedData (minus
   `correlationId`/`fetchedAt`/`timestamp`). **Cache is checked after the provider fetch**, so a hit only skips ai-core.
7. On miss → ai-core (`HttpAiCoreClient`, 12 s timeout, 1 retry) unless `AI_CORE_STUB_MODE=golden`, in which case
   `StubAiCoreClient` returns **hardcoded** scores.
8. Banking receipt marked used (single-use), audit row written to `scoring_audit_log` (fire-and-forget).

Banking consent: staff `POST /v1/consents` (partner JWT + `x-staff-token`) → platform asks the bank stub to start OTP →
customer opens `authorizeUrl` on the bank host (`:3001/consent/authorize`, OTP is always `000000`) → bank calls back
`POST /v1/consents/:id/authorize` with `x-bank-callback-secret` → platform mints an HS256 AccessReceipt JWT
(`CONSENT_RECEIPT_SECRET`, shared with connector-stubs and banks).

ai-core: `app/orchestrator/graph.py` routes by use case → `app/scoring/engine.py::run_scoring`. `SCORING_ENGINE`
= `ml` (default) | `rules` | `shadow`. In `ml` mode the rules still win on hard stops, out-of-range inputs, and
two-segment disagreements. The model is one 2-feature logistic regression (DBR, utilization) duplicated for all four
use cases; see `app/models/model_summary.json`. Explanation via Groq (`openai/gpt-oss-120b`), traced in Langfuse.

## Frontend (gallio-web)

- `NEXT_PUBLIC_DATA_SOURCE=mock` (default, and what the Vercel deploy uses) runs the whole UI on mock data
  (`lib/mock/*`, `lib/demoApplicants.ts`); any email/password signs in. `live` talks to platform-core.
- Even in live mode, the queue/case data for the fixed demo cases is mock; only intake-created applications
  (`/v1/applications`) and the Decision tab's live scoring hit the backend.
- The browser calls platform-core directly; `lib/api.ts` fetches the partner token with hardcoded dev credentials.
- Route guard is `middleware.ts` checking a `gallio.hasSession` cookie hint; the real token is in `sessionStorage`.
- Stack: Tailwind + shadcn/Radix (`components/ui`), TanStack Query (`hooks/useCases.ts`), react-hook-form + zod for
  intake (`lib/intake`), React Flow for the policy graph (`app/flow`), Recharts.

## Conventions

- Use-case keys are snake_case (`car_loan`); URL paths are kebab-case (`/v1/scoring/car-loan`).
- Changing required domains or variants: edit `packages/use-case-config/use_case_config.json`, then `pnpm verify:config`.
  The variant names are part of the cache key.
- Adding/renaming an institution: `infra/docker/institution-registry.json` + provider compose + `API_KEY_*` in `.env.example`.
- Feature derivation from raw provider data lives only in `packages/export-to-features` — don't compute features in
  platform-core or the scorers.
- Error envelope from platform-core: `{ error: { code, message, statusCode, correlationId, timestamp, path } }`
  (`AllExceptionsFilter`). Use stable `code` strings; the portal maps them (`lib/api.ts`).
- Correlation IDs are per request (UUID), threaded through every hop and used as the Langfuse session id.
- Conventional commits (`feat(scope): …`, `fix(gallio-web): …`).
- `mock/master_population.json` is generated and gitignored on purpose (synthetic PII-shaped data). Never commit it.

## Known issues

`AUDIT.md` at the repo root is the prioritized fix list (IDs like `S2`, `B4`). When working on one, reference its ID in
the commit message and update or remove its entry when it's fixed. The requirements in `docs/srs-v2.md` §8 (IDs like
`CON-5`, `SCO-3`) map onto AUDIT IDs: cite both, and update the requirement's status in the same change.

## Gotchas

- `docker-compose.yml` runs platform-core with `NODE_ENV=development`: it accepts the local-only `JWT_SECRET` from
  `.env.example`, and its 500 responses carry internal error messages. The image defaults to `NODE_ENV=production`, as
  on Render, where `auth.module.ts` refuses that default `JWT_SECRET`. An empty one is refused in every mode.
- `.env.example` and `pnpm dev` both default `AI_CORE_STUB_MODE=golden` → platform-core returns **hardcoded** scores
  even when ai-core is running (also in Docker, since `stack:up` passes `--env-file .env`). Set it to `live`.
- `POST /internal/debug/aggregate` only works with `ENABLE_DEBUG_ROUTES=true` (default true under `pnpm dev`,
  false in Docker/Render). It does not spend consent receipts.
- `HOLDER_HTTP_TIMEOUT_MS` / `CONNECTOR_LATENCY_MS_*` are passed in compose but never read by connector-stubs.
- platform-core is attached to the `gallio-providers` network too (needed for the bank OTP start), despite docs claiming
  the networks are isolated.
- TypeORM `synchronize: true` everywhere; there are no migrations.
- The README's curl example for BNPL omits `consents[]`, so it fails with `CONSENT_REQUIRED`.

## Docs drift

`docs/srs-v2.md` says what Gallios should do; the code shows what it does today. Everything else in `docs/` (apart from
`poly_docs/` and `agents/`) was written for the earlier, out-of-scope build, is partly out of date (e.g.
`SYSTEM_OVERVIEW.md` references `ScoringPlayground.tsx` / `RiskDashboard.tsx`, which no longer exist, and claims full
network isolation), and is no guide to scope. `docs/srs.md` is Taaha's SRS v1.8, kept for reference: don't edit it or
follow its scope (it has the partner collecting consent off-platform and says "no persistent database"). When an old
doc and the code disagree about current behaviour, the code wins.

## Agent skills

### Issue tracker

GitHub Issues on `taaha-0548/Gallios`, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`), already on the repo. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`, created only when needed. See `docs/agents/domain.md`.
