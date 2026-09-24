# Partner & Aggregated Payload Specification (Pre–Platform Core)

**Status:** Planning draft for NestJS `ConnectorsModule` + `AggregationService`  
**Authority:** Implements fetch/normalize shapes for [SRS v1.8](./srs.md) §4.1, §4.3.1, §8  
**Config:** Domain lists per use case → [packages/use-case-config/use_case_config.json](../packages/use-case-config/use_case_config.json)

---

## 1. Where we are now

| Done | Not started / optional |
|------|------------------------|
| SRS v1.8 (connection list, connector stub API, holderStatus, Redis, AI Core contract) | Real **`apps/ai-core`** container (stub on platform-core for PoC) |
| Shared `USE_CASE_CONFIG`, `connector-contracts`, `export-to-features` | JSON Schema validation for all normalized payloads |
| **`apps/platform-core`**, **`apps/connector-stubs`**, **Gallios `apps/*-service`**, dual Compose stack | Production partner registry beyond env JWT |
| [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md), [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) | |

**This document** defines what to **request from partners**, what each **connector returns (normalized)**, and how **`aggregatedData`** is assembled **per use case** — so Platform Core can be built against stable contracts.

---

## 2. Three payload layers

```
┌─────────────────────────────────────────────────────────────────┐
│ A. Public scoring request (partner → Platform Core) §7.1       │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│ B. Connector stub API request (Platform Core → stub service) §4.3.1 │
│    POST /v1/fetch — one call per dataHolderConnections[] entry        │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│ C. Normalized domain fragment (holder API → connector-stubs)      │
│    Same shape for PoC holder APIs and production holder adapters │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│ D. aggregatedData (Platform Core → AI Core) §7.3                │
│    Merge of all domain fragments + metadata                     │
└─────────────────────────────────────────────────────────────────┘
```

### A. Public scoring request (SRS §7.1)

Partner supplies **`customerId`** and **`dataHolderConnections`** — which holders to call. Gallios does not take a consent token; the connector/holder returns consent or sharing failures in **`holderStatus`**.

```json
{
  "customerId": "PK-CNIC-or-platform-subject-id",
  "dataHolderConnections": [
    { "domain": "banking", "institutionId": "hbl" },
    { "domain": "wallet", "institutionId": "jazzcash" },
    { "domain": "wallet", "institutionId": "sadapay" },
    { "domain": "bureau", "institutionId": "datacheck" },
    { "domain": "telco", "institutionId": "jazz" }
  ]
}
```

**BNPL:** all four domains in `USE_CASE_CONFIG` (`banking`, `wallet`, `bureau`, `telco`) must appear at least once in `dataHolderConnections`. The partner already holds user consents off-platform; Gallios does not prompt the end user.

Optional later: `subjectIdType`, `loanAmount`, `tenureMonths`.

### B. Connector stub API (`POST {CONNECTOR_STUB_BASE_URL}/v1/fetch`)

| Field | Type | Purpose |
|-------|------|---------|
| `correlationId` | string | Tracing |
| `customerId` | string | Primary subject ID at the holder |
| `domain` | string | §4.1 config key |
| `institutionId` | string | e.g. `hbl`, `jazzcash` — connector resolves holder base URL from internal registry |
| `useCase` | enum | `bnpl` \| `car_loan` \| `home_loan` \| `sme_lending` |
| `lookbackDays` | number | Optional window; default per use case (§4) |

**No `consentToken` on this request.**

**connector-stubs** looks up `(domain, institutionId)` in [institution-registry.json](../infra/docker/institution-registry.json), then **`POST {baseUrl}/api/export`** with `x-api-key`. The connector maps export JSON to `holderStatus` + `features` in a **normalized fragment** (§2.C). Missing registry entry → **404** for that fetch.

### C. Normalized domain fragment (connector output)

Every fragment **must** include:

```json
{
  "schemaVersion": 1,
  "domain": "banking",
  "institutionId": "hbl",
  "fetchedAt": "2026-08-02T12:00:00Z",
  "holderStatus": {
    "accountMatch": true,
    "sharingAllowed": true,
    "denialReason": null
  },
  "features": {}
}
```

