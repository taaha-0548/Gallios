# providers.md vs. Current Backend — Payload Alignment Review

This document treats `docs/providers.md`'s per-provider database schema, exposed attributes, and
derived-variable formulas as **the real payload each institution's Open Finance API would return**,
and checks it against what **Gallios `POST /api/export`** → **`@gallio/export-to-features`** → `apps/platform-core` actually produce and consume
today (per `packages/connector-contracts`, `AggregationService`, and
`packages/fixtures/aggregated/*_golden.json`).

We are **not** worrying about the stub/database layer here — this is purely a payload-shape and
contract-alignment review, plus a research pass on what the payload looks like at each hop of the
pipeline.

---

## 0. Headline finding: there is no canonical wire-format spec

`docs/providers.md`'s table of contents lists:

```
13. Aggregation Engine
14. AI Feature Catalog
15. Mock Data Specification
16. API Contracts
17. Appendix
```

None of these chapters exist in the document body — it stops at **Chapter 12C** (line 5704). This
means:

- There is no written definition anywhere of the actual JSON wire format an institution's Open
  Finance API should return.
- `HolderFetchResponse.features` in `packages/connector-contracts/src/index.ts` is typed as
  `Record<string, unknown>` — zero compile-time structure.
- The only documentation of what `features` should contain is four hand-authored golden fixtures
  (`packages/fixtures/aggregated/*_golden.json`).

Everything below reverse-engineers the "real" payload from each provider's **§X.3 Database Schema**
+ **§X.6 Exposed Attributes** + **§X.7 Derived Variables** + **§X.9 Data Lineage** tables instead of
reading it off a written contract.

---

## 1. The 9-hop request/response pipeline

| # | Hop | Payload type | Transport |
|---|-----|-------------|-----------|
| 1 | Fintech → Platform Core | `ScoringRequestDto` | `POST /v1/scoring/{useCase}` |
| 2 | Platform Core → Connector Stubs | `ConnectorFetchRequest` | `POST /v1/fetch` |
| 3 | Connector Stubs → Data Holder API | `HolderFetchRequest` | `POST /v1/open-finance/fetch` |
| 4 | Data Holder API → Connector Stubs | `HolderFetchResponse { holderStatus, features }` | HTTP 200 body — **the hop providers.md's schemas should determine the shape of** |
| 5 | Connector Stubs → Platform Core | `NormalizedFragment` | HTTP 200 body |
| 6 | Platform Core (internal) | `AggregatedData` | `AggregationService.aggregate()` |
| 7 | Platform Core → AI Core | `{ correlationId, use_case, aggregatedData }` | `POST /internal/score` |
| 8 | AI Core → Platform Core | `{ riskAssessment, explanation, reason }` | HTTP 200 body |
| 9 | Platform Core → Fintech | `PublicScoreResponse` | HTTP 201 body |

Only hop 4 (`features: Record<string, unknown>`) is domain-specific and institution-owned — every
other hop is a fixed platform envelope. It's the one payload providers.md's schemas should be
determining the shape of, and it's the one with zero type safety in the current contracts package.

---

## 2. Domain-by-domain field alignment

For each domain: current implemented field (from the golden fixtures / `AggregationService.rollup()`)
→ the providers.md derived variable or exposed attribute it corresponds to → whether it's an exact
match, a partial/approximate match, or has no basis in the spec at all ("invented").

**Coverage ratio** = documented derived variables with *any* implemented counterpart (exact or
partial), out of the total the chapter defines. This is a judgment call based on formula intent, not
literal field-name matching — the per-domain tables below show the reasoning.

