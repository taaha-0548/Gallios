# Payload definitions by scoring service

Reference for **what each party sends and receives** for the four Gallios scoring products. This doc is organized **by use case** (BNPL, Car Loan, Home Loan, SME Lending). For a single request traced hop-by-hop, see [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md). For field-level provider `features` schemas, see [`PARTNER_PAYLOAD_SPEC.md`](./PARTNER_PAYLOAD_SPEC.md) §4.

**Authority in code:** [`ScoringRequestDto`](../apps/platform-core/src/scoring/dto/scoring-request.dto.ts), [`@gallio/connector-contracts`](../packages/connector-contracts/src/index.ts), [`use_case_config.json`](../packages/use-case-config/use_case_config.json), [`institution-registry.json`](../infra/docker/institution-registry.json).

---

## Shared pipeline (all services)

Every scoring product uses the same internal hops; only **Payload A** (partner request), **domain list**, and **Chapter 12** block differ.

| Hop | Who | HTTP | Payload name | Partner-visible? |
|-----|-----|------|--------------|------------------|
| 0 | Partner → Platform Core | `POST /v1/auth/token` | Token request / response | Yes (prerequisite) |
| **A** | Partner → Platform Core | `POST /v1/scoring/{route}` | **`ScoringRequestDto`** | **Yes — partner designs this** |
| A.1 | Platform Core (in-process) | — | Connection validation | No |
| B | Platform Core → Connector Stubs | `POST /v1/fetch` | `ConnectorFetchRequest` | No |
| C | Connector Stubs → Gallios provider | `POST /api/export` | Export body (`cnic`, `include[]`, …) | No |
| D | Data Holder → Connector Stubs | `200` body | `HolderFetchResponse` | No |
| E | Connector Stubs → Platform Core | `200` body | `NormalizedFragment` | No |
| F | Platform Core (in-process) | — | `AggregatedData` | Debug only (`POST /internal/debug/aggregate`) |
| G / H | Platform Core ↔ AI Core | `POST /internal/score` | `{ correlationId, use_case, aggregatedData }` → score body | No (external) |
| **I** | Platform Core → Partner | `201` from scoring route | **`PublicScoreResponse`** | **Yes — partner consumes this** |

**URL route vs config key**

| `useCase` (config / aggregation) | Scoring URL segment |
|----------------------------------|---------------------|
| `bnpl` | `/v1/scoring/bnpl` |
| `car_loan` | `/v1/scoring/car-loan` |
| `home_loan` | `/v1/scoring/home-loan` |
| `sme_lending` | `/v1/scoring/sme-lending` |

**Registered institutions (PoC registry)** — partners reference these `institutionId` values under each `domain`:

| Domain | `institutionId` values |
|--------|-------------------------|
| `banking` | `hbl` |
| `wallet` | `jazzcash`, `sadapay` |
| `bureau` | `datacheck` |
| `telco` | `jazz` |
| `fbr` | `fbr` |
| `utility` | `lesco`, `ssgc` |
| `investment` | `mcb_asset` |
| `ecommerce` | `daraz_merchant` |

Multiple `{ domain, institutionId }` rows for the **same domain** are allowed (e.g. both wallets on BNPL). Duplicate pairs are deduped server-side.

---

## Payload A — common shape (`ScoringRequestDto`)

All four services share this envelope:

```json
{
  "customerId": "<string>",
  "dataHolderConnections": [
    { "domain": "<DataDomainKey>", "institutionId": "<string>" }
  ]
}
```

Optional **Chapter 12** (non-provider, application-time) — collected by the fintech from the applicant, not from Open Finance holders:

| Service | Optional field | Chapter |
|---------|----------------|---------|
| BNPL | — | — |
| Car Loan | `vehicleDetails` | 12B |
| Home Loan | `propertyDetails` | 12C |
| SME Lending | `applicantFinancials` | 12A |

**Validation (all services)**

- `dataHolderConnections` must be non-empty.
- Every `domain` must be allowed for that use case (`DOMAIN_NOT_ALLOWED` → `400`).
- Every domain listed in `USE_CASE_CONFIG[useCase].domains` must appear **at least once** (`MISSING_REQUIRED_DOMAIN` → `400`).
- Chapter 12 objects, when present, are validated with `class-validator` (see DTO).

**Headers (all scoring calls)**

- `Authorization: Bearer <JWT>` (from Step 0).
- Optional: `x-correlation-id` (UUID; server generates if omitted).