- If `accountMatch === false` or `sharingAllowed === false`, set `features` to `{}` and let aggregation mark domain degraded if **all** institution calls for that domain fail.
- **`denialReason`** when `sharingAllowed === false`: e.g. `consent_failed`, `sharing_denied`, `account_not_found`, `holder_error` (opaque string for logs/rules; PoC uses seed-driven holder rows).
- **`features`** holds domain-specific fields below (stable for rules/ML/cache).

### D. `aggregatedData` envelope (to AI Core)

Only include keys for domains **attempted** this request with at least one successful institution. **Multi-institution:** every domain uses `institutions[]` (+ optional `rollup`) — see [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md).

```json
{
  "schemaVersion": 1,
  "correlationId": "uuid",
  "useCase": "bnpl",
  "fetchedAt": "2026-08-02T12:00:05Z",
  "subjectContext": { "customerId": "…", "subjectType": "individual" },
  "banking": {
    "institutions": [{ "institutionId": "hbl", "holderStatus": {}, "features": {} }],
    "rollup": {}
  },
  "wallet": {
    "institutions": [
      { "institutionId": "jazzcash", "holderStatus": {}, "features": {} },
      { "institutionId": "sadapay", "holderStatus": {}, "features": {} }
    ],
    "rollup": { "totalAvgBalance": 0 }
  },
  "degraded_domains": []
}
```

---

## 3. Use-case fetch profiles

What each use case **needs from partners** (why those domains are in config). Use this to scope holder DB seeds and validate live integrations.

Domain lists match [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) and `packages/use-case-config/use_case_config.json`.

### 3.1 BNPL (`bnpl`)

**Domains:** `banking`, `wallet`, `bureau`, `telco`  
**Latency:** Highest — minimize fields; prefer precomputed aggregates where possible.

| Domain | Primary scoring intent | Partner role |
|--------|------------------------|--------------|
| banking | Income proxy, balance, DTI, salary credits | Off-platform consent; `{ domain, institutionId }` for user’s bank |
| wallet | Spend velocity, P2P/merchant patterns, float | Off-platform consent; institution id per wallet app |
| bureau | Delinquency, utilization, thin file | Off-platform consent; bureau holder id they integrate |
| telco | Tenure, recharge / postpaid bill discipline | Off-platform consent; telco holder id |

**Rules emphasis (SRS §8):** light DTI, delinquency flag.  
**Outputs:** `recommendedCreditLimit`, `riskSegment`.  
**Provider tables:** mapping §1 (Commercial Bank, Digital Wallet, Credit Bureau, Telco).

### 3.2 Car loan (`car_loan`)

**Domains:** `banking`, `bureau`, `fbr`

| Domain | Primary scoring intent | Partner role |
|--------|------------------------|--------------|
| banking | Repayment capacity, salary / employment, loans & cards | Off-platform consent; institution id |
| bureau | Tradelines, auto-loan history, utilization | Off-platform consent; bureau holder id |
| fbr | Declared income / filing status | Off-platform consent; FBR holder id |

**Rules emphasis:** stricter DTI, utilization ceiling.  
**Outputs:** `creditScore`, `recommendedLoanTenure`.  
**Provider tables:** mapping §2 (Commercial Bank, Credit Bureau, FBR).

### 3.3 Home loan (`home_loan`)

**Domains:** `banking`, `bureau`, `fbr`, `utility`, `investment`

| Domain | Primary scoring intent |
|--------|------------------------|
| banking | DTI, employment credits, savings, FDs, loans |
| bureau | Full credit file |
| fbr | Income/tax consistency (personal) |
| utility | Address stability, bill pay |
| investment | Assets, dividends |

**Rules emphasis:** strictest DTI + employment stability.  
**Outputs:** `debtBurdenRatio`, full `explainableDecisionFactors`.  
**Provider tables:** mapping §3 (Commercial Bank, Credit Bureau, FBR, Utility, Investment).

### 3.4 SME lending (`sme_lending`)

**Domains:** `banking`, `bureau`, `fbr`, `ecommerce`, `utility`

| Domain | Primary scoring intent |
|--------|------------------------|
| banking | Business/current account cash flow |
| bureau | Personal guarantee / director credit |
| fbr | Tax compliance, declared turnover |
| ecommerce | Merchant sales, platform payouts |
| utility | Business premises, bill continuity |

**Rules emphasis:** revenue volatility, FBR/tax flags.  
**Outputs:** `smeCreditScore`, `businessHealthScore`.  
**Provider tables:** mapping §4 (Commercial Bank, FBR, E-Commerce, Credit Bureau, Utility).

