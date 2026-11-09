# Gallios: Repository Audit and Fix List

Written for: Claude Code sessions (and the team) fixing the codebase one issue at a time.
Audit date: 2026-11-08, against `dev_shazan` at `5a4b87c`.

Each issue has an ID, a severity, file:line evidence, the problem, a suggested fix, and a "done when" check.
Work one ID per session or PR, and reference the ID in the commit message (e.g. `fix(consent): S2 bind receipt to customer`).
When an issue is fixed, delete its block from this file, or mark it `FIXED in <commit>`.

---

## 0. Read this first

### What Gallios is

```
Data providers (banks, bureau, FBR, telcos, wallets, utilities, brokers, e-commerce)
      ↓  consented data pull
Gallios = platform-core + connector-stubs + ai-core
      ↓  open API: score / risk assessment
Fintechs (BNPL apps, car/home lenders, SME lenders)
      ↓  their own decisions
Customers
```

A customer applies at a fintech. The fintech calls Gallios with the customer's identifier. Gallios pulls the customer's
data from incumbents, normalizes and aggregates it, scores it in ai-core, and returns the result to the fintech.

### Out of scope: do not "fix" these

- **This is a mock prototype (FYP), not production.** Don't add Kubernetes, HSMs, real SMS, or real bank integrations.
- **The 8 provider apps, 28 containers, the provider Postgres and `mock/` are a stubbing layer** that stands in for real
  incumbents. They are intentionally fake. Fix them only where an issue below says so (e.g. S2, the bank checking receipts).
- The stub OTP `000000` is intentional.

### How claims were verified

- **Ran:** reproduced by running the stack or a command on 2026-11-07/08.
- **Read:** established by reading the code; not executed.

### Severity scale

| Severity | Meaning |
|---|---|
| Critical | Breaks the core promise of an Open Finance aggregator (consent, data access control, the fintech API) |
| High | Wrong results, security holes, or the documented setup doesn't work |
| Medium | Real defect or design debt with limited blast radius |
| Low | Cleanup, dead code, small inaccuracies |

### Index

| ID | Sev | Title |
|---|---|---|
| P1 | Critical | No fintech-facing open API (Plaid-style) |
| P2 | High | `gallio-web` is a fintech-side underwriter portal, and the deploy is all mock |
| P3 | Medium | SRS and implementation disagree (platform DB, LangGraph design) |
| S1 | Critical | Non-banking domains are fetched with no consent at all |
| S2 | Critical | Consent receipts are not bound to the customer (or the bank) at the bank or connector |
| S3 | High | Inverted trust model: the aggregator mints the token the bank trusts, with one shared HMAC secret |
| S4 | High | Partner client secret shipped in the browser bundle; CORS allows any origin |
| S5 | High | Staff login fails open to a mock session when the backend is unreachable |
| S6 | Medium | Staff JWT, receipt and callback secrets silently fall back to public defaults in production |
| S7 | Medium | Receipt check-then-spend is not atomic (double spend) |
| S8 | Medium | Debug aggregate route never spends receipts (replay while enabled) |
| S9 | Medium | connector-stubs `/v1/fetch` has no authentication |
| S10 | Low | Non-constant-time secret comparisons |
| S11 | Low | Frontend route guard is a client-set cookie hint |
| S12 | Low | Normalizer passes raw provider records through (data minimization) |
| B1 | High | README stack: platform-core refuses to start (default `JWT_SECRET`) |
| B2 | High | README stack and `pnpm dev`: scores are hardcoded stubs (`AI_CORE_STUB_MODE=golden`) |
| B3 | High | Audit log records `200_ok` for every source, including failed ones |
| B4 | High | EMI ignores interest in all 8 scorers; DBR badly understated |
| B5 | Medium | LLM error text is returned to clients and cached for 24h |
| B6 | Medium | `pnpm dev` points platform-core at the provider Postgres |
| B7 | Medium | Connector has no provider timeout; timeout settings ignored and inconsistent |
| B8 | Medium | Docs claim network isolation; platform-core is on the providers' network |
| B9 | Low | Businesses (`BRN-`) labelled `individual` in aggregatedData |
| B10 | Low | Scorers read only the first bank's features for salary/history |
| B11 | Low | Dead `bureau.score` branch in BNPL rules |
| B12 | Low | Cache key canonicalizer drops every key named `timestamp` at any depth |
| B13 | Low | README inaccuracies (curl example, cache-hit claim) |
| B14 | Low | Unreachable error branch on the login page |
| A1 | High | The "ML model" is a demo: 2 features, US dataset, synthetic label, AUC 0.65 |
| A2 | Medium | Rules effectively decide; the model only acts when it agrees |
| A3 | Medium | LangGraph is a one-hop router; SRS's parallel rules+ML design is not implemented |
| A4 | Medium | "Explainability" is LLM narration, not reason codes |
| E1 | Medium | Lint is a no-op in 6 packages, and CI doesn't run it |
| E2 | Medium | TypeORM `synchronize: true` everywhere, no migrations |
| E3 | Medium | Docs bloat and drift |
| E4 | Low | ~14 MB of video committed to git |
| E5 | Low | Security code and default secrets duplicated across packages |
| E6 | Low | ~2.6k lines of hardcoded mock data and stale comments in the frontend |

