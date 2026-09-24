# Aggregated data → AI Core (payload contract)

**Audience:** Platform Core `AggregationService`, AI Core rules/ML, fixture authors.  
**Upstream:** [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) (what provider DB columns to pull per use case).  
**Domain keys:** [packages/use-case-config/use_case_config.json](../packages/use-case-config/use_case_config.json).  
**HTTP:** SRS §7.3 — `POST /internal/score` with `use_case` + `aggregatedData` (camelCase).

---

## 1. Pipeline

```text
dataHolderConnections[]  (per { domain, institutionId })
        │
        ▼
POST /v1/fetch  (one call per pair)
        │
        ▼
Normalized fragment  (§PARTNER_PAYLOAD_SPEC §2.C — schemaVersion, domain, institutionId, holderStatus, features)
        │
        ▼
AggregationService  (group by domain, merge multi-institution, optional rollups, trim by use case)
        │
        ▼
aggregatedData  →  AI Core /internal/score
```

Connectors/stubs **project provider DB rows** (mapping doc) into each fragment’s **`features`** object. Platform Core **never** sends raw SQL tables to AI Core.

---

## 2. Envelope (every use case)

```json
{
  "schemaVersion": 1,
  "correlationId": "uuid",
  "useCase": "bnpl | car_loan | home_loan | sme_lending",
  "fetchedAt": "ISO-8601",
  "subjectContext": {
    "customerId": "string",
    "subjectType": "individual | business"
  },
  "degraded_domains": []
}
```

Plus **one key per domain** in `USE_CASE_CONFIG[useCase].domains` when at least one institution returned **`sharingAllowed: true`** for that domain. If **every** institution call for a domain fails (timeout, error, `sharingAllowed: false`), list the domain in **`degraded_domains`** and **omit** the domain key (rules treat missing + degraded as “no signal”).

---

## 3. Domain block shape (multi-institution standard)

**All domains** use the same aggregate wrapper so multiple `{ domain, institutionId }` rows compose predictably:

```json
"wallet": {
  "institutions": [
    {
      "institutionId": "jazzcash",
      "holderStatus": {
        "accountMatch": true,
        "sharingAllowed": true,
        "denialReason": null
      },
      "features": { }
    },
    {
      "institutionId": "sadapay",
      "holderStatus": { "accountMatch": true, "sharingAllowed": true, "denialReason": null },
      "features": { }
    }
  ],
  "rollup": {
    "institutionCount": 2,
    "totalAvgBalance": 0,
    "totalAvgMonthlyInflow": 0,
    "totalAvgMonthlyOutflow": 0
  }
}
```

| Rule | Behavior |
|------|----------|
| **One institution** | `institutions` length 1; `rollup` optional (may mirror that institution’s totals). |
| **Same domain, N institutions** | Append one `institutions[]` entry per successful fetch; **do not** merge DB rows across institutions inside the connector. |
| **Duplicate institutionId** | Deduped at gateway (§4.3.1); only one entry in `institutions[]`. |
| **Partial success** | Include successful institutions; if ≥1 succeeds, domain is **not** in `degraded_domains`. |
| **Rollups** | Computed in Platform Core (numeric sums / weighted averages documented per domain below). |
| **Cache hash** | Full `aggregatedData` including all `institutionId` values and order-stable `institutions[]` sorting (e.g. by `institutionId` asc). |

---

## 4. Rollup rules by domain

| Domain | Rollup strategy |
|--------|-----------------|
| **banking** | Sum `currentBalance`, `monthlyDebtService`; sum inflows/outflows; **concat** `accounts[]`, `cards[]`, `loans[]` with optional `institutionId` on each row for traceability. |
| **wallet** | Sum wallet-level averages and balances across institutions; concat `wallets[]` per institution. |
| **bureau** | Usually one bureau. If multiple: **do not** sum tradelines — keep separate `institutions[]` entries; optional `rollup.primaryInstitutionId` for rules. |
| **telco** | Per-line institutions; rollup `maxTenureMonths`, `avgBillPaymentOnTimeRate12m` if multiple. |
| **utility** | Concat `connections[]`; rollup avg on-time rate and avg bill. |
| **investment** | Sum `totalPortfolioValue`, `dividendIncome12m`. |
| **fbr** | One taxpayer view per institution; SME may align NTN — prefer single institution; if multiple, list separately. |
| **ecommerce** | Sum GMV/order counts for merchant platforms; concat platform-level stats per institution. |

---

## 5. DB mapping → `features` (by domain)

Columns in [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) are **normalized** into `features` (not copied as table names). Subset per use case (§5 of PARTNER_PAYLOAD_SPEC).

### 5.1 `banking` (Commercial Bank Provider)

