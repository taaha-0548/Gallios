# End-to-End Payload Flow — Open Finance Scoring Pipeline

This document traces **one real request through every hop** of the pipeline, with the exact JSON
body at each step. It complements [`PROVIDER_PAYLOAD_ALIGNMENT.md`](./PROVIDER_PAYLOAD_ALIGNMENT.md)
(which analyzes *whether* the payloads are correct) by simply showing *what they look like*.
For **Payload A / I per product** (BNPL, Car Loan, Home Loan, SME), see [`PAYLOADS_BY_USE_CASE.md`](./PAYLOADS_BY_USE_CASE.md).

Worked example: **Car Loan** for `42201-9876543-2`, connecting `banking:hbl`, `bureau:datacheck`,
`fbr:fbr`, plus Chapter 12B `vehicleDetails` — chosen because it exercises every hop, every domain
fan-out pattern, and the non-provider application-time data path.

```
Partner App
   │  0. POST /v1/auth/token                              (once, cached by partner)
   │  A. POST /v1/scoring/car-loan  ── ScoringRequestDto
   ▼
Platform Core (:3000)
   │  A.1 ConnectionsValidatorService.validate()           (in-process, no payload)
   │  B. POST /v1/fetch  ── ConnectorFetchRequest  (×3, one per connection, banking first)
   ▼
Connector Stubs (:8080)
   │  C. POST /api/export  ── Gallios export body (cnic + include[])
   ▼
Gallios provider (:3000 in Docker, :3001–3028 on host)
   │  D. 201 Created  ── export JSON (provider_id, identity, included relations)
   ▲
Connector Stubs (maps export → features)
   │  E. 200 OK  ── NormalizedFragment (holderStatus + features)
   ▲
Platform Core
   │  F. AggregationService.aggregate()  ── AggregatedData        (in-process, merges 3× E + vehicleDetails)
   │  G. POST /internal/score  ── { correlationId, use_case, aggregatedData }
   ▼
AI Core (:8000)
   │  H. 200 OK  ── { riskAssessment, explanation, reason }
   ▲
Platform Core
   │  I. 201 Created  ── PublicScoreResponse
   ▼
Partner App
```

---

## Step 0 — Partner obtains a JWT

`POST /v1/auth/token` (Platform Core, `Auth` tag)

```json
{ "clientId": "dev-partner", "clientSecret": "dev-secret-change-me" }
```

**Response 201:**

```json
{ "accessToken": "eyJhbGciOiJIUzI1NiIs...", "expiresIn": 3600 }
```

Every request below sends this as `Authorization: Bearer <accessToken>`.

---

## Step A — Partner → Platform Core

`POST /v1/scoring/car-loan` (Platform Core, `Scoring` tag — `ScoringRequestDto`, [scoring.controller.ts](../apps/platform-core/src/scoring/scoring.controller.ts))

```json
{
  "customerId": "42201-9876543-2",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "fbr", "institutionId": "fbr" }
  ],
  "vehicleDetails": {
    "vehiclePrice": 4500000,
    "make": "Toyota",
    "model": "Corolla Altis",
    "yearOfManufacture": 2024,
    "downPaymentAmount": 900000
  }
}
```

`vehicleDetails` is **Chapter 12B non-provider data** — the fintech collects it from the applicant
(dealer invoice / sale agreement); no Open Finance provider can supply it. It is optional at the DTO
level but required by AI Core to compute the Loan-to-Value ratio.

### Step A.1 — Validation (in-process, no payload)

`ConnectionsValidatorService.validate('car_loan', dataHolderConnections)` checks every `domain`
against `USE_CASE_CONFIG.car_loan.domains` (`banking`, `bureau`, `fbr`) and confirms all three are
present. Failure modes: `DOMAIN_NOT_ALLOWED` (domain not valid for this use case) or
`MISSING_REQUIRED_DOMAIN` (a required domain has zero connections) — both `400`.

---

## Step B — Platform Core → Connector Stubs (×3, banking first)

`POST /v1/fetch` (connector-stubs, `Connector` tag — `ConnectorFetchRequest`,
[fetch.controller.ts](../apps/connector-stubs/src/fetch/fetch.controller.ts)).
`ScoringOrchestratorService` fires one call per `{domain, institutionId}` pair, banking always first:

```json
{
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "customerId": "42201-9876543-2",
  "domain": "banking",
  "institutionId": "hbl",
  "useCase": "car_loan"
}
```

(Same shape repeats for `{"domain":"bureau","institutionId":"datacheck"}` and
`{"domain":"fbr","institutionId":"fbr"}`.)

---

## Step C — Connector Stubs → Gallios provider export

