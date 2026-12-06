# ML Dataset, ER Tables, Scaling & Training Documentation

This document details the **Entity-Relationship (ER) source tables**, **processed dataset columns**, **scaling/normalization pipeline**, **per-product feature sets** (BNPL, Car Loan, Home Loan, SME Lending), and **v2 stacked-ensemble training results** in `apps/ai-core`.

---

## 1. Source ER Tables & Relationships

The offline ML dataset is constructed from three relational CSV tables:

1. **`users_data.csv` (Primary Entity — Customer)**
   - **Primary Key:** `id`
   - **Demographics & Income:** `current_age`, `retirement_age`, `birth_year`, `birth_month`, `gender`, `address`, `latitude`, `longitude`, `per_capita_income`, `yearly_income`
   - **Credit & Debt:** `total_debt`, `credit_score`, `num_credit_cards`
2. **`cards_data.csv` (1-to-Many with `users_data` via `client_id`)**
   - **Foreign Key:** `client_id` $\rightarrow$ `users_data.id`
   - **Columns:** `id`, `credit_limit`, `card_on_dark_web` (`YES` / `NO`)
   - **Aggregations:** `total_credit_limit` (sum), `num_cards` (count), `dark_web_cards` (sum of `YES`)
3. **`transactions_data.csv` (1-to-Many with `users_data` via `client_id`, processed in 250k-row chunks)**
   - **Foreign Key:** `client_id` $\rightarrow$ `users_data.id`
   - **Columns:** `id`, `amount`, `errors`
   - **Aggregations:** `total_spent` (sum), `tx_count` (count), `tx_errors` (count of non-null `errors`), `payment_success_rate = 1 - (tx_errors / max(1, tx_count))`

---

## 2. Processed Dataset Columns & Values (`processed_ml_dataset.csv`)

- **Shape:** `2,000` rows $\times$ `48` columns
- **Target Variable (`target_default`):** Non-leaking binary indicator (`225` defaults = `11.25%`, `1,775` non-defaults = `88.75%`):
  $$\text{target\_default} = \mathbb{I}\Big(\text{credit\_score} < 600 \;\lor\; \text{dark\_web\_cards} > 0 \;\lor\; (\text{num\_cards} > 4 \land \text{total\_credit\_limit} < \text{total\_debt})\Big)$$
  *(Note: `credit_score`, `dark_web_cards`, and `num_cards` are excluded from all model features to prevent target leakage.)*

| Feature Column | Mean | Std | Min | Median | Max |
|---|---|---|---|---|---|
| `monthly_income` | 3,809.66 | 1,916.05 | 0.08 | 3,395.38 | 25,584.83 |
| `monthly_expenses` | 24,135.05 | 26,676.91 | 500.00 | 19,756.26 | 203,814.44 |
| `total_debt` | 63,709.69 | 52,254.45 | 0.00 | 58,251.00 | 516,263.00 |
| `dbr` | 0.5795 | 0.3655 | 0.0000 | 0.5966 | 2.0910 |
| `dti` | 1.3800 | 0.8701 | 0.0000 | 1.4206 | 4.9786 |
| `credit_utilization` | 0.7756 | 0.3587 | 0.0000 | 1.0000 | 1.0000 |
| `payment_success_rate` | 0.9710 | 0.0177 | 0.8536 | 0.9806 | 0.9984 |
| `cash_flow_stability` | 0.3698 | 0.3385 | 0.1000 | 0.1000 | 0.8000 |
| `credit_history_length` | 105.31 | 33.31 | 0.00 | 120.00 | 120.00 |
| `asset_coverage` | 0.0739 | 0.0258 | 0.0533 | 0.0533 | 0.1067 |
| `de_ratio` | 1.1507 | 0.7248 | 0.0000 | 1.1838 | 4.1489 |

---

## 3. Scaling & Normalization

1. **Train/Validation/Test Split:** Stratified `70%` Train (`1,399` rows) / `15%` Validation (`301` rows) / `15%` Test (`300` rows).
2. **Standardization (`StandardScaler`):** Fit **strictly on $X_{\text{train}}$** ($z_j = (x_j - \mu_j) / \sigma_j$) and applied to $X_{\text{val}}$ and $X_{\text{test}}$ to prevent data leakage.
3. **Runtime Consent Filtering:** `entity_engine.py` filters every Open Finance domain for `holderStatus.sharingAllowed == True` before vectorization.

---

## 4. Per-Product Feature Sets & v2 Stacked-Ensemble Results

| Product | Model Variant | Features Used (VIF $\le 1.73$) | Test ROC-AUC |
|---|---|---|---|
| **BNPL** | `bnpl_ml_v4` | `monthly_income`, `dbr`, `credit_utilization`, `cash_flow_stability` | **0.7588** |
| **Car Loan** | `car_loan_ml_v4` | `monthly_income`, `dbr`, `car_ltv`, `credit_utilization`, `credit_history_length` | **0.6213** |
| **Home Loan** | `home_loan_ml_v4` | `monthly_income`, `dbr`, `asset_coverage`, `credit_history_length` | **0.6807** |
| **SME Lending** | `sme_lending_ml_v4` | `monthly_income`, `dbr`, `profit_margin`, `cash_flow_stability`, `credit_history_length` | **0.7032** |

### Retraining & Registration Commands
```bash
python apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving data/final apps/ai-core/app/models
python apps/ai-core/scripts/register_models.py
```