---

## 4. Domain `features` schemas (normalized)

Implement as TypeScript types + JSON Schema under `packages/connector-contracts` (recommended). Fields marked **(R)** are priority for rules; **(M)** for ML; **(O)** optional v1 stub.

### 4.1 `banking`

```json
{
  "features": {
    "currency": "PKR",
    "accounts": [
      {
        "accountType": "current | savings | salary",
        "avgMonthlyInflow": 0,
        "avgMonthlyOutflow": 0,
        "currentBalance": 0,
        "monthsOfHistory": 0
      }
    ],
    "salaryDetected": true,
    "monthlyDebtService": 0,
    "monthlyIncomeEstimate": 0
  }
}
```

| Use case | Extra focus |
|----------|-------------|
| BNPL | `(R)` balance + short lookback (90d), spend vs inflow |
| Car / home | `(R)` DTI inputs, `(M)` 12m history |
| SME | `(R)` business account separation, `(M)` vendor payment patterns |

**Lookback default:** BNPL 90d; others 365d.

### 4.2 `wallet`

```json
{
  "features": {
    "currency": "PKR",
    "wallets": [
      {
        "walletType": "consumer | merchant",
        "avgMonthlyInflow": 0,
        "avgMonthlyOutflow": 0,
        "avgBalance": 0,
        "merchantSpendShare": 0,
        "p2pShare": 0,
        "monthsOfHistory": 0
      }
    ]
  }
}
```

**Merge (multi-institution):** always `aggregatedData.{domain}.institutions[]` — one element per successful `{ domain, institutionId }` fetch; Platform Core computes `rollup` where applicable (§4.2 wallet sums; banking sums — full rules in [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md)).

### 4.3 `bureau`

```json
{
  "features": {
    "reportDate": "2026-01-01",
    "score": null,
    "totalOutstanding": 0,
    "utilizationRatio": 0,
    "delinquencies30d": 0,
    "delinquencies90d": 0,
    "openTradelines": 0,
    "inquiriesLast90d": 0,
    "thinFile": false
  }
}
```

**(R)** for all use cases that include bureau. BNPL: `(R)` delinquency + utilization.

### 4.4 `ecommerce`

```json
{
  "features": {
    "platformId": "string",
    "ordersLast90d": 0,
    "ordersLast365d": 0,
    "gmvLast90d": 0,
    "refundRate": 0,
    "avgOrderValue": 0,
    "topCategories": ["electronics"],
    "merchantTier": "standard | preferred"
  }
}
```

SME: `(M)` order velocity and GMV. (E-commerce is **SME-only** in `USE_CASE_CONFIG`.)

### 4.5 `utility`

```json
{
  "features": {
    "connections": [
      {
        "utilityType": "electric | gas | water",
        "paymentOnTimeRate12m": 0,
        "avgMonthlyBill": 0,
        "tenureMonths": 0,
        "addressHash": "optional-stable-hash"
      }
    ]
  }
}
```

Home / SME: `(R)` payment on-time rate; `(M)` tenure.

### 4.6 `telco`

```json
{
  "features": {
    "lineType": "prepaid | postpaid",
    "tenureMonths": 0,
    "avgMonthlySpend": 0,
    "billPaymentOnTimeRate12m": 0,
    "simChangeLast90d": false
  }
}
```

Car / home: `(M)` tenure + bill pay. BNPL: `(R)` tenure + postpaid bill discipline.

### 4.7 `investment`

```json
{
  "features": {
    "totalPortfolioValue": 0,
    "monthlyContributionAvg": 0,
    "volatilityBand": "low | medium | high",
    "liquidAssetsShare": 0
  }
}
```

Car / home: `(M)` buffer / secondary income signal.

### 4.8 `fbr`

```json
{
  "features": {
    "taxpayerType": "individual | aop | company",
    "ntn": "masked-or-tokenized",
    "filingStatus": "compliant | non_compliant | unknown",
    "lastReturnPeriod": "2025-06",
    "declaredAnnualIncome": null,
    "turnoverBand": "optional-for-sme"
  }
}
```

SME: `(R)` filing status + turnover band. Home (personal): `(O)` income consistency.

---

## 5. Per–use-case fetch matrix (what to pull)

✓ = include in normalized `features` for that use case (stub + live).  
— = domain not in config for that use case.