---

## Payload I — common shape (`PublicScoreResponse`)

```json
{
  "correlationId": "<uuid>",
  "riskAssessment": { },
  "explanation": "<string>",
  "reason": "<string>"
}
```

`riskAssessment` is an object whose **keys depend on use case and AI model** (not fixed in Platform Core). Local dev stub (`AI_CORE_STUB_MODE=golden`) returns illustrative shapes per product in §§1–4 below. Production AI Core may return fields such as `riskBand`, `eligible`, `loanToValueRatio` (see [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) Car Loan example).

---

## Payload F — `AggregatedData` (multi-institution example)

Produced in-process by [`AggregationService`](../apps/platform-core/src/aggregation/aggregation.service.ts) after one fetch per `{ domain, institutionId }`. Same object is sent to AI Core as `aggregatedData` (Payload G) and returned from `POST /internal/debug/aggregate` when `ENABLE_DEBUG_ROUTES=true`.

**Multi-institution rule:** the same domain never merges holder rows into one `features` object. Each successful institution becomes one entry in `domain.institutions[]`; optional `rollup` adds cross-institution sums where implemented (`banking`, `wallet` today; other domains mostly `institutionCount`).

### Triggering request (Payload A) — BNPL with two wallets

Five connector fetches (two for `wallet`):

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" },
    { "domain": "wallet", "institutionId": "sadapay" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "telco", "institutionId": "jazz" }
  ]
}
```

### Illustrative `AggregatedData` (all domains successful)

`features` values below are representative of holder stubs — live responses follow the same envelope.

```json
{
  "schemaVersion": 1,
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "useCase": "bnpl",
  "fetchedAt": "2026-08-03T10:00:05.000Z",
  "subjectContext": {
    "customerId": "42101-1234567-1",
    "subjectType": "individual"
  },
  "banking": {
    "institutions": [
      {
        "institutionId": "hbl",
        "holderStatus": {
          "accountMatch": true,
          "sharingAllowed": true,
          "denialReason": null
        },
        "features": {
          "currency": "PKR",
          "monthlyIncomeEstimate": 400000,
          "monthlyDebtService": 52000,
          "accounts": [
            { "accountType": "salary", "currentBalance": 420000 }
          ]
        }
      }
    ],
    "rollup": {
      "institutionCount": 1,
      "totalBalance": 420000,
      "monthlyIncomeEstimate": 400000,
      "monthlyDebtService": 52000
    }
  },
  "wallet": {
    "institutions": [
      {
        "institutionId": "jazzcash",
        "holderStatus": {
          "accountMatch": true,
          "sharingAllowed": true,
          "denialReason": null
        },
        "features": {
          "wallets": [
            {
              "avgBalance": 25000,
              "avgMonthlyInflow": 80000,
              "avgMonthlyOutflow": 72000
            }
          ]
        }
      },
      {
        "institutionId": "sadapay",
        "holderStatus": {
          "accountMatch": true,
          "sharingAllowed": true,
          "denialReason": null
        },
        "features": {
          "wallets": [
            {
              "avgBalance": 15000,
              "avgMonthlyInflow": 45000,
              "avgMonthlyOutflow": 41000
            }
          ]
        }
      }
    ],
    "rollup": {
      "institutionCount": 2,
      "totalAvgBalance": 40000,
      "totalAvgMonthlyInflow": 125000,
      "totalAvgMonthlyOutflow": 113000
    }
  },
  "bureau": {
    "institutions": [
      {
        "institutionId": "datacheck",
        "holderStatus": {
          "accountMatch": true,
          "sharingAllowed": true,
          "denialReason": null
        },
        "features": {
          "totalOutstanding": 890000,
          "utilizationRatio": 0.38,
          "delinquencies30d": 0
        }
      }
    ],
    "rollup": {
      "institutionCount": 1
    }
  },
  "telco": {
    "institutions": [
      {
        "institutionId": "jazz",
        "holderStatus": {
          "accountMatch": true,
          "sharingAllowed": true,
          "denialReason": null
        },
        "features": {
          "tenureMonths": 36,
          "avgBillPaymentOnTimeRate12m": 0.95
        }
      }
    ],
    "rollup": {
      "institutionCount": 1
    }
  },
  "degraded_domains": []
}
```

| Behavior | Meaning |
|----------|---------|
| `wallet.institutions` length 2 | JazzCash and SadaPay kept separate; sorted by `institutionId` (`jazzcash` before `sadapay`). |
| `wallet.rollup` | Sums `avgBalance` / inflow / outflow across all `features.wallets[]` on all institutions (see `AggregationService.rollup()`). |
| `bureau` / `telco` rollup | With one institution, `{ institutionCount: 1 }`; multiple bureaus would list separately — tradelines are not summed in Platform Core today. |
| Partial failure | One wallet fails, one succeeds → `wallet` still present with one institution; domain not in `degraded_domains`. |
| Total domain failure | All institutions for a domain fail or deny → domain key **omitted**, name listed in `degraded_domains`. |

### Same pattern — home loan, two utilities (Payload A excerpt)

```json
{ "domain": "utility", "institutionId": "lesco" },
{ "domain": "utility", "institutionId": "ssgc" }
```

Aggregated `utility` block (illustrative):

```json
"utility": {
  "institutions": [
    {
      "institutionId": "lesco",
      "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
      "features": {
        "connections": [{ "avgMonthlyBill": 12000, "onTimePaymentRate12m": 0.98 }]
      }
    },
    {
      "institutionId": "ssgc",
      "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
      "features": {
        "connections": [{ "avgMonthlyBill": 8500, "onTimePaymentRate12m": 1.0 }]
      }
    }
  ],
  "rollup": { "institutionCount": 2 }
}
```

Car Loan single-domain aggregation with Chapter 12 passthrough: [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) Step F.

---

# 1. BNPL (`bnpl`)

**Purpose:** Buy Now Pay Later — credit limit and risk segment from banking, wallet, bureau, and telco signal.

**Endpoint:** `POST /v1/scoring/bnpl`

### Required domains (Payload A)

Each domain must appear **≥ once** in `dataHolderConnections`:

| Domain | Typical intent |
|--------|----------------|
| `banking` | Income, balances, DTI, salary credits |
| `wallet` | Spend / float patterns |
| `bureau` | Delinquency, utilization |
| `telco` | Tenure, bill discipline |

### Payload A — full example

No Chapter 12 block.

```json
{
  "customerId": "42101-1234567-1",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "telco", "institutionId": "jazz" }
  ]
}
```

**Multi-institution example (optional):** add `{ "domain": "wallet", "institutionId": "sadapay" }` for a second wallet — see **[Payload F — multi-institution example](#payload-f--aggregateddata-multi-institution-example)** above.

### Payload F — `AggregatedData` keys (after fetch + aggregation)

Envelope fields: `schemaVersion`, `correlationId`, `useCase: "bnpl"`, `fetchedAt`, `subjectContext`, `degraded_domains`.

Domain blocks (when at least one institution succeeds per domain): `banking`, `wallet`, `bureau`, `telco` — each `{ institutions[], rollup? }`. No Chapter 12 passthrough on BNPL.

Inspect via `POST /internal/debug/aggregate` with body `{ "useCase": "bnpl", ...same as Payload A }` when `ENABLE_DEBUG_ROUTES=true`.

### Payload I — example (stub / illustrative)

```json
{
  "correlationId": "…",
  "riskAssessment": {
    "recommendedCreditLimit": 75000,
    "riskSegment": "medium_risk",
    "creditScore": 680,
    "flags": []
  },
  "explanation": "Stub assessment for bnpl.",
  "reason": "stub_golden_mode"
}
```

---

# 2. Car Loan (`car_loan`)

**Purpose:** Auto loan eligibility — repayment capacity, credit file, tax consistency, plus vehicle collateral for LTV.

**Endpoint:** `POST /v1/scoring/car-loan`

### Required domains (Payload A)

| Domain | Typical intent |
|--------|----------------|
| `banking` | Repayment capacity, employment, loans/cards |
| `bureau` | Tradelines, auto history, utilization |
| `fbr` | Declared income / filing status |

### Payload A — full example

Includes **Chapter 12B** `vehicleDetails` (optional in API validation; needed for LTV in AI/rules).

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

**`vehicleDetails` schema**

| Field | Type | Required |
|-------|------|----------|
| `vehiclePrice` | number | yes |
| `make` | string | yes |
| `model` | string | yes |
| `yearOfManufacture` | integer | yes |
| `downPaymentAmount` | number | yes |
| `mileage` | number | no (used vehicles) |

### Payload F — `AggregatedData` keys

Domain blocks: `banking`, `bureau`, `fbr`.

Passthrough from Payload A: **`vehicleDetails`** (unchanged).

### Payload I — examples

**Stub (local):**

```json
{
  "correlationId": "…",
  "riskAssessment": {
    "creditScore": 720,
    "recommendedLoanTenure": "48_months",
    "riskSegment": "low_risk",
    "flags": []
  },
  "explanation": "Stub assessment for car_loan.",
  "reason": "stub_golden_mode"
}
```

**Documented target shape (AI Core / golden fixtures)** — may include `riskBand`, `loanToValueRatio`, `debtBurdenRatio`, `eligible` — see [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) Step I.

---

# 3. Home Loan (`home_loan`)

**Purpose:** Mortgage-style assessment — full credit, tax, utilities, investments, plus property collateral for LTV.

**Endpoint:** `POST /v1/scoring/home-loan`

### Required domains (Payload A)

| Domain | Typical intent |
|--------|----------------|
| `banking` | DTI, savings, FDs, loans |
| `bureau` | Full credit file |
| `fbr` | Income / tax consistency |
| `utility` | Address stability, bill pay |
| `investment` | Assets, dividends |

### Payload A — full example

Includes **Chapter 12C** `propertyDetails`.

```json
{
  "customerId": "42301-1111111-3",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "fbr", "institutionId": "fbr" },
    { "domain": "utility", "institutionId": "lesco" },
    { "domain": "investment", "institutionId": "mcb_asset" }
  ],
  "propertyDetails": {
    "propertyValue": 25000000,
    "propertyType": "house",
    "location": "Lahore",
    "propertyArea": 500,
    "ownershipType": "freehold"
  }
}
```

**`propertyDetails` schema**

| Field | Type | Required |
|-------|------|----------|
| `propertyValue` | number | yes |
| `propertyType` | `"house"` \| `"apartment"` \| `"plot"` | yes |
| `location` | string | yes |
| `propertyArea` | number | yes |
| `ownershipType` | string | yes |

**Multi-institution:** e.g. `{ "domain": "utility", "institutionId": "ssgc" }` in addition to `lesco`.

### Payload F — `AggregatedData` keys

Domain blocks: `banking`, `bureau`, `fbr`, `utility`, `investment`.

Passthrough: **`propertyDetails`**.

### Payload I — example (stub)

```json
{
  "correlationId": "…",
  "riskAssessment": {
    "creditScore": 750,
    "recommendedLoanTenure": "240_months",
    "debtBurdenRatio": 0.35,
    "riskSegment": "low_risk",
    "flags": []
  },
  "explanation": "Stub assessment for home_loan.",
  "reason": "stub_golden_mode"
}
```

---

# 4. SME Lending (`sme_lending`)

**Purpose:** Business credit — cash flow, director credit, tax compliance, merchant and utility signal, plus applicant financial statements.

**Endpoint:** `POST /v1/scoring/sme-lending`

### Required domains (Payload A)

| Domain | Typical intent |
|--------|----------------|
| `banking` | Business / current account cash flow |
| `bureau` | Personal guarantee / director credit |
| `fbr` | Tax compliance, declared turnover |
| `ecommerce` | Merchant sales, payouts |
| `utility` | Premises, bill continuity |

### Payload A — full example

Includes **Chapter 12A** `applicantFinancials`.

```json
{
  "customerId": "42401-2222222-4",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "fbr", "institutionId": "fbr" },
    { "domain": "ecommerce", "institutionId": "daraz_merchant" },
    { "domain": "utility", "institutionId": "ssgc" }
  ],
  "applicantFinancials": {
    "totalAssets": 12000000,
    "currentAssets": 4500000,
    "totalLiabilities": 5200000,
    "currentLiabilities": 2100000,
    "shareholderEquity": 6800000,
    "totalRevenue": 44000000,
    "netProfit": 3200000,
    "operatingCashFlow": 4100000,
    "arAging": {
      "current": 1200000,
      "days30": 180000,
      "days60": 90000,
      "days90Plus": 45000
    },
    "apAging": {
      "current": 800000,
      "days30": 120000,
      "days60": 60000,
      "days90Plus": 30000
    }
  }
}
```

**`applicantFinancials` schema**

| Field | Type |
|-------|------|
| `totalAssets`, `currentAssets`, `totalLiabilities`, `currentLiabilities`, `shareholderEquity` | number |
| `totalRevenue`, `netProfit`, `operatingCashFlow` | number |
| `arAging`, `apAging` | `{ current, days30, days60, days90Plus }` (numbers) |

Use business subject IDs (e.g. `NTN-…`) when applicable; aggregation sets `subjectContext.subjectType` to `business` when `customerId` starts with `NTN-`.

### Payload F — `AggregatedData` keys

Domain blocks: `banking`, `bureau`, `fbr`, `ecommerce`, `utility`.

Passthrough: **`applicantFinancials`**.

### Payload I — example (stub)

```json
{
  "correlationId": "…",
  "riskAssessment": {
    "smeCreditScore": 710,
    "businessHealthScore": 85,
    "riskSegment": "low_risk",
    "flags": []
  },
  "explanation": "Stub assessment for sme_lending.",
  "reason": "stub_golden_mode"
}
```

---

## Internal payloads (reference — not sent by partners)

Partners do **not** construct these; documented for integrators debugging the full stack.

### Payload B — `ConnectorFetchRequest` (one per connection)

```json
{
  "correlationId": "<uuid>",
  "customerId": "<string>",
  "domain": "<DataDomainKey>",
  "institutionId": "<string>",
  "useCase": "bnpl | car_loan | home_loan | sme_lending"
}
```

Optional: `lookbackDays`.

### Payload C — `HolderFetchRequest` (connector → holder)

```json
{
  "correlationId": "<uuid>",
  "customerId": "<string>",
  "useCase": "<UseCaseKey>"
}
```

(`domain` / `institutionId` are used only for routing inside the connector.)

### Payload D — `HolderFetchResponse`

```json
{
  "holderStatus": {
    "accountMatch": true,
    "sharingAllowed": true,
    "denialReason": null
  },
  "features": { }
}
```

Domain-specific `features` shapes: [`PARTNER_PAYLOAD_SPEC.md`](./PARTNER_PAYLOAD_SPEC.md) §4.

### Payload E — `NormalizedFragment`

`HolderFetchResponse` plus envelope:

```json
{
  "schemaVersion": 1,
  "domain": "<DataDomainKey>",
  "institutionId": "<string>",
  "fetchedAt": "<ISO-8601>",
  "holderStatus": { },
  "features": { }
}
```

### Payload G — AI Core request

```json
{
  "correlationId": "<uuid>",
  "use_case": "<UseCaseKey>",
  "aggregatedData": { }
}
```

`aggregatedData` matches Payload F (`AggregatedData`). Details: [`AGGREGATED_DATA_TO_AI_CORE.md`](./AGGREGATED_DATA_TO_AI_CORE.md).

---

## Quick comparison

| Service | Route | Required domains | Chapter 12 in Payload A | Passthrough in Payload F |
|---------|-------|------------------|-------------------------|---------------------------|
| BNPL | `/v1/scoring/bnpl` | banking, wallet, bureau, telco | — | — |
| Car Loan | `/v1/scoring/car-loan` | banking, bureau, fbr | `vehicleDetails` | `vehicleDetails` |
| Home Loan | `/v1/scoring/home-loan` | banking, bureau, fbr, utility, investment | `propertyDetails` | `propertyDetails` |
| SME Lending | `/v1/scoring/sme-lending` | banking, bureau, fbr, ecommerce, utility | `applicantFinancials` | `applicantFinancials` |

---

## Swagger

| Payload | Where to try it |
|---------|-----------------|
| Step 0, A, I | Platform Core `http://localhost:3000/docs` — `Auth`, `Scoring` |
| F (`AggregatedData`) | Platform Core — `Debug` → `POST /internal/debug/aggregate` (`ENABLE_DEBUG_ROUTES=true`) |
| B, E | Connector Stubs `http://localhost:8080/docs` — `Connector` |
| C | Export `POST /api/export` | Provider `http://localhost:3001/docs` (etc.) — `Export` tag |
| D/E | Export JSON → `NormalizedFragment` | Connector `http://localhost:8080/docs` — `Connector` |

See [`SWAGGER_UI_REFERENCE.md`](./SWAGGER_UI_REFERENCE.md).

---

## Related docs

- [`PAYLOAD_FLOW.md`](./PAYLOAD_FLOW.md) — one Car Loan request, JSON at every hop
- [`PARTNER_PAYLOAD_SPEC.md`](./PARTNER_PAYLOAD_SPEC.md) — layers A–D and domain `features` catalogs
- [`PROVIDER_PAYLOAD_ALIGNMENT.md`](./PROVIDER_PAYLOAD_ALIGNMENT.md) — fixture vs implementation alignment
