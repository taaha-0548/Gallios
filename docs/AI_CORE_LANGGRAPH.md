# AI Core — LangGraph Credit Risk Scoring Engine

**Service:** `apps/ai-core` (FastAPI + LangGraph)  
**Authority:** [srs.md](./srs.md) §3, §4, §7.3 | [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md)  
**Upstream:** Platform Core `POST /internal/score` with `{ correlationId, use_case, aggregatedData }`  
**Test suite:** [apps/ai-core/tests/test_api.py](../apps/ai-core/tests/test_api.py)

---

## 1. Overview

AI Core is the scoring engine of the Gallios Open Finance platform. It receives a single fully-assembled `aggregatedData` payload from Platform Core and produces a `riskAssessment`, `explanation`, and `reason` for one of four credit use cases:

| Use Case | Route | Primary Outputs |
|---|---|---|
| BNPL | `bnpl` | `creditScore`, `recommendedCreditLimit`, `riskSegment` |
| Car Loan | `car_loan` | `creditScore`, `recommendedLoanTenure`, `riskSegment` |
| Home Loan | `home_loan` | `debtBurdenRatio`, `explainableDecisionFactors`, `riskSegment` |
| SME Lending | `sme_lending` | `smeCreditScore`, `businessHealthScore`, `riskSegment` |

AI Core **never fetches data** from any provider. All data arrives pre-aggregated from Platform Core.

---

## 2. Architecture Position

```mermaid
flowchart LR
    PC["Platform Core\nNestJS :3000"]
    AIC["AI Core\nFastAPI :8000"]
    LLM["Groq LLM\nllama-3.3-70b-versatile"]
    LF["Langfuse\nTracing"]

    PC -->|"POST /internal/score\n{correlationId, use_case, aggregatedData}"| AIC
    AIC -->|"hybrid_score + flags"| LLM
    LLM -->|"explanation (prose)"| AIC
    AIC -->|"{riskAssessment, explanation, reason}"| PC
    AIC -. traces .-> LF
```

Platform Core handles all partner auth, connector fan-out, aggregation, and Redis caching. AI Core is a pure calculation layer: one request in, one scored response out.

---

## 3. LangGraph Orchestration

### 3.1 Graph Topology

The graph uses a **conditional router at START** to dispatch to the correct scoring agent based on `use_case`, then all four paths converge at a shared **explainability node**.

```mermaid
flowchart TD
    S([START])
    R{{"route_use_case()\nconditional edge"}}
    B["bnpl_node\nrun_bnpl_scoring()"]
    C["car_loan_node\nrun_car_loan_scoring()"]
    H["home_loan_node\nrun_home_loan_scoring()"]
    M["sme_lending_node\nrun_sme_lending_scoring()"]
    E["explainability_node\ngenerate_explanation()"]
    N([END])

    S --> R
    R -->|"use_case == bnpl"| B
    R -->|"use_case == car_loan"| C
    R -->|"use_case == home_loan"| H
    R -->|"use_case == sme_lending"| M
    B --> E
    C --> E
    H --> E
    M --> E
    E --> N
```

**Design rationale:** Each scoring agent is isolated — BNPL logic never touches SME code. The explainability node is shared because it only sees `hybrid_score` and `flags`, never raw aggregated data. This bounds LLM cost and prevents hallucination grounded in raw provider data (SRS §4.6).

### 3.2 Graph State Schema

```python
class GraphState(TypedDict):
    correlation_id: str             # echoed from Platform Core request
    use_case: str                   # bnpl | car_loan | home_loan | sme_lending
    aggregated_data: Dict[str, Any] # full AggregatedData from Platform Core

    hybrid_score: Optional[Dict[str, Any]]  # set by scoring agent node
    reason: Optional[str]                   # deterministic, set by scoring agent
    explanation: Optional[str]              # LLM prose, set by explainability node
```

State is **per-request only** — no checkpointer, no persistence between requests. The graph is compiled once at startup (`builder.compile()`) and reused for every invocation.

### 3.3 Graph Compilation and Invocation

```python
graph = builder.compile()   # no checkpointer — stateless per request

async def run_scoring_graph(correlation_id, use_case, aggregated_data):
    initial_state = {
        "correlation_id": correlation_id,
        "use_case": use_case,
        "aggregated_data": aggregated_data,
        "hybrid_score": None,
        "reason": None,
        "explanation": None
    }
    langfuse_handler = CallbackHandler(session_id=correlation_id)
    return await asyncio.wait_for(
        graph.ainvoke(initial_state, config={"callbacks": [langfuse_handler]}),
        timeout=8.0          # SRS §4.8 — 8s hard deadline for AI Core
    )
```

The Langfuse handler is attached once at invocation level. Individual nodes do not import Langfuse — this keeps nodes unit-testable without a tracing dependency.

---

## 4. Scoring Agents (per use case)