`HolderHttpClient.fetchHolder()` resolves `domain:institutionId` in
[`institution-registry.json`](../infra/docker/institution-registry.json) → provider container
(e.g. `http://bank001-server:3000`), builds an export body via `@gallio/export-to-features`, then:

`POST /api/export` (Gallios domain Nest apps — see [openapi.yaml](./openapi.yaml))

Headers: `x-api-key: <provider API key>`

```json
{
  "cnic": "42101-1234567-1",
  "include": ["accounts", "loans", "transactions"],
  "start_date": "2025-08-05",
  "end_date": "2026-08-05"
}
```

On **201**, the connector maps the export JSON to `NormalizedFragment` (`holderStatus` + domain `features`)
using `@gallio/export-to-features`. On **404**, `accountMatch: false`.

Example banking fragment after projection (connector output to Platform Core):

```json
{
  "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
  "features": {
    "currency": "PKR",
    "lookbackDays": 365,
    "customerProfile": {
      "annualIncomeDeclared": 4800000,
      "employmentType": "salaried",
      "employmentStartDate": "2019-06-01",
      "occupation": "engineer",
      "employerName": "Acme Pvt Ltd"
    },
    "accounts": [
      {
        "accountType": "salary",
        "status": "active",
        "openedDate": "2019-07-01",
        "currentBalance": 420000,
        "avgMonthlyInflow": 400000,
        "avgMonthlyOutflow": 310000,
        "monthsOfHistory": 72
      }
    ],
    "cards": [{ "outstandingBalance": 85000, "creditLimit": 350000 }],
    "loans": [
      { "loanType": "personal", "outstandingBalance": 180000, "monthlyInstallment": 22000, "status": "active" }
    ],
    "fixedDeposits": [{ "principalAmount": 500000, "maturityAmount": 575000 }],
    "monthlyIncomeEstimate": 400000,
    "monthlyDebtService": 52000
  }
}
```

If `accountMatch` or `sharingAllowed` is `false`, `features` is `{}` instead — the connector still
returns `200`, and it's `AggregationService` (Step F) that turns this into a `degraded_domains` entry,
never an HTTP error.

---

## Step E — Connector Stubs → Platform Core

`HolderHttpClient` wraps Step D's body into a `NormalizedFragment` (adds `schemaVersion`, `domain`,
`institutionId`, `fetchedAt` — the stable envelope every future real-holder-adapter must also produce):

```json
{
  "schemaVersion": 1,
  "domain": "banking",
  "institutionId": "hbl",
  "fetchedAt": "2026-08-03T10:00:00.000Z",
  "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
  "features": { "...": "identical to Step D's features block" }
}
```

Steps B→E repeat for `bureau:datacheck` (returns bureau `features`) and `fbr:fbr` (returns FBR
`features`) — three independent fragments land back at `ScoringOrchestratorService`.

---

## Step F — Platform Core aggregates (in-process)

`AggregationService.aggregate()` ([aggregation.service.ts](../apps/platform-core/src/aggregation/aggregation.service.ts))
groups fragments by domain, computes a `rollup` per domain (banking/wallet only, currently — see
`PROVIDER_PAYLOAD_ALIGNMENT.md` §5.2), copies through `vehicleDetails` verbatim, and marks any domain
with zero successful institutions as `degraded_domains`. Full `AggregatedData`
(the debug/introspection view of this object is `POST /internal/debug/aggregate`, `Debug` tag):

```json
{
  "schemaVersion": 1,
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "useCase": "car_loan",
  "fetchedAt": "2026-08-03T10:00:00Z",
  "subjectContext": { "customerId": "42201-9876543-2", "subjectType": "individual" },
  "banking": {
    "institutions": [
      { "institutionId": "hbl", "holderStatus": { "...": "as Step E" }, "features": { "...": "as Step E" } }
    ],
    "rollup": { "institutionCount": 1, "totalBalance": 420000, "monthlyIncomeEstimate": 400000, "monthlyDebtService": 52000 }
  },
  "bureau": {
    "institutions": [
      {
        "institutionId": "datacheck",
        "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
        "features": {
          "reportDate": "2026-07-01",
          "totalOutstanding": 890000,
          "utilizationRatio": 0.38,
          "delinquencies30d": 0,
          "delinquencies90d": 0,
          "maxDaysPastDue": 15,
          "openTradelines": 5,
          "inquiriesLast90d": 2,
          "activeDefaults": 0,
          "securedAutoLoanPresent": true
        }
      }
    ]
  },
  "fbr": {
    "institutions": [
      {
        "institutionId": "fbr",
        "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
        "features": {
          "taxpayerType": "individual",
          "filingStatus": "compliant",
          "lastReturnPeriod": "2025-06",
          "declaredAnnualIncome": 4650000,
          "taxPaid": 420000
        }
      }
    ]
  },
  "vehicleDetails": {
    "vehiclePrice": 4500000,
    "make": "Toyota",
    "model": "Corolla Altis",
    "yearOfManufacture": 2024,
    "downPaymentAmount": 900000
  },
  "degraded_domains": []
}
```