### 2.1 Commercial Bank — 3 / 35 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `monthlyIncomeEstimate` | Average Monthly Income | ✅ Match | `SUM(salary credits) / months` — matches exactly |
| `accounts[].avgMonthlyOutflow` | Average Monthly Expense | 🟡 Partial | Doc defines this at customer level; impl computes it per-account |
| `monthlyDebtService` | Monthly Debt Obligation | ✅ Match | `SUM(monthly_installment)` across loans |
| `accounts[].currentBalance` | (raw) End of Day Balance | 🟡 Partial | Raw latest balance only — the real derived var "Average Daily/Monthly Balance" is unimplemented |
| `salaryDetected` | — no equivalent | 🔴 Invented | Boolean shortcut with no formula anywhere in Ch.4 |
| `cards[] / loans[] / fixedDeposits[]` | raw Exposed Attributes | ✅ Match | Straight pass-through, as §4.6 intends |

**Not implemented at all:** Income/Revenue Stability, Savings Rate, Expense Ratio, Income/Expense
Growth Rate, Deposit-to-Income Ratio, Salary Regularity, Employer Stability, Credit Utilization, Cash
Buffer (Months), Transaction Frequency, Merchant Diversity/Concentration/Category Distribution,
Utility Payment Consistency, ATM Withdrawal Ratio, Digital Payment Ratio, Wallet Dependency Ratio,
Loan Repayment Ratio, Average Repayment Delay — plus the **entire Business-Customer variable set**
(Revenue Stability, Net Business Cash Flow, Revenue Growth Rate, Deposit-to-Turnover Ratio, Business
Revenue Regularity).

### 2.2 Credit Bureau — 5 / 20 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `totalOutstanding` | Total Outstanding Debt | ✅ Match | |
| `utilizationRatio` | Credit Utilization Ratio | 🟡 Partial | Doc scopes this to Credit Card accounts only; impl reads as one blended ratio across all accounts |
| `maxDaysPastDue` | Maximum Days Past Due | ✅ Match | |
| `openTradelines` | Number of Active Credit Accounts | ✅ Match | |
| `activeDefaults` | Default Count | 🟡 Partial | Doc's Default Count is `COUNT(defaults)` unfiltered — "active" isn't a doc concept (defaults have Open/Settled/Written Off status instead) |
| `delinquencies30d` / `delinquencies90d` | closest: Delinquency Rate | 🔴 Invented | Doc defines one ratio (`days_past_due>0 / all`), not day-bucketed counts |
| `inquiriesLast90d` | Hard Inquiry Count (6mo / 12mo) | 🔴 Invented | Doc only defines 180-day and 365-day windows — 90 days doesn't appear |
| `score` | — no equivalent | 🔴 Invented | A raw numeric bureau score (e.g. 612) has no table or derived variable anywhere in Ch.5 |
| `thinFile` | — no equivalent | 🔴 Invented | |
| `borrowerContext` (e.g. `'director_guarantee'`) | — no equivalent | 🔴 Invented | |

**Not implemented at all:** Secured Loan Ratio, Average Loan Size, Average Interest Rate, On-Time
Payment Ratio, Total Default Amount, Recovery Ratio, Credit History Length, Average Credit Age, Active
Institution Count, Loan Mix Diversity, Written-Off Loan Ratio, Number of Closed Credit Accounts.