Each agent is a pure Python function (`run_*_scoring(aggregated_data) -> dict`) wrapped in an async LangGraph node. All four agents use a **weighted additive scoring model** on a 300–900 scale. Every signal from `aggregatedData` is extracted, normalised to a 0–1 component score, multiplied by its weight, and summed to produce the final credit score.

### 4.1 Scoring Model Architecture

```
credit_score = SCORE_BASE + (Σ weight_i × component_i) × SCORE_RANGE

where:
  SCORE_BASE  = 500          (minimum possible score)
  SCORE_RANGE = 400          (maximum addable points → max score = 900)
  component_i ∈ [0.0, 1.0]  (normalised from raw feature)
  Σ weight_i  = 1.0
```

Every agent follows the same execution pipeline:

```mermaid
flowchart TD
    IN["aggregated_data dict"]
    DG["Extract degraded_domains"]
    HS{"Hard-stop\ncondition met?"}
    HD["Return declined\nscore=0, reason=hard_stop_reason"]
    FE["Extract features from\nbanking/bureau/wallet/telco/fbr/etc."]
    COMP["Compute component scores\nc_dti, c_bureau, c_cashflow… ∈ 0-1"]
    WEIGHTED["Weighted sum\nweighted = Σ(w_i × c_i)"]
    SCORE["credit_score = 500 + weighted × 400\nrounded to nearest integer"]
    FLAGS["Emit soft flags\n(elevated DTI, high util, etc.)"]
    SEG["Assign riskSegment\nbased on score thresholds"]
    OUT["Return hybrid_score + reason\n(includes _components debug dict)"]

    IN --> DG --> HS
    HS -->|yes| HD
    HS -->|no| FE --> COMP --> WEIGHTED --> SCORE --> FLAGS --> SEG --> OUT
```

**Hard-stop rule** (SRS §4.3): when a critical domain is degraded, the agent returns `declined` immediately — no scoring runs. Hard stops are deterministic and cannot be overridden by the model.

---

### 4.2 BNPL Agent (`bnpl_agent.py`)

**Domains:** `banking`, `wallet`, `bureau`, `telco`

#### Hard stops

| Condition | Reason code |
|---|---|
| `banking` degraded | `banking_data_unavailable` |
| DTI ≥ 0.65 | `dti_exceeds_hard_limit` |
| `bureau.delinquencies90d` ≥ 1 | `bureau_90d_delinquency` |
| `bureau.activeDefaults` ≥ 1 | `active_default_present` |

#### Component weights and normalisation

| Component | Weight | Formula |
|---|---|---|
| DTI | 30% | `max(0, 1 − DTI/0.65)` where `DTI = monthlyDebtService / monthlyIncomeEstimate` |
| Bureau quality | 25% | `(1−utilization)×0.50 + (no_delinq30)×0.35 + (not_thin_file)×0.15` boosted by native bureau score if present |
| Cash-flow surplus | 20% | `min(1, (banking_net + wallet_net) / monthlyIncome)` |
| Telco discipline | 10% | `(min(tenure,48)/48)×0.50 + billPaymentOnTimeRate×0.50` |
| Banking history | 10% | `min(1, monthsOfHistory/36)` |
| Salary detected | 5% | `1.0` if salary credit found, else `0.0` |

#### Credit limit formula (on pass)

```
dti_headroom      = max(0, 0.40 − dti)          # spare capacity before 40% DTI cap
recommended_limit = round(monthlyIncome × 0.15 × (1 + dti_headroom × 2) / 1000) × 1000
```

#### Segment thresholds

| Score | Segment | Action |
|---|---|---|
| ≥ 700 | `low_risk` | Full limit |
| 560–699 | `medium_risk` | Reduced limit (7% of income) |
| < 560 | `high_risk` | No limit |

#### Golden fixture result (BNPL)

```
monthly_income = 320,000  monthly_debt = 35,000  DTI = 0.109
wallet_net     = 9,000    bureau_util  = 0.41    telco_tenure = 48mo

c_dti      = 1 − 0.109/0.65 = 0.832
c_bureau   = (1−0.41)×0.50 + 1.0×0.35 + 1.0×0.15
           = 0.295 + 0.35 + 0.15 = 0.795 → boosted with score 612 → 0.657
c_cashflow = (285,000 + 9,000) / 320,000 = 0.919
c_telco    = (48/48)×0.50 + 0.92×0.50 = 0.96
c_history  = min(1, 28/36) = 0.778
c_salary   = 1.0

weighted   = 0.30×0.832 + 0.25×0.657 + 0.20×0.919 + 0.10×0.96
           + 0.10×0.778 + 0.05×1.0
           = 0.250 + 0.164 + 0.184 + 0.096 + 0.078 + 0.050 = 0.822

creditScore  = 500 + 0.822 × 400 = 829
riskSegment  = low_risk
creditLimit  = PKR 76,000
```

---

### 4.3 Car Loan Agent (`car_loan_agent.py`)

