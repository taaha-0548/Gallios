# Hosting the backend on Render

`render.yaml` (repo root) is a Render Blueprint. It is **generated**: edit `infra/render/generate-render-yaml.mjs`
and run `node infra/render/generate-render-yaml.mjs`.

## What it creates (one region, `singapore`)

| Render resource | What | Visible from |
|---|---|---|
| `gallios-platform-core` (web) | NestJS API the portal calls (`/v1/health`) | internet |
| `gallios-bank001` (web) | HBL provider; its page is where a customer approves a consent | internet |
| `gallios-ai-core` (private) | FastAPI scoring service (ML engine + rules fallback) | private network |
| `gallios-connector-stubs` (private) | the connector that fans out to providers | private network |
| `gallios-cb001`, `-wal001`, `-utl001`, `-fbr001`, `-tel001`, `-inv001`, `-eco001` (private) | one provider per data domain | private network |
| `gallios-providers-db` (private, 1 GB disk) | the docker-compose Postgres image with the providers' databases | private network |
| `gallios-platform-db` | managed Postgres for platform-core | private network |
| `gallios-redis` (Key Value, free) | score cache | private network |

Service-to-service addresses are wired with `fromService` (`hostport`) and read by `serviceUrl()` and
`applyRegistryOverrides()`, so nothing is hard-coded to docker hostnames.

## Cost (rough, check Render's pricing page)

12 paid services (`starter`, about $7/month each) + the platform Postgres (`basic-256mb`) is on the order of
$90–100/month. To cut it for a demo: remove providers from `PROVIDERS` in the generator (the scoring flow degrades
gracefully when a domain has no provider), or move private services to `free` where the plan allows (free web services
sleep after 15 minutes and cold-start slowly, which hurts the consent flow).

## Deploy

1. Push the branch. In Render: **New → Blueprint**, pick the repo and branch, point at `render.yaml`.
2. Render asks for every `sync: false` value:
   - `CORS_ALLOWED_ORIGINS`: your Vercel origin, e.g. `https://gallios.vercel.app`
   - `DEMO_FINTECH_CLIENT_SECRET`: choose a strong value (the portal needs the same one); `DEMO_FINTECH_CLIENT_ID` is preset to `dev-partner`. platform-core seeds this demo fintech on start-up, and refuses the well-known dev secret in production
   - `STAFF_SEED_ACCOUNTS`: JSON array, e.g. `[{"email":"analyst@bank.pk","password":"…","displayName":"Analyst","role":"underwriter"}]`
   - `GROQ_API_KEY`, `LANGFUSE_*`: optional; without Groq, scoring works and the explanation says it was skipped
   - `PROVIDER_PUBLIC_URL_BANK001`: not known until the first deploy. Put a placeholder, then set it to the
     `https://gallios-bank001.onrender.com` URL shown in the dashboard and redeploy platform-core.
3. Wait for the first deploy. `gallios-providers-db` must be up before providers seed; if a provider fails on first boot,
   use **Manual Deploy → Restart** once the DB is healthy.
4. Check `https://gallios-platform-core.onrender.com/v1/health`.

## Point the portal at it (Vercel env vars)

Set on the Vercel project and redeploy: `NEXT_PUBLIC_DATA_SOURCE=live` and `NEXT_PUBLIC_PLATFORM_CORE_URL` (the platform-core URL, no trailing slash)
(the portal sends the partner secret server-side; check `apps/gallio-web/lib/api.ts` for how it is configured).
Leave `NEXT_PUBLIC_DATA_SOURCE` unset to keep the mock-data demo.

## What triggers a redeploy

Each service has a `buildFilter`, so it rebuilds only when a file copied into its image changes: for example `ai-core`
only for `apps/ai-core/**` and `packages/use-case-config/**`; `platform-core` for its app and the shared packages it
builds; a provider for its own app plus `libs/**` and `packages/**`. Changes to the portal (`apps/gallio-web`, which
Vercel builds), docs or other services do not redeploy it. Changing a service's environment variables in the dashboard
still redeploys that one service. To make a change to a shared package, expect every service that copies it to rebuild.

## Limits to know

- The ML model is demo-grade (see `docs/ML_CREDIT_SCORING_ENGINE.md`).
- Free Key Value has no persistence; the score cache is rebuilt after a restart (`REDIS_UNAVAILABLE_BEHAVIOR=bypass`).
- Only 8 of the 28 providers are hosted. Add more in the generator, from `infra/docker/docker-compose.providers.yml`.
- The Blueprint was validated as YAML and against the services' env names, but **not** deployed from here; expect to
  fix small things on the first Render run.