### 2.3 Digital Wallet — 4 / 15 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `wallets[].avgMonthlyInflow` | Average Monthly Wallet Income | ✅ Match | |
| `wallets[].avgMonthlyOutflow` | Average Monthly Wallet Spend | ✅ Match | |
| `wallets[].avgBalance` | — not computable | 🔴 Invented | The wallet schema has **no balance-snapshot table** (unlike banking's `account_daily_balance`) — Ch.6 never defines a wallet balance concept at all |
| `wallets[].merchantSpendShare` | Merchant Payment Ratio | ✅ Match | |
| `wallets[].p2pShare` | P2P Transfer Ratio | 🟡 Partial | Doc's ratio divides by Total Transaction Amount; field name suggests division by total debits instead |

**Not implemented at all:** Cash-In Ratio, Cash-Out Ratio, Bill Payment Ratio, Raast Usage Ratio,
Merchant Diversity, Merchant Category Diversity, Digital Activity Score, Wallet Activity Consistency,
Average Transaction Value, Wallet Age, Wallet Transaction Frequency.

### 2.4 Utility — 4 / 11 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `connections[].avgMonthlyBill` | Average Monthly Bill | ✅ Match | |
| `connections[].arrearsAmount` | Total Outstanding Utility Balance | ✅ Match | |
| `connections[].paymentOnTimeRate12m` | On-Time Payment Ratio | 🟡 Partial | Doc's ratio has no time window; impl hardcodes a 12-month lookback |
| `connections[].tenureMonths` | Utility Account Age | ✅ Match | |

**Not implemented at all:** Average Monthly Consumption, Late Payment Ratio, Average Payment Delay,
Utility Payment Consistency (month-coverage version), Bill Growth Rate, Consumption Growth Rate,
Average Arrears.

### 2.5 FBR — 2 / 10 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `declaredAnnualIncome` | Average Declared Annual Income | 🟡 Partial | Doc averages across all filed returns; impl exposes a single latest-year value |
| `taxableIncome` / `taxPaid` | raw Tax Return attributes | ✅ Match | |
| `filingStatus: 'compliant'` | — no equivalent | 🔴 Invented | Doc's `filing_status` enum is Filed / Revised / Pending — "compliant" is a business label with no formula |
| `salesTaxRegistered` / `annualTaxableSales` / `annualSalesTaxPaid` | raw Sales Tax Profile attributes | ✅ Match | |

**Not implemented at all:** Tax Filing Consistency, Effective Tax Rate, Tax Payment Ratio, Filing
Delay, Business Age, GST Registration Age, and multi-year averaging for Average Annual Taxable
Sales / Sales Tax Paid.

### 2.6 Telco — 4 / 11 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `tenureMonths` | Connection Age *or* Mobile Number Age | 🟡 Partial | Doc defines these as two distinct variables (subscriber registration vs. connection activation); impl exposes one ambiguous field |
| `avgMonthlySpend` | Average Postpaid Bill | 🟡 Partial | Doc keeps postpaid billing and prepaid recharge separate; impl's single field conflates connection types |
| `avgRechargeAmount` | Average Monthly Recharge | ✅ Match | |
| `billPaymentOnTimeRate12m` | Postpaid Payment Ratio | 🟡 Partial | Doc's ratio has no time window; impl hardcodes 12 months |

**Not implemented at all:** Recharge Frequency, Recharge Consistency, Average Payment Delay, Device
Change Frequency, Device Retention Period, Outstanding Bill Ratio.

### 2.7 Investment — 2 / 12 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `totalPortfolioValue` | Total Portfolio Value | ✅ Match | |
| `dividendIncome12m` | Total / Average Annual Dividend Income | 🟡 Partial | Doc defines an all-time total and a per-year average; impl hardcodes a 12-month window (a third variant) |
| `volatilityBand: 'medium'` | — no equivalent | 🔴 Invented | `risk_category` (Low/Medium/High) lives per-product in the doc and only rolls up into "High-Risk Portfolio Ratio" (a %) — never a single portfolio-level band |
| `liquidAssetsShare` | — no equivalent | 🔴 Invented | No liquidity classification exists anywhere in Ch.10's schema or derived variables |

**Not implemented at all:** Number of Investment Accounts/Products, Average Holding Value, Average
Investment Size, Buy-to-Sell Ratio, High-Risk Portfolio Ratio, Portfolio Diversification, Investment
Account Age, Investor Relationship Length.

### 2.8 E-Commerce — 5 / 23 covered

| Current field | providers.md equivalent | Status | Note |
|---|---|---|---|
| `ordersLast90d` | Number of Orders | 🟡 Partial | Doc's count is unwindowed; impl hardcodes a 90-day window |
| `gmvLast90d` | Total Sales | 🟡 Partial | Same 90-day windowing deviation |
| `refundRate` | Refund Ratio | ✅ Match | |
| `paymentSuccessRate` | Payment Success Ratio | ✅ Match | |
| `avgOrderValue` | Average Order Value | ✅ Match | |

**Not implemented at all (merchant/seller side):** Monthly Sales / Monthly Sales Growth, Order
Completion Ratio, Cancellation Ratio, Customer Repeat Ratio, Average Products Per Order, Store Age,
Product Diversity/Category Diversity.

**Additional gap:** All **10 buyer-level (BNPL enrichment) features** — Customer Order Frequency,
Average Order Value, Lifetime Spend, Refund/Cancellation Ratio, Repeat Purchase Behaviour, Merchant
Diversity, Payment Failure Ratio, Recency, Tenure — are **0% implemented**. `bnpl_golden.json` omits
the ecommerce domain entirely, even though the spec treats it as a valid optional enrichment signal.

### Totals

| Domain | Covered | Total |
|---|---:|---:|
| Commercial Bank | 3 | 35 |
| Credit Bureau | 5 | 20 |
| Digital Wallet | 4 | 15 |
| Utility | 4 | 11 |
| FBR | 2 | 10 |
| Telco | 4 | 11 |
| Investment | 2 | 12 |
| E-Commerce | 5 | 23 |
| **Total** | **29** | **137** |

**~21% of documented derived variables have any implemented counterpart.**

---

## 3. Required-domain mismatches vs. Chapter 3's capability matrix

providers.md Chapter 3 marks each provider **Required (✅)**, **Optional/enrichment (◐)**, or **Not
used (❌)** per loan product:

```
Provider           BNPL   Auto   Home   SME   Priority
Commercial Bank     ✅     ✅     ✅    ✅   Critical
Credit Bureau       ✅     ✅     ✅    ✅   Critical
Wallet              ✅     ◐      ◐      ◐   High
Utility             ◐      ◐      ✅    ✅   Medium
FBR                 ❌     ◐      ✅    ✅   High
Ecommerce           ◐     ❌     ❌    ✅   High
Telco               ◐      ◐      ◐      ◐   Low
Investment          ❌     ◐      ◐      ◐   Low
```

Comparing this to the actual required-domain lists in `use_case_config.json` / `ScoringController`:

| Provider | BNPL (doc / impl) | Car Loan (doc / impl) | Home Loan (doc / impl) | SME Lending (doc / impl) |
|---|---|---|---|---|
| Commercial Bank | Required / Required | Required / Required | Required / Required | Required / Required |
| Credit Bureau | Required / Required | Required / Required | Required / Required | Required / Required |
| Digital Wallet | Required / Required | Optional / not connected | Optional / not connected | Optional / not connected |
| Utility | Optional / not connected | Optional / not connected | Required / Required | Required / Required |
| **FBR** | Not used / not connected | **Optional / Required ⚠️** | Required / Required | Required / Required |
| E-Commerce | Optional / not connected | Not used / not connected | Not used / not connected | Required / Required |
| **Telco** | **Optional / Required ⚠️** | Optional / not connected | Optional / not connected | Optional / not connected |
| **Investment** | Not used / not connected | Optional / not connected | **Optional / Required ⚠️** | Optional / not connected |

**Three confirmed contradictions:**

1. **Telco required for BNPL** — Ch.9.1 explicitly calls telco "an enrichment source" for every
   product it touches, and Ch.3's matrix marks it ◐/Low priority for BNPL. `ScoringController`'s BNPL
   flow requires it (`MISSING_REQUIRED_DOMAIN` if absent).
2. **FBR required for Car Loan** — Ch.3 marks FBR ◐ (optional) for Auto; the current Car Loan flow
   requires it.
3. **Investment required for Home Loan** — Ch.3 marks Investment ◐ (optional) even for Home; the
   current Home Loan flow requires it.

SME Lending is the one use case where the required-domain list matches the spec exactly
(banking, bureau, fbr, ecommerce, utility — all ✅ in Ch.3).

---

## 4. Chapter 12 — application-time data has no wiring at all

None of the 8 providers can supply SME financial statements, vehicle price/terms, or property value —
Chapter 12 says the **fintech** must collect these directly and pass them alongside the aggregated
provider data. `ScoringRequestDto` has exactly two fields (`customerId`, `dataHolderConnections`) and
no path for any of it.

| Loan product | Chapter 12 data needed | In golden fixture? | In `ScoringRequestDto`? |
|---|---|---|---|
| Car Loan (12B) | Vehicle price / make / model / year / down payment → LTV ratio | No | No field exists |
| Home Loan (12C) | Property value / type / location / area → LTV ratio | No | No field exists |
| SME Lending (12A) | Balance sheet, income statement, cash flow, AR/AP aging | **Yes** — `applicantFinancials` block | No field exists |

**The one fixture that tried is unreachable by any code path.** `sme_lending_golden.json`'s
`aggregatedData` includes a hand-authored `applicantFinancials` block:

```json
"applicantFinancials": {
  "totalAssets": 12000000,
  "currentAssets": 4500000,
  "totalLiabilities": 5200000,
  "currentLiabilities": 2100000,
  "shareholderEquity": 6800000,
  "totalRevenue": 44000000,
  "netProfit": 3200000,
  "operatingCashFlow": 4100000,
  "arAging": { "current": 1200000, "days30": 180000, "days60": 90000, "days90Plus": 45000 },
  "apAging": { "current": 800000, "days30": 120000, "days60": 60000, "days90Plus": 30000 }
}
```

This matches Ch.12A's Balance Sheet / AR / AP variables closely. But
`ScoringOrchestratorService.execute()` builds `aggregatedData` purely from the 8 provider
`fetchResults` — there is **no parameter, DTO field, or code path anywhere** that could ever populate
this block in a real request. `car_loan_golden.json` and `home_loan_golden.json` don't even attempt
the vehicle/property equivalent — so the fixtures are inconsistent with each other about this gap, not
just with the spec.

---

## 5. Findings summary

1. **No canonical wire-format spec exists.** Chapters 13–17 (Aggregation Engine, AI Feature Catalog,
   Mock Data Spec, API Contracts, Appendix) are listed in the TOC but unwritten. `features:
   Record<string, unknown>` in `connector-contracts` has zero compile-time structure — the only
   documentation of its shape is four hand-authored golden fixtures.

2. **Only ~21% of documented derived variables are implemented.** 29 of 137 formulas across the 8
   domain chapters have any counterpart in the current output — ratios like Income Stability, Savings
   Rate, Cash Buffer, Merchant Concentration, Credit History Length, and Buy-to-Sell Ratio are
   entirely absent.

3. **Several current fields have no basis in the spec at all.** Bureau's `score`/`thinFile`/
   `borrowerContext`, investment's `volatilityBand`/`liquidAssetsShare`, and wallet's `avgBalance`
   (which isn't even computable — wallets have no balance-snapshot table in Ch.6's schema) are
   invented shortcuts.

4. **Three use-case domain requirements contradict Chapter 3's capability matrix.** Telco (BNPL), FBR
   (Car Loan), and Investment (Home Loan) are hard-required by the current validator despite the spec
   calling all three optional/enrichment for those products.

5. **Chapter 12 non-provider data is entirely unwired.** SME financials, vehicle collateral, and
   property collateral have no field in `ScoringRequestDto` or code path in
   `ScoringOrchestratorService` — yet one golden fixture (SME) fabricates the block anyway,
   inconsistently with the other two.

6. **E-commerce buyer-side (BNPL enrichment) is 0% implemented.** All 10 Ch.11 buyer-level features
   are absent; `bnpl_golden.json` omits the ecommerce domain entirely even though the spec treats it
   as a valid optional enrichment signal.