**Domains:** `banking`, `bureau`, `fbr`  
**Chapter 12B:** `vehicleDetails` (vehiclePrice, downPaymentAmount)

#### Hard stops

| Condition | Reason code |
|---|---|
| `banking` or `fbr` degraded | `banking/fbr_data_unavailable` |
| DTI ≥ 0.55 | `dti_exceeds_hard_limit` |
| `bureau.delinquencies90d` ≥ 1 | `bureau_90d_delinquency` |
| `bureau.activeDefaults` ≥ 1 | `active_default_present` |
| LTV > 0.90 | `ltv_exceeds_policy` |

#### Component weights and normalisation

| Component | Weight | Formula |
|---|---|---|
| DTI | 35% | `max(0, 1 − DTI/0.55)` |
| Bureau quality | 25% | `(1−util)×0.45 + (no_delinq30)×0.30 + (maxDPD≤30)×0.15 + min(tradelines/5,1)×0.10` |
| LTV | 20% | `max(0, 1 − LTV/0.90)` where `LTV = (price−down)/price` |
| FBR consistency | 10% | Penalised if `declaredAnnualIncome/12 < 70%` of banking income; hard 0.2 if non-compliant |
| Employment tenure | 10% | `min(1, monthsEmployed/60)` (full score at 5 years) |

#### Derived ratios returned

```
estimated_emi     = (loanAmount × 1.12) / 60    # 12% interest, 60-month repayment
debtBurdenRatio   = (existingDebt + estimated_emi) / monthlyIncome
loanToValueRatio  = loanAmount / vehiclePrice
```

#### Segment → tenure mapping

| Score | Segment | Recommended tenure |
|---|---|---|
| ≥ 700 | `low_risk` | `60_months` |
| 560–699 | `medium_risk` | `36_months` |
| < 560 | `high_risk` | None |

#### Golden fixture result (Car Loan)

```
monthly_income  = 400,000  monthly_debt = 52,000  DTI = 0.130
bureau_util     = 0.38     delinq30 = 0           maxDPD = 15
employment_start= 2019-06-01 → ~85 months employed
fbr_declared    = 4,650,000/12 = 387,500/mo       income_ratio = 0.969
vehicleDetails  = not present in golden → LTV component = 0.5 (neutral)

c_dti        = 1 − 0.130/0.55 = 0.764
c_bureau     = (1−0.38)×0.45 + 1.0×0.30 + 1.0×0.15 + min(5/5,1)×0.10
             = 0.279 + 0.30 + 0.15 + 0.10 = 0.829
c_ltv        = 0.5   (neutral, no vehicleDetails in fixture)
c_fbr        = 0.7 + 0.969×0.30 = 0.991
c_employment = min(1, 85/60) = 1.0

weighted     = 0.35×0.764 + 0.25×0.829 + 0.20×0.5 + 0.10×0.991 + 0.10×1.0
             = 0.267 + 0.207 + 0.100 + 0.099 + 0.100 = 0.773

creditScore  = 500 + 0.773 × 400 = 809
riskSegment  = low_risk
tenure       = 60_months    DBR = 0.130
```

---

### 4.4 Home Loan Agent (`home_loan_agent.py`)

**Domains:** `banking`, `bureau`, `fbr`, `utility`, `investment`  
**Chapter 12C:** `propertyDetails` (propertyValue, ownershipType)

This is the strictest use case — 20-year exposure demands the deepest underwriting.

#### Hard stops

| Condition | Reason code |
|---|---|
| `banking` degraded | `banking_data_unavailable` |
| DTI ≥ 0.50 | `dti_exceeds_hard_limit` |
| `bureau.activeDefaults` ≥ 1 | `active_default_present` |
| LTV > 0.85 | `ltv_exceeds_policy` |

#### Component weights and normalisation

| Component | Weight | Formula |
|---|---|---|
| DBR | 35% | `max(0, 1 − DTI/0.50)` |
| Bureau quality | 20% | `(1−util)×0.35 + (no_delinq30)×0.25 + (maxDPD=0)×0.20 + min(tradelines/6,1)×0.10 + inquiry_discipline×0.10` |
| Employment stability | 15% | `min(1, monthsEmployed/120) + 0.10 bonus if salaried` (full at 10yr) |
| Asset coverage | 15% | `min(1, (balance+FDs+liquidInvestments) / loanAmount / 0.30)` |
| FBR consistency | 10% | Same logic as car loan; 0.1 if non-compliant, penalised for income mismatch |
| Utility stability | 5% | `onTimeRate×0.70 + min(utilityTenure/36,1)×0.30`; 0.4 if degraded |

#### Mortgage EMI estimation

```
estimated_emi   = loanAmount × 0.0125   # 15% p.a. / 12 months
actual_dbr      = (existingMonthlyDebt + estimated_emi) / monthlyIncome
```

#### Explainable decision factors (always populated)

