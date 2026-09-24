# Use case → provider DB mapping

**Authority:** Column-level pull lists per scoring use case.  
**Gallios domain keys:** [packages/use-case-config/use_case_config.json](../packages/use-case-config/use_case_config.json) must match the provider set in each section below.  
**Schemas:** [provider_db_diagrams.md](./provider_db_diagrams.md)

| Provider DB (this doc) | Gallios `domain` |
|---|---|
| Commercial Bank Provider | `banking` |
| Digital Wallet Provider | `wallet` |
| Credit Bureau Provider | `bureau` |
| Telco Provider | `telco` |
| Utility Provider | `utility` |
| Investment Provider | `investment` |
| FBR Provider | `fbr` |
| E-Commerce Provider | `ecommerce` |

| Use case | Gallios domains (`USE_CASE_CONFIG`) |
|---|---|
| BNPL | `banking`, `wallet`, `bureau`, `telco` |
| Car loan | `banking`, `bureau`, `fbr` |
| Home loan | `banking`, `bureau`, `fbr`, `utility`, `investment` |
| SME lending | `banking`, `bureau`, `fbr`, `ecommerce`, `utility` |

---

## 1. BNPL

| DB | Table | Columns |
|---|---|---|
| Digital Wallet Provider | `wallet_customers` | `wallet_status`, `kyc_level`, `registration_date` |
| Digital Wallet Provider | `wallets` | `wallet_type`, `wallet_status`, `currency` |
| Digital Wallet Provider | `wallet_transactions` | `amount`, `direction`, `transaction_type`, `transaction_date`, `payment_channel` |
| Digital Wallet Provider | `wallet_merchants` | `merchant_id` |
| Telco Provider | `subscribers` | `registration_date`, `subscriber_status` |
| Telco Provider | `recharge_history` | `recharge_date`, `recharge_amount`, `recharge_channel` |
| Telco Provider | `monthly_postpaid_bills` | `bill_amount`, `due_date`, `payment_date`, `outstanding_amount` |
| Commercial Bank Provider | `accounts` | `opened_date`, `status` |
| Commercial Bank Provider | `account_daily_balance` | `end_of_day_balance`, `balance_date` |
| Commercial Bank Provider | `transactions` | `amount`, `direction`, `transaction_type`, `transaction_date`, `payment_channel` |
| Commercial Bank Provider | `cards` | `outstanding_balance`, `credit_limit`, `minimum_due`, `due_date`, `card_status` |
| Credit Bureau Provider | `credit_accounts` | `outstanding_balance`, `credit_limit`, `account_status` |
| Credit Bureau Provider | `repayment_history` | `days_past_due`, `payment_date` |
| Credit Bureau Provider | `credit_inquiries` | `inquiry_date`, `inquiry_type` |
| Credit Bureau Provider | `defaults` | `default_status` |

---

## 2. Car Loan

| DB | Table | Columns |
|---|---|---|
| Commercial Bank Provider | `customers` | `annual_income_declared`, `employment_type`, `employment_start_date`, `occupation`, `employer_name` |
| Commercial Bank Provider | `accounts` | `opened_date`, `status` |
| Commercial Bank Provider | `account_daily_balance` | `end_of_day_balance` |
| Commercial Bank Provider | `transactions` | `amount`, `direction`, `transaction_type` |
| Commercial Bank Provider | `loans` | `outstanding_balance`, `monthly_installment`, `status`, `loan_type` |
| Commercial Bank Provider | `cards` | `outstanding_balance`, `credit_limit` |
| Commercial Bank Provider | `fixed_deposits` | `principal_amount`, `maturity_amount` |
| Credit Bureau Provider | `credit_accounts` | `loan_type`, `outstanding_balance`, `credit_limit`, `monthly_installment`, `account_status`, `opened_date`, `secured_flag` |
| Credit Bureau Provider | `repayment_history` | `days_past_due`, `paid_amount` |
| Credit Bureau Provider | `defaults` | `default_status`, `default_amount` |
| Credit Bureau Provider | `credit_inquiries` | `inquiry_date`, `inquiry_type` |
| FBR Provider | `tax_returns` | `declared_income`, `tax_paid`, `filing_status` |