| Feature group | BNPL | Car loan | Home loan | SME |
|---------------|------|----------|-----------|-----|
| Banking balances / flows | ✓ | ✓ | ✓ | ✓ |
| Wallet spend / balance | ✓ | — | — | — |
| Bureau tradelines / delinq | ✓ | ✓ | ✓ | ✓ |
| E-commerce orders / GMV | — | — | — | ✓ |
| Utility payment history | — | — | ✓ | ✓ |
| Telco tenure / bills | ✓ | — | — | — |
| Investment portfolio summary | — | — | ✓ | — |
| FBR filing / turnover | — | ✓ | ✓ | ✓ |

Platform Core **does not** fetch domains outside `USE_CASE_CONFIG`. Connectors may return superset fields; **aggregation strips** unused keys per `useCase` profile (optional v1: return full domain blob for simpler stubs).

---

## 6. Partner connection list and connector routing (no public endpoints)

Gallios **does not** accept partner-supplied bank URLs or consent tokens on the scoring API. **`USE_CASE_CONFIG`** only lists **domain types** per use case.

**Partner responsibilities:**

1. UX + legal: collect and store user consents off-platform.
2. API: send **`customerId`** and **`dataHolderConnections`** as `{ domain, institutionId }[]` covering **every** domain required for that use case (see §3).
3. Only include institutions the user authorized (Gallios will still call them; holder may return `consent_failed`).

**Platform Core responsibilities:**

1. Validate connection list vs use case (§4.3.1 SRS) — **400** if a required domain is missing.
2. For each pair, **`POST {CONNECTOR_STUB_BASE_URL}/v1/fetch`** with `customerId`, `domain`, `institutionId`, `useCase` (no consent field).
3. Merge normalized fragments → `aggregatedData`; treat holder denials as **`degraded_domains`**, not HTTP 403.

**Example institutionId labels** (registry + routing keys): `hbl`, `jazzcash`, `datacheck`, …

---

## 7. Holder / provider data layout (PoC)

Institution data is **not** static JSON in the repo. Each institution has:

1. **Postgres database** — `{provider_id_lower}_db` (e.g. `bank001_db`); schema via TypeORM in **`libs/provider-common`** ([DATABASE.md](./DATABASE.md)).
2. **Seeds** — `SEED_ON_STARTUP=true` in Compose and/or [mock/](../mock/) bulk load scripts.
3. **Running API** — Gallios **`apps/*-service`** container (`POST /api/export`, env `PROVIDER_ID`, `DB_NAME`, `API_KEY`).
4. **Registry entry** — `infra/docker/institution-registry.json` maps `"domain:institutionId"` → `baseUrl`, `apiKey`, `exportPath`.

**Onboarding:** [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) §4. **No `default.json` fallback** — missing registry entry or unknown customer → failed fetch / export 404.

**Test goldens (aggregated output only):**

```
packages/fixtures/aggregated/
  bnpl_golden.json          # E2E / stub AI — expected merged payload
```

---

## 8. Implementation order (Platform Core)

1. **`ConnectorFetchContext` + port** — §2.B  
2. **JSON Schema per domain** — §4 (validate stub output in CI)  
3. **`AggregationService` merge rules** — §2.D, wallet multi-institution §4.2  
4. **Use-case profile trimmer** — §5 optional  
5. **One golden path per use case** — seeded holder DBs + connection list → expected `aggregatedData` hash (see `packages/fixtures/aggregated/`)
6. **Then** Redis + AI Core client (already specified in SRS)

---

## 9. Open product decisions (block full live APIs, not stubs)

- Canonical **primary subject ID** format per domain (CNIC vs MSISDN vs FBR NTN).
- SME: **businessId** vs personal `customerId` for FBR/banking connections.
- When live adapters ship: whether routing moves to env/config inside the stub service only (still no URLs on public scoring API).

---

## 10. Related docs

- [srs.md](./srs.md) — requirements & flow  
- [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) — provider tables/columns per use case  
- [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md) — merge rules + golden `/internal/score` bodies  
- [provider_db_diagrams.md](./provider_db_diagrams.md) — eight provider ERDs  
- [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md) — Postgres + Docker per institution  
- [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md) — build spec  
- [IMPLEMENTATION_BLUEPRINT.md](./IMPLEMENTATION_BLUEPRINT.md) — repo & holder architecture  