The agent always returns a human-readable `explainableDecisionFactors` list, e.g.:
```
["DBR: 7.5% (acceptable)", "Bureau utilisation: 29% (good)",
 "Employment tenure: 140 months (stable)", "Asset coverage ratio: 0.00 (weak)",
 "FBR: compliant, income consistency 97%", "Utility on-time rate: 100%"]
```

#### Golden fixture result (Home Loan)

```
monthly_income  = 600,000  monthly_debt = 45,000  DTI = 0.075
bureau_util     = 0.29     delinq30 = 0           maxDPD = 0
employment_start= 2015-01-10 → ~140 months employed
fbr_declared    = 7,000,000/12 = 583,333/mo       income_ratio = 0.972
investment      = portfolio 2,400,000 × liquid 0.35 = 840,000 liquid
balance         = 1,250,000   FDs = 800,000
loan (no propertyDetails) = 0 → asset_coverage = 0 → flag: low_asset_coverage

c_dbr        = 1 − 0.075/0.50 = 0.850
c_bureau     = (1−0.29)×0.35 + 1.0×0.25 + 1.0×0.20 + min(6/6,1)×0.10 + 1.0×0.10
             = 0.249 + 0.25 + 0.20 + 0.10 + 0.10 = 0.898 (approx)
c_employment = min(1, 140/120) + 0.10 = 1.0
c_assets     = 0.0   (no propertyDetails → loan=0 → coverage undefined)
c_fbr        = 0.6 + 0.972×0.4 = 0.989
c_utility    = 1.0×0.70 + min(36/36,1)×0.30 = 1.0

weighted     = 0.35×0.85 + 0.20×0.898 + 0.15×1.0 + 0.15×0.0
             + 0.10×0.989 + 0.05×1.0
             = 0.298 + 0.180 + 0.150 + 0.000 + 0.099 + 0.050 = 0.777

creditScore  = 500 + 0.777 × 400 = 810
riskSegment  = low_risk     DBR = 7.5%    tenure = 240_months
flags        = [low_asset_coverage]   (no propertyDetails in fixture)
```

---

### 4.5 SME Lending Agent (`sme_lending_agent.py`)

**Domains:** `banking`, `bureau`, `fbr`, `ecommerce`, `utility`  
**Chapter 12A:** `applicantFinancials` (P&L, balance sheet, AR/AP aging)

SME scoring computes **two independent scores** and uses the weaker one to set the segment:

```
smeCreditScore      → creditworthiness  (300–900 scale)
businessHealthScore → operational health (0–100 scale)

# Both normalised before comparison:
health_as_score = 300 + businessHealthScore × 6
combined        = min(smeCreditScore, health_as_score)
riskSegment     = segment(combined)
```

#### Hard stops

| Condition | Reason code |
|---|---|
| `banking` degraded | `banking_data_unavailable` |
| `bureau.activeDefaults` ≥ 1 | `director_credit_active_default` |
| FBR non-compliant (when available) | `sme_fbr_non_compliant` |
| D/E ratio > 3.0 | `debt_to_equity_exceeds_threshold` |
| `operatingCashFlow` < 0 | `negative_operating_cash_flow` |

#### smeCreditScore weights

| Component | Weight | Formula |
|---|---|---|
| Business DTI | 30% | `max(0, 1 − (monthlyDebt/monthlyInflow) / 0.60)` |
| Bureau (director guarantee) | 20% | `(1−util)×0.50 + (maxDPD=0)×0.50` |
| FBR compliance + consistency | 20% | Turnover ratio `fbr_taxable_sales / (banking_inflow×12)`; penalised for large gaps |
| D/E ratio | 15% | `max(0, 1 − de_ratio/3.0)` |
| Banking tenure | 10% | `min(1, monthsOfHistory/84)` (full at 7 years) |
| Utility continuity | 5% | Avg on-time payment rate across utility connections |

#### businessHealthScore weights

| Component | Weight | Formula |
|---|---|---|
| Net profit margin | 25% | `min(1, netProfit/totalRevenue / 0.15)` (15% margin = full score) |
| OCF coverage | 20% | `min(1, operatingCashFlow / (annualDebt × 1.5))` (1.5× coverage = full) |
| Revenue consistency | 15% | `min(1, fbr_taxable_sales / banking_annual_inflow)` |
| AR overdue health | 15% | `max(0, 1 − (days60+days90Plus)/totalAR × 2)` |
| Ecommerce performance | 15% | `gmv_annualised/revenue×0.40 + (1−refundRate×5)×0.30 + paymentSuccess×0.30` |
| Working capital ratio | 10% | `min(1, max(0, (currentAssets/currentLiabilities − 1.0)))` |

#### Golden fixture result (SME Lending)