---

## P. Product and API shape

### P1 — No fintech-facing open API (Plaid-style) · Critical · Read

**Evidence**
- One hardcoded partner: `apps/platform-core/src/auth/auth.controller.ts:101-103` compares the body to a single
  `AUTH_CLIENT_ID` / `AUTH_CLIENT_SECRET` from env.
- No client registry, no per-fintech keys or scopes, no link/consent flow a fintech can embed, no webhooks, no sandbox
  separation, no developer docs beyond Swagger.
- The scoring API takes a raw `customerId` (CNIC) plus a list of institutions. Today the fintech, not the customer,
  asserts which institutions are consented (`docs/srs.md` §2.3).

**Problem**
An aggregator's product is the API and the consent flow fintechs integrate. Gallios has the backend pipeline but not that
product surface. The current website (P2) is an underwriting tool used *by* a fintech, which is the wrong layer.

**Suggested fix** (target design, adapted from Plaid's model; agree on it as a team before building)
1. **Clients:** a `client` table (fintech name, `client_id`, hashed `client_secret`, allowed products/use cases,
   webhook URL, environment `sandbox`). Replace the env single-client check with a lookup. Token claims carry `client_id`.
2. **Link token:** fintech backend calls `POST /v1/link/token/create` with `{ customerRef, useCase, redirectUri }` → `link_token`.
3. **Hosted Link:** fintech frontend opens a Gallios-hosted page (a `gallio-web` route) with the `link_token`. The customer
   picks institutions, authenticates at each one (reuse the bank OTP stub), and grants consent **per institution and domain**.
4. **Exchange:** Link returns a short-lived `public_token`. The fintech backend calls `POST /v1/item/public_token/exchange`
   → long-lived `access_token` representing the consented set (an "item").
5. **Scoring:** `POST /v1/scoring/{useCase}` takes `access_token` (+ `loanContext` etc.) instead of raw CNIC + connections.
   Connections come from the item's consents.
6. **Webhooks:** `SCORE_READY`, `CONSENT_REVOKED`, `CONSENT_EXPIRING`, `ITEM_ERROR`, signed with a per-client secret.
7. **Sandbox:** the seeded test identities become sandbox credentials; document them.
8. **Demo fintech:** a tiny sample fintech app (separate route or app) that integrates the API end to end, for the viva.

**Done when** a fintech can be registered, run Link for a test customer, exchange the token, and get a score, using only
its own `client_id`/`secret` and with no Gallios staff login involved. An e2e test covers this flow.

### P2 — `gallio-web` is a fintech-side underwriter portal, and the deploy is all mock · High · Read

**Evidence**
- `apps/gallio-web/lib/dataSource.ts`: mock unless `NEXT_PUBLIC_DATA_SOURCE=live`; the Vercel deploy uses mock.
- `apps/gallio-web/lib/staffAuth.ts:8`: in mock mode, any email/password signs in.
- `hooks/useCases.ts`: the queue and the consents page come from `lib/mock/cases.ts`, `lib/demoApplicants.ts` (~2.6k lines).
- The UI is a loan queue, intake form, case workspace and decision panel: a lender's tool.

**Problem**
It shows the wrong layer of the system, and what the deployed site shows is fabricated client-side. An examiner who types
random credentials is let in.

**Suggested fix**
Repurpose `gallio-web` into what an aggregator ships:
- **Hosted Link UI** (P1 step 3): institution picker, consent screen, per-institution status.
- **Developer console**: register a fintech, see `client_id`, rotate secret, set webhook URL, view request logs and
  audit rows for that client, sandbox test identities.
- Keep the existing underwriter screens only as the **demo fintech** client (P1 step 8), clearly labelled.
- Mock mode must not accept arbitrary credentials if it's presented as the product. At minimum show a visible "Demo data" banner.

**Done when** the deployed site's primary flows are Link + developer console, backed by platform-core; any remaining mock
screens are visibly labelled as demo.

### P3 — SRS and implementation disagree · Medium · Read

**Evidence**
- `docs/srs.md:28`: "Do not build now: Any persistent database (Postgres, …)". `docs/srs.md:68`: "No customer-data
  database — scoring inputs are not persisted."
- platform-core has its own Postgres (`platform_core_db`, separate from the provider stub DBs) with tables
  `consent`, `grant_event`, `access_receipt`, `staff_user`, `applications`, `scoring_audit_log`
  (`apps/platform-core/src/app.module.ts:40-47`).
- `applications.payload` stores "the whole intake form, plus the product-specific details"
  (`apps/platform-core/src/applications/application.entity.ts:61-63`): applicant name, CNIC, employment, financials.
- `docs/srs.md:52`: the orchestrator "runs rules + ML in parallel, then aggregation"; the code doesn't (see A3).

**Problem**
The provider Postgres is legitimately part of the stubbing layer. The *platform* database is not. Consents, receipts
and the audit log are things a real aggregator must persist, so that part is a good change. But the SRS was never updated,
and `applications` stores customer PII that belongs on the fintech side, not the aggregator.

**Suggested fix**
- Update the SRS: allow a platform DB for consents, receipts, clients (P1) and audit; keep "no raw provider payloads persisted".
- Move `applications` out of platform-core (into the demo fintech, P2), or drop it once P1 lands.
- Rewrite the SRS orchestration section to match what A3 decides.

**Done when** the SRS describes the storage and orchestration that actually exist, and platform-core stores no intake-form PII.

---

## S. Security and consent

### S1 — Non-banking domains are fetched with no consent at all · Critical · Read

**Evidence**
- `apps/platform-core/src/consent/consent.service.ts:57`: consent creation rejects anything but `domain=banking`.
- `assertBankingReceipts` only checks banking connections. Bureau, FBR, wallet, telco, utility, investment and
  e-commerce are fetched with only the provider API key (`libs/provider-common/src/consent-stub/consent-receipt.guard.ts:23`
  no-ops for non-banks).

**Problem**
Tax records, credit bureau, telco and wallet history are pulled for any CNIC the caller names. For an Open Finance
system, consent is the core concept.

**Suggested fix**
Generalize consent to every domain: one consent per `{ customer, institution, domain, purpose }`, granted in the Link flow
(P1). Each provider's export guard requires a valid receipt (S2/S3). The stub "authenticate at institution" page can be
shared by all provider types.

**Done when** a scoring request for a domain without a granted consent results in that domain being denied
(`denialReason: consent_missing`), for every domain. Tests cover a non-banking provider.

### S2 — Consent receipts are not bound to the customer (or the bank) · Critical · Read

**Evidence**
- Bank side: `libs/provider-common/src/consent-stub/consent-receipt.guard.ts:36` checks signature, expiry and
  `domain === 'banking'` only. It never compares the receipt's `customerId` to the export request's `cnic`, nor
  `institutionId` to this bank.
- Connector: `apps/connector-stubs/src/fetch/holder-http.client.ts:107` checks `institutionId` and `domain`, not `customerId`.
- Only platform-core checks the customer (`consent.service.ts` in `assertBankingReceipts`).

**Problem**
A receipt issued for customer A lets anyone who can reach the connector or a bank export customer B's data. A receipt for
HBL is accepted by every bank provider's guard.

**Suggested fix**
- Bank guard: require `claims.customerId === body.cnic` (or the identity actually queried) and `claims.institutionId` equal
  to this provider's own institution id (add an env var such as `INSTITUTION_ID` to provider containers).
- Connector: also check `claims.customerId === req.customerId`.
- Add unit tests for the mismatch cases.

**Done when** a receipt for customer A or institution X is rejected for customer B or institution Y at both the connector
and the provider, with tests.

### S3 — Inverted trust model with one shared HMAC secret · High · Read

**Evidence**
- platform-core mints the AccessReceipt (`apps/platform-core/src/consent/consent-receipt-jwt.service.ts`, HS256 with
  `CONSENT_RECEIPT_SECRET`).
- Banks verify it with the same secret (`libs/provider-common/src/consent-stub/verify-receipt-jwt.ts`), and so does
  connector-stubs (`apps/connector-stubs/src/fetch/verify-receipt-jwt.ts`).
- The bank tells platform-core "verified" through a shared callback secret (`CONSENT_CALLBACK_SECRET`).

**Problem**
In real open banking (OAuth 2.0 / FAPI-style), the data holder's authorization server issues the access token to the
aggregator after the customer authenticates. Here the aggregator issues a token to itself that the bank trusts. Anyone
with the shared secret (platform, connector, any of the 5 banks) can forge consent for any customer at any bank.

**Suggested fix** (keep it simple for an FYP)
- The bank stub issues the token after OTP, signed with **its own** key (RS256/ES256; generate a keypair per provider at
  boot, or one per provider type, and expose a JWKS endpoint or put public keys in `institution-registry.json`).
- Use an authorization-code style redirect: bank → Link page with `code` → platform-core exchanges the code at the bank
  for the token. That replaces the callback secret.
- The bank validates its own token on export. platform-core stores it against the consent.

**Done when** no secret is shared between platform-core and providers for consent, providers only trust tokens they
issued, and the consent flow is a redirect + code exchange.

### S4 — Partner client secret in the browser; permissive CORS · High · Read

**Evidence**
- `apps/gallio-web/lib/api.ts:37-42`: `fetchJwtToken()` posts `clientId: "dev-partner"`, `clientSecret: "dev-secret-change-me"`
  from client-side code.
- `apps/platform-core/src/main.ts:21-24`: `origin: CORS_ALLOWED_ORIGINS ?? true` with `credentials: true`.

**Problem**
Anyone who opens the site can read the secret and mint partner tokens. With S1/S2, that is broad data access.

**Suggested fix**
- Browser code never holds a client secret. Use Next.js route handlers (`app/api/*`) as a backend-for-frontend that holds
  the secret server-side, or (after P1) have the browser use only a `link_token`.
- Default CORS to an explicit allow-list; fail closed when unset in production.

**Done when** `grep -r clientSecret apps/gallio-web` finds nothing in client bundles, and CORS rejects unknown origins
in production mode.

### S5 — Staff login fails open to a mock session · High · Read

**Evidence**
`apps/gallio-web/lib/staffAuth.ts:13-20`: in live mode, if `fetch` throws (backend down, CORS, wrong URL),
`staffLogin` returns `mockStaffSession()`.

**Problem**
An outage or misconfiguration silently logs users into fake data in what is supposed to be the live portal.

**Suggested fix**
Remove the fallback in live mode; throw, and let the login page show "Cannot reach the server" (that branch already
exists at `app/login/page.tsx:53`, see B14).

**Done when** with `NEXT_PUBLIC_DATA_SOURCE=live` and the backend stopped, login shows an error and does not enter the app.
Add a test in `lib/staffAuth.test.ts`.

### S6 — Secrets silently fall back to public defaults in production · Medium · Read

**Evidence**
- Staff JWT: `apps/platform-core/src/staff-auth/staff-auth.constants.ts:1,5`.
- Receipt and callback secrets: `apps/platform-core/src/consent/consent.constants.ts:6-7,21,25`;
  `libs/provider-common/src/consent-stub/verify-receipt-jwt.ts:61`; `bank-callback-secret.guard.ts:15`;
  `consent-stub.controller.ts:132`; `apps/connector-stubs/src/fetch/verify-receipt-jwt.ts:67`.
- Only the partner JWT is hardened (`apps/platform-core/src/auth/auth.module.ts:15`).

**Problem**
A deployment that forgets an env var runs with secrets published in the repo, without any warning.

**Suggested fix**
One shared helper (e.g. in `@gallio/http-logging` or a new tiny `@gallio/config` package) such as
`requireSecret(name, devDefault)`: it throws in production when the value is unset or equals the dev default. Use it everywhere.

**Done when** starting any service with `NODE_ENV=production` and a default or missing secret fails at boot, for all four secrets.

### S7 — Receipt check-then-spend is not atomic · Medium · Read

**Evidence**
`assertBankingReceipts` reads a live receipt (`consent.service.ts:293`); much later the orchestrator calls
`markReceiptUsed` (`consent.service.ts:304-307`) with a read-then-save.

**Problem**
Two concurrent scoring requests can both pass the check and both use a "single-use" receipt.

**Suggested fix**
Claim the receipt atomically before fetching: `UPDATE access_receipt SET used = true WHERE id = $1 AND used = false
RETURNING *` (or `SELECT … FOR UPDATE` in a transaction). If no row comes back, the receipt is already spent.
Decide what happens to a claimed receipt when the fetch fails (release it, or accept the loss).

**Done when** a test firing two concurrent requests with one receipt sees exactly one succeed.

### S8 — Debug aggregate route never spends receipts · Medium · Read

**Evidence**
`apps/platform-core/src/scoring/debug-scoring.controller.ts:252` gates the route on `ENABLE_DEBUG_ROUTES === 'true'`
(off by default in Docker and Render, **on by default in `pnpm dev`**: `tooling/scripts/dev-local.mjs:143`). When enabled,
it calls `assertBankingReceipts` and fetches bank data but never calls `markReceiptUsed`.

**Problem**
While enabled, one receipt can export bank data repeatedly until it expires (30 min by default).

**Suggested fix**
Either spend the receipt on the debug route too, or have it reuse the orchestrator's fetch path. Also consider making
`pnpm dev` default to `false`.

**Done when** a receipt used once on the debug route is rejected on the second call.

### S9 — connector-stubs `/v1/fetch` has no authentication · Medium · Read

**Evidence**
`apps/connector-stubs/src/fetch/fetch.controller.ts`: no guard. It relies on Docker networking, but the service is
published on host port 8080.

**Problem**
Anyone who can reach port 8080 can fetch any customer's non-banking data (combine with S1).

**Suggested fix**
Require a service token from platform-core (shared secret header compared in constant time, or mTLS if ambitious).
Stop publishing 8080 on the host except in dev.

**Done when** `/v1/fetch` without the service credential returns 401.

### S10 — Non-constant-time secret comparisons · Low · Read

**Evidence**
`apps/platform-core/src/auth/auth.controller.ts:103` (`!==` on the client secret);
`libs/provider-common/src/auth/api-key.guard.ts:18`.

**Suggested fix**
Use `crypto.timingSafeEqual` with a length check (the pattern already exists in `consent/bank-callback.guard.ts`).
After P1, compare a hash of the client secret instead.

**Done when** no secret is compared with `===` / `!==`.

### S11 — Frontend route guard is a client-set cookie hint · Low · Read

**Evidence**
`apps/gallio-web/middleware.ts:23-24` only checks `gallio.hasSession=1`.

**Problem**
Acceptable as UX only if every API call is authorized server-side. Today mock mode has no server, so the cookie is the
only gate.

**Suggested fix**
Keep it as a hint, but make sure P2/S4 put real authorization on the server. No separate work needed if those land.

### S12 — Normalizer passes raw provider records through · Low · Read

**Evidence**
`packages/export-to-features/src/index.ts`: `projectEcommerce` returns full `stores`, `orders` and `merchant`;
`projectWallet` spreads every wallet field (`...w`); `projectInvestment` returns raw `investment_accounts`.

**Problem**
Raw records flow into aggregatedData, ai-core and logs. The design intent is derived features only.

**Suggested fix**
Return only the features the scorers read. Check each scorer's inputs before removing fields.

**Done when** every `project*` function returns derived features only, and the ai-core tests still pass.

---

## B. Correctness bugs

### B1 — README stack: platform-core refuses to start · High · Ran

**Evidence**
Followed README Option B on 2026-11-07 (`cp .env.example .env`, lite providers, `docker:up`). platform-core crash-looped:
```
Error: Refusing to start in production with the default JWT_SECRET. Set a strong random secret via JWT_SECRET.
    at resolveJwtSecret (/app/apps/platform-core/dist/auth/auth.module.js:21:15)
```
Cause: `infra/docker/docker-compose.yml` sets `NODE_ENV: production`; `.env.example` sets
`JWT_SECRET=change-me-local-only`; `apps/platform-core/src/auth/auth.module.ts:15` rejects exactly that value in production.

**Suggested fix**
Local compose should not run as production: use `NODE_ENV: development` (or a `GALLIOS_ENV=local` flag) in the local
compose file, and keep production hardening for Render. Alternatively, leave `JWT_SECRET` empty in `.env.example` and
have a `pnpm setup` script generate random local secrets into `.env`.

**Done when** a fresh clone → `cp .env.example .env` → `pnpm stack:up` starts every container, and `curl :3000/v1/health` returns 200.

### B2 — README stack and `pnpm dev`: scores are hardcoded stubs · High · Ran

**Evidence**
- `.env.example:9` sets `AI_CORE_STUB_MODE=golden`. `pnpm stack:up` passes `--env-file .env`; `docker compose config`
  shows platform-core resolving `AI_CORE_STUB_MODE: golden`.
- `tooling/scripts/dev-local.mjs:141` defaults to `golden` too.
- `apps/platform-core/src/ai-core/ai-core.module.ts:11-12`: golden → `StubAiCoreClient`, which returns fixed scores
  (`apps/platform-core/src/ai-core/stub-ai-core.client.ts`), even when ai-core is running.

**Problem**
Following the README produces fake scores that look real (680 BNPL, 720 car, …). The only hint is `reason: stub_golden_mode`.

**Suggested fix**
Default to `live` in `.env.example` and `dev-local.mjs`. Keep `golden` for unit tests only. Log a loud warning at boot
when the stub client is selected.

**Done when** the README flow returns `reason` ≠ `stub_golden_mode` and the score varies between test identities.

### B3 — Audit log records `200_ok` for every source · High · Read

**Evidence**
- `apps/platform-core/src/connectors/connector-stub.client.ts:50,62`: on a non-2xx response or any error, `fetch()` returns `null`.
  It never throws.
- `apps/platform-core/src/scoring/scoring-orchestrator.service.ts:75` therefore pushes `status: '200_ok'` for every
  connection. The `catch` at line 86 is only reached if `markReceiptUsed` throws.
- Consent denials also return a 200 fragment with `sharingAllowed: false`, likewise logged as `200_ok`.

**Problem**
The compliance record says every provider succeeded even when it was down, timed out, or consent was denied.

**Suggested fix**
Make the connector client return a discriminated result (`{ ok: true, fragment } | { ok: false, status, error }`), and
derive the audit status from it: `200_ok`, `consent_denied:<reason>`, `not_found`, `timeout`, `<status>_degraded`.

**Done when** a test with one failing and one denied provider produces the correct per-source statuses in the audit entry.

### B4 — EMI ignores interest in all 8 scorers · High · Read

**Evidence**
`emi = requested_amount / requested_tenure` in `apps/ai-core/app/scoring/rules/{bnpl,car_loan,home_loan,sme_lending}_agent.py`
(lines 102, 115, 107, 109) and `apps/ai-core/app/scoring/ml/*_agent.py` (lines 69, 59, 57, 47).

**Problem**
DBR (debt burden ratio) is the main hard stop and the biggest score component, and it's computed from this EMI. At a 20%
annual rate:

| Loan | Flat EMI (current) | Amortized EMI | Understated by |
|---|---|---|---|
| Home, 10M PKR, 240 months | 41,667 | 169,882 | 4.1× |
| Car, 3.6M PKR, 48 months | 75,000 | 109,549 | 1.5× |
| BNPL, 150k PKR, 6 months | 25,000 | 26,478 | 1.06× |

Home loans pass affordability checks they should fail.

**Suggested fix**
Add one shared `amortized_emi(principal, annual_rate, months)` helper in ai-core. Take the rate from `loanContext`
(add `annualRatePct` / `profitRatePct`, which covers Islamic products too) with a per-product default in
`use_case_config.json`. BNPL may legitimately stay at 0% (pay-in-4 style); make that explicit.
Update golden fixtures and tests.

**Done when** all scorers use the helper, a unit test checks the formula against known values, and the home-loan e2e
test shows the higher DBR.

### B5 — LLM error text returned to clients and cached for 24h · Medium · Read

**Evidence**
- `apps/ai-core/app/explainability/groq_agent.py:31` returns "Explanation skipped: GROQ_API_KEY not configured.";
  line 97 returns `f"Failed to generate explanation: {str(e)}"` (raw exception text).
- `apps/platform-core/src/score-cache/score-cache.service.ts:83` only skips caching for `ml_error` fallbacks, so these
  strings are cached with the score.

**Problem**
Internal error details leak to the fintech, and a transient Groq outage pins a broken explanation for 24h.

**Suggested fix**
On failure, return a deterministic template explanation built from flags and components, and set a field such as
`explanationSource: "template" | "llm"`. Don't cache results whose explanation is a fallback (or cache with a short TTL).

**Done when** with Groq unreachable, the response contains a template explanation and no exception text, and a retry
after Groq recovers returns an LLM explanation.

### B6 — `pnpm dev` points platform-core at the provider Postgres · Medium · Read

**Evidence**
`tooling/scripts/dev-local.mjs:32` loads root `.env`, where `DB_HOST=localhost`, `DB_PORT=5434`, `DB_USER=gallio`
(`.env.example:48-51`), i.e. the provider Postgres. platform-core reads `DB_*`
(`apps/platform-core/src/app.module.ts:36-40`), not `PLATFORM_DB_*`. Compose maps `PLATFORM_DB_*` → `DB_*`, but dev-local doesn't.

**Problem**
On the host, platform-core connects to the wrong server with `synchronize: true`, or fails to connect.

**Suggested fix**
Have platform-core read `PLATFORM_DB_*` (falling back to `DB_*`), or have dev-local map them.

**Done when** `pnpm dev` connects to `localhost:5433/platform_core_db`.

### B7 — Connector has no provider timeout; timeouts inconsistent · Medium · Read

**Evidence**
- `apps/connector-stubs/src/fetch/holder-http.client.ts:49`: `fetch(url, …)` with no `signal`. `HOLDER_HTTP_TIMEOUT_MS`
  and `CONNECTOR_LATENCY_MS_*` are set in `.env.example`, compose and Render but read by no code.
- Budgets don't line up:

| Timeout | Value | Where |
|---|---|---|
| Per-fetch abort | 3 s | `scoring-orchestrator.service.ts:55` (hardcoded) |
| AI call | 12 s per attempt × 2 attempts | `http-ai-core.client.ts:37,44` |
| ai-core graph | 8 s | `apps/ai-core/app/orchestrator/graph.py:161` |
| Gateway deadline | 15 s default | `common/interceptors/deadline.interceptor.ts:19` |

  The AI client's worst case alone (24 s) exceeds the gateway deadline.

**Suggested fix**
Implement `HOLDER_HTTP_TIMEOUT_MS` (and the latency simulation, or delete those vars). Make the per-fetch timeout
configurable. Derive the AI timeout from the remaining deadline.

**Done when** a provider that sleeps 10 s yields a degraded domain within the configured timeout, and the vars that
remain are actually read.

### B8 — Docs claim network isolation; platform-core is on the providers' network · Medium · Read

**Evidence**
`infra/docker/docker-compose.yml:115-117` attaches platform-core to `gallio-providers` (for the bank OTP start call).
`docs/SYSTEM_OVERVIEW.md` §4 says "Verified: platform-core cannot resolve the provider Postgres hostname".

**Suggested fix**
Route the OTP start through connector-stubs (or through the redirect flow in S3) and detach platform-core from
`gallio-providers`. Otherwise correct the docs.

**Done when** platform-core is on `default` only and consent still works, or the docs state the actual topology.

### B9 — Businesses labelled `individual` · Low · Read

**Evidence**
`apps/platform-core/src/aggregation/aggregation.service.ts:50` checks `startsWith('NTN-')`, but business IDs are `BRN-…`
(`packages/export-to-features/src/index.ts`, `buildExportRequest`).

**Fix:** treat `BRN-` (and `NTN-`) as business. Add a test.

### B10 — Scorers read only the first bank's features · Low · Read

**Evidence**
`banking_insts[0]` in all four rule scorers: `bnpl_agent.py:123`, `car_loan_agent.py:148`, `home_loan_agent.py:131`,
`sme_lending_agent.py:99`. Salary detection and months of history come from whichever bank sorts first alphabetically.

**Fix:** combine across institutions (salary detected at any bank; max history). Test with two banks.

### B11 — Dead `bureau.score` branch · Low · Read

**Evidence**
`apps/ai-core/app/scoring/rules/bnpl_agent.py:133,158-159` reads `bureau.get("score")`, which the normalizer never produces.

**Fix:** remove the branch, or add a bureau score to `projectBureau` if the provider data supports one.

### B12 — Cache canonicalizer drops every `timestamp` key · Low · Read

**Evidence**
`apps/platform-core/src/score-cache/score-cache.service.ts:46` strips `correlationId`, `fetchedAt` and `timestamp` at
**any depth**. A provider field named `timestamp` inside features would be ignored by the cache key.

**Fix:** strip only the known top-level envelope fields and `institutions[].fetchedAt`.

### B13 — README inaccuracies · Low · Read

**Evidence**
- README "Quick API Exploration Flow": the BNPL curl has no `consents[]`, so it fails with `CONSENT_REQUIRED`.
- README:125 says a cache hit "returns instantly … without invoking external data fetches". The cache is checked
  **after** the fetch (`scoring-orchestrator.service.ts:103-104`), so a hit skips only ai-core.

**Fix:** document the consent steps in the curl flow, and correct the cache sentence (or move the cache check earlier
and accept stale data).

### B14 — Unreachable error branch on the login page · Low · Read

**Evidence**
`apps/gallio-web/app/login/page.tsx:53` handles `TypeError` ("Cannot reach the server"), but `staffLogin` catches that
error and returns a mock session (S5), so the branch never runs.

**Fix:** resolved by S5.

---

## A. AI core

### A1 — The "ML model" is a demo · High · Read

**Evidence**
- `apps/ai-core/app/models/model_summary.json`: logistic regression on 2 features (`dbr`, `credit_utilization`), 2,000 rows,
  test ROC-AUC 0.654, PR-AUC 0.18.
- `apps/ai-core/scripts/train_models.py` docstring: the dataset is a public US dataset in dollars; the label is "a bureau
  score under 600, a dark-web card, or heavy card stress", not repayment outcomes; the same model is saved for all 4 use cases.

**Problem**
The project is pitched as "AI credit scoring", but the model is weak, trained on an unrelated population, and identical
across products. The code is honest about this; the pitch isn't.

**Suggested fix** (pick one, as a team)
- **Option A, honest framing:** call it a "rules scorecard with an experimental ML shadow" and use `SCORING_ENGINE=shadow`.
- **Option B, better demo model:** generate labels from the synthetic population itself. The archetypes in
  `mock/generate_master_population.py` (e.g. distressed defaulting) can drive a simulated default outcome. Train
  per-product models on features the platform actually produces (`packages/export-to-features`), report metrics on a held-out split.

**Done when** the model's training data and features match what the platform produces in production, or the docs and
UI stop calling it an ML model.

### A2 — Rules effectively decide · Medium · Read

**Evidence**
`apps/ai-core/app/scoring/engine.py`, `run_scoring`: rules decide on hard stops, out-of-range inputs, and whenever ML and
rules are two segments apart. ML is used only when it lands within one segment of the rules.

**Problem**
That's a reasonable safety design, but it means the ML rarely changes an outcome.

**Fix:** follows from A1. Report how often each engine decides (count `scoringEngine` in the audit log).

### A3 — LangGraph is a one-hop router · Medium · Read

**Evidence**
`apps/ai-core/app/orchestrator/graph.py`: START → use-case node → explainability → END. Each node calls one function.
SRS §4 describes parallel rules + ML nodes, a score aggregator, then explainability.

**Problem**
LangGraph adds dependency weight without adding anything a dict lookup wouldn't do.

**Suggested fix**
Either make the graph match the SRS (parallel `rules` and `ml` nodes → `aggregate` node implementing `engine.py`'s policy
→ `explain`), which makes the graph meaningful and traceable in Langfuse, or drop LangGraph and update the SRS.

**Done when** the graph structure and the SRS describe the same pipeline.

### A4 — "Explainability" is LLM narration · Medium · Read

**Evidence**
`apps/ai-core/app/explainability/groq_agent.py`: the LLM receives the whole `hybrid_score` dict and writes 3 sentences.
There are no deterministic reason codes tied to the model's actual contributions.

**Problem**
The LLM can misstate why a decision was made. Lenders need stable reason codes (e.g. "DBR above 45%", "90-day delinquency").

**Suggested fix**
Produce top-N reason codes deterministically from rule hits and model contributions (coefficient × standardized value
for logistic regression). Return them as `reasonCodes[]`. Let the LLM only phrase those codes, and validate that its
text mentions no other factors.

**Done when** every response has `reasonCodes[]` derived from code, and the explanation is generated from them.

---

## E. Engineering hygiene

### E1 — Lint is a no-op, and CI doesn't run it · Medium · Read

**Evidence**
`"lint": "echo \"lint skipped\""` in `apps/platform-core`, `apps/connector-stubs`, `libs/provider-common`,
`packages/{use-case-config,http-logging,connector-contracts}`. CI (`.github/workflows/ci.yml`, #20) already builds and
runs every test suite on each PR, so only lint is left: the "Lint runs in CI" ticket (#21).

**Suggested fix**
Add ESLint with a minimal config for the Nest packages, and a lint step to the CI workflow.

**Done when** every PR runs lint as well as the build and tests, and the badge is green.

### E2 — `synchronize: true` everywhere, no migrations · Medium · Read

**Evidence**
`apps/platform-core/src/app.module.ts:49`, `libs/provider-common/src/database/database.module.ts:16`,
`staff-auth/seed-staff-users.ts`.

**Problem**
Fine for the provider stubs. For platform-core it means schema changes can silently drop or alter consent and audit data.

**Fix:** TypeORM migrations for platform-core only; keep `synchronize` for the stub providers.

**Done when** platform-core runs with `synchronize: false` and a migration creates its schema.

### E3 — Docs bloat and drift · Medium · Read

**Evidence**
25 files and ~13k lines in `docs/`, plus `docs/superpowers/plans/2026-08-27-consent-portal.md` (3,169 lines) and
`apps/gallio-web/REDESIGN_NOTES.md` (1,108 lines). Examples of drift:
- `docs/SYSTEM_OVERVIEW.md` §6 references `components/ScoringPlayground.tsx` and `components/RiskDashboard.tsx` (deleted)
  and agent paths `app/scoring/bnpl_agent.py` (now thin wrappers; logic is in `rules/` and `ml/`).
- Network isolation claim (B8); cache-hit claim (B13); "no persistent database" (P3).

**Suggested fix**
Keep: `README.md`, `docs/srs.md`, `docs/openapi.yaml`, one architecture doc, `mock/README.md`, `CLAUDE.md`, this file.
Delete or archive the rest (planning transcripts, redesign notes, overlapping payload docs). Fix drift as part of each issue.

**Done when** `docs/` has fewer than ~8 files and every file path they mention exists.

### E4 — ~14 MB of video in git · Low · Read

**Evidence**
`docs/promo/Gallios.mp4` (~11.9 MB), `apps/gallio-web/public/promo/gallios-tour.mp4` (~1.9 MB).

**Fix:** host videos externally (YouTube unlisted or Vercel Blob) and link them, or use Git LFS. Removing them from
history requires a rewrite; just stop adding more.

### E5 — Security code and default secrets duplicated · Low · Read

**Evidence**
`verify-receipt-jwt.ts` exists in both `libs/provider-common/src/consent-stub/` and `apps/connector-stubs/src/fetch/` and
has already diverged (the connector's copy adds a `ConsentDenialReason` type). Callback-secret guards are duplicated in
platform-core and provider-common. Default secret strings appear in 5+ places (S6).

**Fix:** one shared package for receipt verification, constant-time compare and `requireSecret`. Likely superseded by S3.

### E6 — Hardcoded mock data and stale comments in the frontend · Low · Read

**Evidence**
`apps/gallio-web/lib/mock/cases.ts` (1,100 lines), `lib/demoApplicants.ts` (1,528 lines). `lib/dataSource.ts` says the
queue is "always mock", but `hooks/useCases.ts` now merges real applications from `/v1/applications`.

**Fix:** handled by P2. In the meantime, fix comments that are no longer true.

---

## Strengths: keep these while fixing

- Clean layering: provider stubs → connector (normalize) → platform-core (aggregate, cache, audit) → ai-core.
- Shared contracts in `packages/connector-contracts`; one `use_case_config.json` read by both TypeScript and Python.
- `NormalizedFragment` / `AggregatedData` envelope with `holderStatus` and `degraded_domains`; graceful degradation.
- Cache key includes rules/model variants and the active `SCORING_ENGINE`.
- ML guarded by rules, with the deciding engine and fallback reason recorded in every response.
- Correlation IDs on every hop, redacting HTTP logger, standard error envelope.
- Consent state machine (pending → granted/denied/expired/revoked) with lazy expiry.
- Constant-time comparison already used in the callback guards; body-size limit; UUID-only correlation IDs.
- 44 test files across services; synthetic identities in unissuable CNIC ranges; generated population kept out of git.

## Suggested order

1. **Make it run honestly:** B1, B2, B6 (the stack starts and scores are real).
2. **Stop lying in records and outputs:** B3, B5, B4.
3. **Close the obvious holes:** S2, S4, S5, S6, S7, S8, S9.
4. **Lint in CI before the big refactor:** E1.
5. **The real work, the aggregator product:** P1 together with S1 and S3 (consent for every domain, bank-issued tokens,
   Link flow, client registry), then P2 (Link UI + developer console), then P3 (SRS update).
6. **AI credibility:** A1, A4, A3, A2.
7. **Cleanup:** E2, E3, B7, B8, B9–B14, S10–S12, E4–E6.