| Mapping tables / columns | `features` field |
|--------------------------|------------------|
| `customers.*` (car/home) | `customerProfile`: employment, declared income, marital status |
| `businesses.*` (SME) | `businessProfile`: turnover, incorporation, industry, legal structure |
| `accounts.opened_date`, `status` | `accounts[].openedDate`, `accounts[].status` |
| `account_daily_balance.end_of_day_balance` | `accounts[].currentBalance`, `rollup.totalBalance` |
| `transactions.*` | Derived: `avgMonthlyInflow`, `avgMonthlyOutflow`, `salaryDetected` |
| `cards.*` | `cards[]`: outstanding, limit, minimumDue, dueDate, status |
| `loans.*` | `loans[]`: outstanding, installment, status, loanType |
| `fixed_deposits.*` | `fixedDeposits[]`: principal, maturity, interestRate |

### 5.2 `wallet`

| Mapping | `features` |
|---------|------------|
| `wallet_customers`, `wallets` | `wallets[]`: type, status, currency, kycLevel |
| `wallet_transactions.*` | Derived averages, `merchantSpendShare`, `p2pShare` |
| `wallet_merchants` | `distinctMerchantCount` (optional) |

### 5.3 `bureau`

| Mapping | `features` |
|---------|------------|
| `credit_accounts.*` | Tradeline aggregates → `totalOutstanding`, `utilizationRatio`, `openTradelines` |
| `repayment_history.*` | `delinquencies30d`, `delinquencies90d`, `maxDaysPastDue` |
| `credit_inquiries.*` | `inquiriesLast90d` |
| `defaults.*` | `activeDefaults`, `defaultStatus` |

### 5.4 `telco`

| Mapping | `features` |
|---------|------------|
| `subscribers.*` | `tenureMonths`, `subscriberStatus` |
| `recharge_history.*` | `avgRechargeAmount`, `rechargeCount90d` |
| `monthly_postpaid_bills.*` | `avgMonthlyBill`, `billPaymentOnTimeRate12m`, `outstandingAmount` |

### 5.5 `utility`

| Mapping | `features` |
|---------|------------|
| `monthly_bills.*`, `bill_payments.*` | `connections[]`: avg bill, arrears, on-time rate, tenure |

### 5.6 `investment`

| Mapping | `features` |
|---------|------------|
| `investment_holdings.market_value` | `totalPortfolioValue` |
| `dividend_payments.dividend_amount` | `dividendIncome12m` |

### 5.7 `fbr`

| Mapping | `features` |
|---------|------------|
| `taxpayers`, `business_registrations`, `sales_tax_profiles` (SME) | `taxpayerType`, `filingStatus`, GST/turnover bands |
| `tax_returns.*` | `declaredAnnualIncome`, `taxableIncome`, `taxPaid`, `lastReturnPeriod` |

### 5.8 `ecommerce` (SME)

| Mapping | `features` |
|---------|------------|
| `merchants`, `orders`, `refunds`, `payments` | `ordersLast90d`, `gmvLast90d`, `refundRate`, `paymentSuccessRate` |

### 5.9 SME applicant documents (non-DB)

Not from connector fetch. When the partner supplies them (future field or separate upload), attach under:

```json
"applicantFinancials": {
  "totalAssets": 0,
  "currentAssets": 0,
  "totalLiabilities": 0,
  "currentLiabilities": 0,
  "shareholderEquity": 0,
  "totalRevenue": 0,
  "netProfit": 0,
  "operatingCashFlow": 0,
  "arAging": { "current": 0, "days30": 0, "days60": 0, "days90Plus": 0 },
  "apAging": { "current": 0, "days30": 0, "days60": 0, "days90Plus": 0 }
}
```

Omit key if not provided (v1 stubs may leave absent).

---

## 6. Golden fixtures

Full **`POST /internal/score`** bodies (illustrative, mapping-aligned):

| File | Use case | Notes |
|------|----------|--------|
| [packages/fixtures/aggregated/bnpl_golden.json](../packages/fixtures/aggregated/bnpl_golden.json) | BNPL | 2 wallets + 1 bank + bureau + telco |
| [packages/fixtures/aggregated/car_loan_golden.json](../packages/fixtures/aggregated/car_loan_golden.json) | Car loan | banking + bureau + fbr |
| [packages/fixtures/aggregated/home_loan_golden.json](../packages/fixtures/aggregated/home_loan_golden.json) | Home loan | 5 domains |
| [packages/fixtures/aggregated/sme_lending_golden.json](../packages/fixtures/aggregated/sme_lending_golden.json) | SME | business banking + fbr + ecommerce + utility + bureau |

---

## 7. Related docs

- [PARTNER_PAYLOAD_SPEC.md](./PARTNER_PAYLOAD_SPEC.md) — fragment + feature schemas  
- [srs.md](./srs.md) §4.3, §7.3  
- [provider_db_diagrams.md](./provider_db_diagrams.md) — source table shapes  