```
banking: avg_inflow=4,200,000/mo  debt_service=95,000/mo  biz_dti=0.023
bureau:  util=0.45  maxDPD=0
fbr:     taxable_sales=42,000,000  banking_annual=50,400,000  ratio=0.833
d/e:     liabilities=5,200,000 / equity=6,800,000 = 0.765
banking_months = 84

financials: revenue=44M  netProfit=3.2M  opCF=4.1M
            currentAssets=4.5M  currentLiabilities=2.1M
ecommerce:  gmv90d=18.5M  refundRate=0.04  paySuccess=0.97

--- smeCreditScore ---
c_dbr         = 1 − 0.023/0.60 = 0.962
c_bureau      = (1−0.45)×0.50 + 1.0×0.50 = 0.775
c_fbr         = 0.5 × (1−|1−0.833|×0.5) + 0.5 = 0.5×0.917+0.5 = 0.958
c_de          = 1 − 0.765/3.0 = 0.745
c_banking_age = min(1, 84/84) = 1.0
c_utility     = 0.95

weighted_credit = 0.30×0.962 + 0.20×0.775 + 0.20×0.958
               + 0.15×0.745 + 0.10×1.0 + 0.05×0.95
               = 0.289 + 0.155 + 0.192 + 0.112 + 0.100 + 0.048 = 0.896

smeCreditScore = 500 + 0.896 × 400 = 858

--- businessHealthScore ---
c_margin  = min(1, 3.2/44/0.15) = 0.485
c_ocf     = min(1, 4,100,000/(95,000×12×1.5)) = min(1,2.40) = 1.0
c_revenue = min(1, 42M/50.4M) = 0.833
c_ar      = 1 − (90K+45K)/1.515M×2 = 0.822
c_ecomm   = (74M/44M×0.40 capped at 0.40) + (1−0.04×5)×0.30 + 0.97×0.30 = 0.931
c_wc      = min(1, 4.5M/2.1M − 1.0) = min(1,1.143) = 1.0

weighted_health = 0.25×0.485+0.20×1.0+0.15×0.833+0.15×0.822+0.15×0.931+0.10×1.0
               = 0.121+0.200+0.125+0.123+0.140+0.100 = 0.809

businessHealthScore = round(0.809 × 100) = 81

health_as_score = 300 + 81×6 = 786
combined        = min(858, 786) = 786 → low_risk
```

---

## 5. Explainability Agent (`groq_agent.py`)

The explainability node runs **after** all four scoring paths converge. It receives only the `hybrid_score` dict and its `flags` list — never the raw `aggregated_data`.

```mermaid
flowchart LR
    HS["hybrid_score\n+ flags"]
    SYS["System prompt:\nCredit risk explainer\nmax 3 sentences\nno PII"]
    USR["User message:\nscore metrics\nflags list"]
    LLM["Groq API\nllama-3.3-70b-versatile\ntemperature=0.3"]
    EXP["explanation string"]

    HS --> USR
    SYS --> LLM
    USR --> LLM
    LLM --> EXP
```

**Fallback behavior:** If `GROQ_API_KEY` is not set (local dev, CI), the agent returns `"Explanation skipped: GROQ_API_KEY not configured."` — the API still returns 200 and all other fields are populated correctly. Tests assert `isinstance(explanation, str)` which passes in both modes.

**LLM sees:** score metrics + flag names only. Raw provider data (bank balances, CNIC, FBR NTN) never reaches the LLM. This is a deliberate security and cost boundary from SRS §4.6.

---

## 6. API Surface

### `POST /internal/score`

Called exclusively by Platform Core on a cache miss.

**Request:**
```json
{
  "correlationId": "b3000000-0000-4000-8000-000000000003",
  "use_case": "car_loan",
  "aggregatedData": {
    "schemaVersion": 1,
    "useCase": "car_loan",
    "banking": { "institutions": [...], "rollup": {...} },
    "bureau":  { "institutions": [...] },
    "fbr":     { "institutions": [...] },
    "vehicleDetails": { "vehiclePrice": 4500000, "downPaymentAmount": 900000 },
    "degraded_domains": []
  }
}
```

**Response:**
```json
{
  "riskAssessment": {
    "creditScore": 700,
    "recommendedLoanTenure": "5_years",
    "riskSegment": "low_risk",
    "flags": []
  },
  "explanation": "The applicant demonstrates strong repayment capacity with a low debt burden and compliant FBR filing history.",
  "reason": "model_assessment"
}
```

**Error responses:**

| Status | Condition |
|---|---|
| `422` | Missing `correlationId`, `use_case`, or `aggregatedData` field |
| `500` | Unknown `use_case` value (not in graph router map), or unhandled exception inside graph |
| `504` | Graph execution exceeds 8s timeout (`asyncio.wait_for`) |

### `GET /health`

```json
{ "status": "ok" }
```

No authentication required.

---

## 7. Hard-Stop Decision Matrix

The following matrix shows which conditions trigger an immediate `declined` response before any ML inference runs. Hard stops are evaluated first in every agent.