---

## Step G — Platform Core → AI Core

`HttpAiCoreClient.score()` ([http-ai-core.client.ts](../apps/platform-core/src/ai-core/http-ai-core.client.ts))
wraps Step F verbatim and posts it:

`POST {AI_CORE_URL}/internal/score` (external service, not in this repo)

```json
{
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "use_case": "car_loan",
  "aggregatedData": { "...": "exactly Step F's object" }
}
```

This is the only hop with no Swagger page of its own (AI Core isn't a NestJS app in this monorepo) —
**Step F's shape is authoritative for it**, which is why `/internal/debug/aggregate` exists.

---

## Step H — AI Core → Platform Core

```json
{
  "riskAssessment": {
    "riskBand": "LOW",
    "loanToValueRatio": 0.8,
    "debtBurdenRatio": 0.13,
    "eligible": true
  },
  "explanation": "Stable 72-month banking relationship, low DBR, LTV within policy.",
  "reason": "model_assessment"
}
```

`HttpAiCoreClient` retries once on failure/timeout (12s timeout) and throws `503` if AI Core is
unreachable after retrying.

---

## Step I — Platform Core → Partner

`PublicScoreResponse` — the `201` body returned from `POST /v1/scoring/car-loan`
(cached in Redis by `ScoreCacheService` keyed on `hash(useCase, aggregatedData)`; a duplicate request
with identical inputs skips Steps B–H entirely and returns this same object):

```json
{
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "riskAssessment": {
    "riskBand": "LOW",
    "loanToValueRatio": 0.8,
    "debtBurdenRatio": 0.13,
    "eligible": true
  },
  "explanation": "Stable 72-month banking relationship, low DBR, LTV within policy.",
  "reason": "model_assessment"
}
```

---

## Chapter 12 variants for the other use cases

Only Step A and Step F change — Steps B through E (provider fetch) are identical in shape for every
use case, since none of the 8 providers ever see this data.

| Use case | Step A field | Ch.12 section | Shape |
|---|---|---|---|
| Car Loan | `vehicleDetails` | 12B | `{ vehiclePrice, make, model, yearOfManufacture, mileage?, downPaymentAmount }` |
| Home Loan | `propertyDetails` | 12C | `{ propertyValue, propertyType, location, propertyArea, ownershipType }` |
| SME Lending | `applicantFinancials` | 12A | `{ totalAssets, currentAssets, totalLiabilities, currentLiabilities, shareholderEquity, totalRevenue, netProfit, operatingCashFlow, arAging, apAging }` |
| BNPL | — none | — | BNPL has no Chapter 12 counterpart; all its signal comes from providers |

Each field is optional on `ScoringRequestDto`, validated with `class-validator` when present
(see [scoring-request.dto.ts](../apps/platform-core/src/scoring/dto/scoring-request.dto.ts)), and
passed through `ScoringOrchestratorService` → `AggregationService.aggregate()` into `AggregatedData`
unchanged (no computation happens on it in Platform Core — AI Core is expected to compute LTV/ratios
from the raw values).

---

## Where each payload is documented in Swagger

See [`SWAGGER_UI_REFERENCE.md`](./SWAGGER_UI_REFERENCE.md) for the full tag/route/schema catalog per
service, verified directly against each app's compiled `AppModule`.

| Step | Payload | Swagger UI |
|---|---|---|
| 0 | Auth token request/response | Platform Core `:3000/docs` → `Auth` tag |
| A / I | `ScoringRequestDto` / `PublicScoreResponse` | Platform Core `:3000/docs` → `Scoring` tag |
| B | `ConnectorFetchRequest` / `NormalizedFragment` | Connector Stubs `:8080/docs` → `Connector` tag |
| C | Export request/response | Gallios provider `http://localhost:3001/docs` … `:3028/docs` → `Export` |
| D | `NormalizedFragment` (after projection) | Connector `:8080/docs` → `Connector` |
| F | `AggregatedData` (Payload D, §2.D of [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md)) | Platform Core `:3000/docs` → `Debug` tag → `POST /internal/debug/aggregate` (requires `ENABLE_DEBUG_ROUTES=true`) |
| G / H | AI Core request/response | Not in this repo — Step F's schema is authoritative |

Platform Core's Swagger landing page (`:3000/docs`) also carries a **Payload Pipeline** table with
this same A–E mapping, kept next to the architecture diagram in
[`main.ts`](../apps/platform-core/src/main.ts).