---

## 3. Home Loan

| DB | Table | Columns |
|---|---|---|
| Commercial Bank Provider | `customers` | `annual_income_declared`, `employment_start_date`, `employment_type`, `marital_status` |
| Commercial Bank Provider | `accounts` | `opened_date`, `status` |
| Commercial Bank Provider | `account_daily_balance` | `end_of_day_balance` |
| Commercial Bank Provider | `transactions` | `transaction_type`, `amount` |
| Commercial Bank Provider | `fixed_deposits` | `principal_amount`, `maturity_amount`, `interest_rate` |
| Commercial Bank Provider | `loans` | `outstanding_balance`, `monthly_installment` |
| Credit Bureau Provider | `credit_accounts` | `opened_date`, `outstanding_balance`, `credit_limit`, `account_status` |
| Credit Bureau Provider | `repayment_history` | `days_past_due` |
| Credit Bureau Provider | `defaults` | `default_status`, `default_date` |
| Credit Bureau Provider | `credit_inquiries` | `inquiry_date` |
| FBR Provider | `tax_returns` | `declared_income`, `taxable_income`, `tax_paid`, `filing_status`, `filing_date` |
| Utility Provider | `monthly_bills` | `bill_amount`, `due_date`, `arrears_amount` |
| Utility Provider | `bill_payments` | `payment_date`, `paid_amount` |
| Investment Provider | `investment_holdings` | `market_value` |
| Investment Provider | `dividend_payments` | `dividend_amount` |

---

## 4. SME Lending

| DB | Table | Columns |
|---|---|---|
| Commercial Bank Provider | `businesses` | `annual_turnover_declared`, `incorporation_date`, `industry`, `legal_structure` |
| Commercial Bank Provider | `accounts` (business_id populated) | `opened_date`, `status` |
| Commercial Bank Provider | `account_daily_balance` | `end_of_day_balance` |
| Commercial Bank Provider | `transactions` | `transaction_type`, `amount` |
| Commercial Bank Provider | `loans` (business_id populated) | `outstanding_balance`, `monthly_installment`, `status` |
| Commercial Bank Provider | `cards` (business_id populated) | `outstanding_balance`, `credit_limit` |
| FBR Provider | `taxpayers` | `taxpayer_type`, `tax_status` |
| FBR Provider | `business_registrations` | `business_name`, `business_type`, `registration_date`, `business_status`, `industry_sector` |
| FBR Provider | `sales_tax_profiles` | `sales_tax_registered`, `gst_registration_date`, `annual_taxable_sales`, `annual_sales_tax_paid` |
| FBR Provider | `tax_returns` | `declared_income`, `taxable_income`, `tax_paid`, `filing_status` |
| E-Commerce Provider | `merchants` | `merchant_status`, `registration_date` |
| E-Commerce Provider | `orders` | `total_amount`, `order_status`, `order_date` |
| E-Commerce Provider | `refunds` | `refund_amount` |
| E-Commerce Provider | `payments` | `payment_status` |
| Credit Bureau Provider | `credit_accounts` (business borrower) | `outstanding_balance`, `credit_limit`, `account_status`, `opened_date` |
| Credit Bureau Provider | `repayment_history` | `days_past_due` |
| Credit Bureau Provider | `defaults` | `default_status` |
| Credit Bureau Provider | `credit_inquiries` | `inquiry_date` |
| Utility Provider | `monthly_bills` (business_id) | `bill_amount`, `arrears_amount` |
| Utility Provider | `bill_payments` | `payment_date`, `paid_amount` |

**Non-DB, applicant-submitted (SME Applicant Financial Documents — not a database, no schema):** `Total Assets`, `Current Assets`, `Total Liabilities`, `Current Liabilities`, `Shareholder Equity`, `Total Revenue`, `Net Profit`, `Operating Cash Flow`, plus AR/AP aging buckets (`Current`, `30-Day`, `60-Day`, `90+ Day`).