```mermaid
flowchart TD
    REQ["Incoming use_case\n+ aggregated_data"]

    subgraph BNPL["BNPL Agent"]
        B1{"banking\ndegraded?"}
        B1 -->|yes| BD["declined\ncreditScore=0\nreason=missing_banking_domain"]
        B1 -->|no| BP["score + flags\nriskSegment assigned"]
    end

    subgraph CAR["Car Loan Agent"]
        C1{"banking OR fbr\ndegraded?"}
        C1 -->|yes| CD["declined\ncreditScore=0\nreason=missing_critical_domain"]
        C1 -->|no| CP["score + flags\nriskSegment assigned"]
    end

    subgraph HOME["Home Loan Agent"]
        H1{"banking\ndegraded?"}
        H1 -->|yes| HD["declined\ndebtBurdenRatio=1.0\nreason=missing_banking_domain"]
        H1 -->|no| HP["score + factors\nriskSegment assigned"]
    end

    subgraph SME["SME Lending Agent"]
        M1{"banking\ndegraded?"}
        M1 -->|yes| MD["declined\nsmeCreditScore=0\nreason=missing_critical_domain"]
        M1 -->|no| MP["score + flags\n(fbr flag if degraded)"]
    end

    REQ --> B1
    REQ --> C1
    REQ --> H1
    REQ --> M1
```

**Key rules:**
- Banking degradation is a hard stop across **all four** use cases (SRS §4.3 default).
- FBR degradation is a hard stop for **car loan only** (income verification is mandatory for LTV).
- FBR degradation for **SME** emits `fbr_missing_or_degraded` flag but does not hard-stop.
- Non-banking domain degradation (telco, wallet, utility, investment, ecommerce) never hard-stops; it becomes a signal in `flags`.

---

## 8. Risk Segment Assignment

All four agents map their computed score to one of four segments. The actual thresholds differ slightly per use case (car loan and home loan are stricter):

| Agent | low_risk | medium_risk | high_risk |
|---|---|---|---|
| BNPL | ≥ 700 | 560–699 | < 560 |
| Car Loan | ≥ 700 | 560–699 | < 560 |
| Home Loan | ≥ 720 | 600–719 | < 600 |
| SME | ≥ 700 (combined) | 560–699 | < 560 |

```mermaid
flowchart LR
    HS{"hard_stop?"}
    HS -->|yes| DEC["declined\nscore = 0"]
    HS -->|no| CALC["weighted additive scoring\ncredit_score = 500 + Σ(wᵢ × cᵢ) × 400"]
    CALC --> SC{"credit_score"}
    SC -->|"≥ 700 (BNPL/Car/SME)\n≥ 720 (Home)"| LR["low_risk"]
    SC -->|"560–699 (BNPL/Car/SME)\n600–719 (Home)"| MR["medium_risk"]
    SC -->|"below threshold"| HR["high_risk"]
```

Valid `riskSegment` values: `low_risk`, `medium_risk`, `high_risk`, `declined`.

---

## 9. Tracing with Langfuse

Every graph invocation is traced via a `CallbackHandler` attached at the `ainvoke` call level:

```python
langfuse_handler = CallbackHandler(session_id=correlation_id)
graph.ainvoke(initial_state, config={"callbacks": [langfuse_handler]})
```

- `session_id` is set to `correlationId` so all spans for one request are grouped in Langfuse.
- When `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` are not set, the client degrades gracefully (logs a warning, does not raise).
- Node-level spans are emitted automatically by LangGraph for each node execution.
- The Groq LLM call inside `explainability_node` generates a separate child span with token counts and latency.

---

## 10. Project File Structure

```
apps/ai-core/
├── app/
│   ├── __init__.py
│   ├── main.py                        # FastAPI app, /internal/score, /health
│   ├── config/
│   │   ├── __init__.py
│   │   └── use_cases.py               # Loads packages/use-case-config/use_case_config.json
│   ├── orchestrator/
│   │   ├── __init__.py
│   │   └── graph.py                   # LangGraph StateGraph, router, node wrappers, compile
│   ├── scoring/
│   │   ├── __init__.py
│   │   ├── bnpl_agent.py              # BNPL weighted scoring → hybrid_score
│   │   ├── car_loan_agent.py          # Car loan weighted scoring → hybrid_score
│   │   ├── home_loan_agent.py         # Home loan weighted scoring → hybrid_score
│   │   └── sme_lending_agent.py       # SME dual-score (credit + health) → hybrid_score
│   └── explainability/
│       ├── __init__.py
│       └── groq_agent.py              # Groq LLM explanation from hybrid_score + flags
├── tests/
│   └── test_api.py                    # 58-test suite (see §11)
├── Dockerfile
└── requirements.txt
```

**Shared config:** `packages/use-case-config/use_case_config.json` is the canonical source of domain lists and scoring variants. `use_cases.py` resolves it at startup with multi-path fallback for local dev, Docker, and CI environments.

---

## 11. Test Suite

**Location:** `apps/ai-core/tests/test_api.py`  
**Runner:** pytest with `fastapi.testclient.TestClient` (sync, no running server needed)  
**Total:** 58 tests — all passing  
**Golden fixtures:** loaded from `packages/fixtures/aggregated/*_golden.json`

### 11.1 Test Class Map

```mermaid
mindmap
  root((test_api.py\n58 tests))
    TestHealth
      test_health_returns_ok
      test_health_is_not_authenticated
    TestRequestValidation
      test_missing_correlation_id_returns_422
      test_missing_use_case_returns_422
      test_missing_aggregated_data_returns_422
      test_invalid_use_case_returns_500
      test_empty_aggregated_data_still_responds
    TestBnplGolden
      test_status_200
      test_response_contract
      test_bnpl_specific_fields_present
      test_not_declined_on_good_data
      test_no_hard_stop_flags
      test_explanation_is_non_empty_string
      test_reason_is_non_empty_string
    TestCarLoanGolden
      test_status_200
      test_response_contract
      test_car_loan_specific_fields_present
      test_not_declined_on_good_data
      test_credit_score_positive
    TestHomeLoanGolden
      test_status_200
      test_response_contract
      test_home_loan_specific_fields_present
      test_not_declined_on_good_data
      test_debt_burden_ratio_range
    TestSmeLendingGolden
      test_status_200
      test_response_contract
      test_sme_specific_fields_present
      test_not_declined_on_good_data
      test_sme_credit_score_positive
    TestBankingDegradedHardStop
      parametrized x4 use cases
      test_banking_degraded_returns_declined
      test_banking_degraded_score_is_zero
    TestCarLoanFbrDegradedHardStop
      test_fbr_degraded_returns_declined
    TestPartialDegradation
      test_bnpl_telco_degraded_still_scores
      test_home_loan_investment_degraded_still_scores
      test_sme_ecommerce_degraded_still_scores
    TestAllDomainsDegraded
      parametrized x4 use cases
      test_all_domains_degraded_returns_declined
    TestRiskAssessmentFieldTypes
      parametrized x4 use cases
      test_risk_segment_is_valid_string
      test_flags_is_list
      test_explanation_is_string
    TestCorrelationId
      test_same_payload_twice_returns_consistent_segment
```

### 11.2 Test Categories and Coverage

| Category | Class | Tests | What is verified |
|---|---|---|---|
| **Health** | `TestHealth` | 2 | `/health` returns `{"status":"ok"}`, no auth needed |
| **Request validation** | `TestRequestValidation` | 5 | Missing fields → 422; unknown use_case → 500; empty payload graceful |
| **BNPL golden** | `TestBnplGolden` | 7 | Full real fixture → correct structure, not declined, no hard-stop flags, non-empty explanation |
| **Car loan golden** | `TestCarLoanGolden` | 5 | Full real fixture → creditScore > 0, not declined |
| **Home loan golden** | `TestHomeLoanGolden` | 5 | Full real fixture → debtBurdenRatio in [0,1], not declined |
| **SME lending golden** | `TestSmeLendingGolden` | 5 | Full real fixture → smeCreditScore > 0, not declined |
| **Banking hard stop** | `TestBankingDegradedHardStop` | 8 (4×2 parametrized) | Banking degraded on every use case → declined, score = 0 |
| **Car loan FBR hard stop** | `TestCarLoanFbrDegradedHardStop` | 1 | FBR degraded on car loan → declined, correct flag |
| **Partial degradation** | `TestPartialDegradation` | 3 | telco/investment/ecommerce degraded → still scores (not declined) |
| **All domains degraded** | `TestAllDomainsDegraded` | 4 (parametrized) | Every domain degraded → declined for all use cases |
| **Field types** | `TestRiskAssessmentFieldTypes` | 12 (4×3 parametrized) | riskSegment is valid enum, flags is list, explanation is str — all use cases |
| **Determinism** | `TestCorrelationId` | 1 | Same payload twice → same riskSegment and reason |

### 11.3 Key Test Helpers

```python
FIXTURES_DIR = Path(__file__).resolve().parent.parent.parent.parent \
               / "packages" / "fixtures" / "aggregated"

def load_golden(use_case: str) -> dict:
    """Returns the full POST /internal/score request body from the golden fixture."""
    path = FIXTURES_DIR / f"{use_case}_golden.json"
    with open(path) as f:
        return json.load(f)

RISK_SEGMENTS = {"low_risk", "medium_risk", "high_risk", "declined"}

def assert_base_contract(data: dict):
    """Shared assertion: every response must have riskAssessment, explanation, reason."""
    assert {"riskAssessment", "explanation", "reason"}.issubset(data.keys())
    assert isinstance(data["riskAssessment"], dict)
    assert isinstance(data["explanation"], str)
    assert isinstance(data["reason"], str)
    assert data["riskAssessment"]["riskSegment"] in RISK_SEGMENTS
    assert isinstance(data["riskAssessment"].get("flags", []), list)
```

### 11.4 Running the Tests

```bash
# From apps/ai-core/
pip install -r requirements.txt
python -m pytest tests/test_api.py -v

# Expected output
# 58 passed, 1 warning in ~25s
# (1 warning: pytest-asyncio loop scope config — harmless)
```

No running server, no Docker, no external services needed. The TestClient runs the FastAPI app in-process. Langfuse degrades gracefully when keys are absent (logs warning only). GROQ_API_KEY is not required — explanation node returns a skip string and tests pass.

---

## 12. Bug Fixed During Testing

**File:** `apps/ai-core/app/scoring/sme_lending_agent.py`  
**Found by:** `TestBankingDegradedHardStop::test_banking_degraded_returns_declined[sme_lending]`

**Problem:** The `sme_lending_agent` was missing the banking-degradation hard-stop check. The `hard_stop` variable was never set to `True` when `banking` appeared in `degraded_domains`, so SME returned `low_risk` and `smeCreditScore: 720` even when no banking data was available.

**Fix applied:**
```python
# Before (missing check)
if "fbr" in degraded_domains:
    flags.append("fbr_missing_or_degraded")

# After (correct — matches SRS §4.3)
if "banking" in degraded_domains:
    hard_stop = True
    primary_reason = "missing_critical_domain"
    flags.append("missing_critical_domain")

if not hard_stop and "fbr" in degraded_domains:
    flags.append("fbr_missing_or_degraded")
```

This fix aligns SME with the behavior already present in `bnpl_agent`, `car_loan_agent`, and `home_loan_agent`, and with SRS §4.3 which states banking degradation must produce a hard stop across all use cases.

---

## 13. Environment Variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `GROQ_API_KEY` | No (dev) | — | Enables Groq LLM for explanation generation. If absent, explanation is a skip string. |
| `LANGFUSE_PUBLIC_KEY` | No | — | Enables Langfuse tracing. If absent, client degrades gracefully. |
| `LANGFUSE_SECRET_KEY` | No | — | Paired with public key for Langfuse auth. |
| `LANGFUSE_HOST` | No | cloud | Override for self-hosted Langfuse. |

AI Core has no database dependency and no Redis dependency — those belong to Platform Core.

---

## 14. Sequence: Full Request Through AI Core

```mermaid
sequenceDiagram
    autonumber
    participant PC as Platform Core
    participant AC as AI Core /internal/score
    participant G as LangGraph graph.ainvoke()
    participant SA as Scoring Agent (use-case specific)
    participant EX as Explainability Node
    participant LLM as Groq API

    PC->>AC: POST /internal/score\n{correlationId, use_case, aggregatedData}
    AC->>G: run_scoring_graph()\ninitial_state + Langfuse callback
    G->>G: route_use_case(state)\nconditional edge dispatch
    G->>SA: invoke scoring node\n(bnpl/car_loan/home_loan/sme_lending)
    SA->>SA: check degraded_domains → hard_stop or pass
    SA->>SA: extract features from aggregatedData\n(DTI, bureau, LTV, FBR, cashflow, etc.)
    SA->>SA: normalise each signal → component 0–1\nweighted sum → credit_score 300–900
    SA-->>G: {hybrid_score, reason}
    G->>EX: explainability_node(state)
    EX->>LLM: {hybrid_score, flags}\nsystem + user prompt
    LLM-->>EX: explanation prose
    EX-->>G: {explanation}
    G-->>AC: final GraphState
    AC-->>PC: {riskAssessment, explanation, reason}
```

**Timeout:** `asyncio.wait_for(..., timeout=8.0)` wraps the entire `ainvoke` call. If the LLM or any node exceeds 8 seconds, a `TimeoutError` is raised and Platform Core receives a 500 (which it may retry once per SRS §6).

---

## 15. Related Documents

| Document | Relationship |
|---|---|
| [srs.md](./srs.md) | Requirements for AI Core: §3, §4.2–4.8, §7.2–7.3, §8 |
| [AGGREGATED_DATA_TO_AI_CORE.md](./AGGREGATED_DATA_TO_AI_CORE.md) | Shape of `aggregatedData` that AI Core receives |
| [PAYLOADS_BY_USE_CASE.md](./PAYLOADS_BY_USE_CASE.md) | Payload G (request) and Payload H (response) per use case |
| [PAYLOAD_FLOW.md](./PAYLOAD_FLOW.md) | End-to-end car loan trace showing Steps G and H |
| [PLATFORM_CORE_IMPLEMENTATION.md](./PLATFORM_CORE_IMPLEMENTATION.md) | How Platform Core calls AI Core (§6.10, §7.5) |
| [IMPLEMENTATION_BLUEPRINT.md](./IMPLEMENTATION_BLUEPRINT.md) | Repo layout including `apps/ai-core` position |

---

*End of AI Core LangGraph Documentation*
