# Open Finance Platform — 8 Provider Database Schemas

Each diagram below is the **catalog of provider schemas**. Which providers (Gallios domains) are fetched per use case is defined in [use case to db mapping.md](./use%20case%20to%20db%20mapping.md) and mirrored in `packages/use-case-config/use_case_config.json`. Deploy one database per institution using the matching domain template — see [HOLDER_DEPLOYMENT.md](./HOLDER_DEPLOYMENT.md).

| Provider (this doc) | Gallios `domain` |
|---|---|
| Commercial Bank Provider | `banking` |
| Credit Bureau Provider | `bureau` |
| Digital Wallet Provider | `wallet` |
| Utility Provider | `utility` |
| FBR Provider | `fbr` |
| Telco Provider | `telco` |
| Investment Provider | `investment` |
| E-Commerce Provider | `ecommerce` |

`customer_id` = individual, `business_id` = company, and where both appear on a table, exactly one is populated per record.

**Note:** Some columns listed in the use-case mapping are not yet present on these ERDs (e.g. bank `accounts.opened_date`, employment fields on `customers`). Treat the mapping as the pull wish-list; extend diagrams when fixtures/live adapters need those fields.

---

## 1. Commercial Bank Provider (Chapter 4)

```mermaid
erDiagram
    CUSTOMERS {
        uuid customer_id PK
        varchar cnic
        varchar first_name
        varchar last_name
        date date_of_birth
        varchar phone_number
        varchar email
        decimal annual_income_declared
    }
    BUSINESSES {
        uuid business_id PK
        varchar ntn
        varchar business_registration_number
        varchar business_name
        date incorporation_date
        varchar industry
        decimal annual_turnover_declared
    }
    ACCOUNTS {
        uuid account_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar account_number
        varchar account_type
        varchar currency
        varchar status
    }
    ACCOUNT_DAILY_BALANCE {
        uuid balance_id PK
        uuid account_id FK
        date balance_date
        decimal end_of_day_balance
    }
    MERCHANT_CATEGORIES {
        uuid category_id PK
        varchar category_name
    }
    MERCHANTS {
        uuid merchant_id PK
        varchar merchant_name
        uuid merchant_category_id FK
        varchar city
    }
    COUNTERPARTIES {
        uuid counterparty_id PK
        varchar counterparty_type
        varchar counterparty_name
    }
    TRANSACTIONS {
        uuid transaction_id PK
        uuid account_id FK
        uuid merchant_id FK
        uuid counterparty_id FK
        decimal amount
        varchar direction
        varchar transaction_type
    }
    CARDS {
        uuid card_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar card_type
        decimal credit_limit
        decimal outstanding_balance
    }
    LOANS {
        uuid loan_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar loan_type
        decimal approved_amount
        decimal outstanding_balance
    }
    LOAN_REPAYMENTS {
        uuid repayment_id PK
        uuid loan_id FK
        date installment_date
        decimal paid_amount
        int days_late
    }
    FIXED_DEPOSITS {
        uuid deposit_id PK
        uuid customer_id FK
        uuid business_id FK
        decimal principal_amount
        decimal maturity_amount
    }

    CUSTOMERS ||--o{ ACCOUNTS : owns
    BUSINESSES ||--o{ ACCOUNTS : owns
    ACCOUNTS ||--o{ ACCOUNT_DAILY_BALANCE : has
    ACCOUNTS ||--o{ TRANSACTIONS : has
    MERCHANTS ||--o{ TRANSACTIONS : receives
    MERCHANT_CATEGORIES ||--o{ MERCHANTS : categorizes
    COUNTERPARTIES ||--o{ TRANSACTIONS : involved_in
    CUSTOMERS ||--o{ CARDS : holds
    BUSINESSES ||--o{ CARDS : holds
    CUSTOMERS ||--o{ LOANS : takes
    BUSINESSES ||--o{ LOANS : takes
    LOANS ||--o{ LOAN_REPAYMENTS : has
    CUSTOMERS ||--o{ FIXED_DEPOSITS : holds
    BUSINESSES ||--o{ FIXED_DEPOSITS : holds
```

---

## 2. Credit Bureau Provider (Chapter 5)

```mermaid
erDiagram
    BORROWERS {
        uuid borrower_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar cnic
        date first_reported_date
    }
    LENDING_INSTITUTIONS {
        uuid institution_id PK
        varchar institution_name
        varchar institution_type
        varchar status
    }
    CREDIT_ACCOUNTS {
        uuid credit_account_id PK
        uuid borrower_id FK
        uuid institution_id FK
        varchar loan_type
        decimal outstanding_balance
        decimal credit_limit
        varchar account_status
    }
    REPAYMENT_HISTORY {
        uuid repayment_id PK
        uuid credit_account_id FK
        date installment_due_date
        decimal paid_amount
        int days_past_due
    }
    CREDIT_INQUIRIES {
        uuid inquiry_id PK
        uuid borrower_id FK
        uuid institution_id FK
        date inquiry_date
        varchar inquiry_type
    }
    DEFAULTS {
        uuid default_id PK
        uuid credit_account_id FK
        date default_date
        decimal default_amount
        varchar default_status
    }

    BORROWERS ||--o{ CREDIT_ACCOUNTS : holds
    LENDING_INSTITUTIONS ||--o{ CREDIT_ACCOUNTS : issues
    CREDIT_ACCOUNTS ||--o{ REPAYMENT_HISTORY : has
    BORROWERS ||--o{ CREDIT_INQUIRIES : has
    CREDIT_ACCOUNTS ||--o{ DEFAULTS : may_have
```

---

## 3. Digital Wallet Provider (Chapter 6)

```mermaid
erDiagram
    WALLET_CUSTOMERS {
        uuid wallet_customer_id PK
        uuid customer_id FK
        varchar mobile_number
        varchar wallet_status
        varchar kyc_level
    }
    WALLETS {
        uuid wallet_id PK
        uuid wallet_customer_id FK
        varchar wallet_type
        varchar currency
        varchar wallet_status
    }
    MERCHANT_CATEGORIES {
        uuid category_id PK
        varchar category_name
    }
    WALLET_MERCHANTS {
        uuid merchant_id PK
        varchar merchant_name
        uuid category_id FK
        varchar city
    }
    WALLET_TRANSACTIONS {
        uuid transaction_id PK
        uuid wallet_id FK
        uuid merchant_id FK
        varchar transaction_type
        decimal amount
        varchar direction
    }

    WALLET_CUSTOMERS ||--o{ WALLETS : owns
    WALLETS ||--o{ WALLET_TRANSACTIONS : has
    WALLET_MERCHANTS ||--o{ WALLET_TRANSACTIONS : receives
    MERCHANT_CATEGORIES ||--o{ WALLET_MERCHANTS : categorizes
```

*Note: wallets remain consumer-only in this PoC — no `business_id` field yet (documented as an optional future addition).*

---

## 4. Utility Provider (Chapter 7)

```mermaid
erDiagram
    UTILITY_CUSTOMERS {
        uuid utility_customer_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar customer_name
    }
    UTILITY_SERVICES {
        uuid service_id PK
        varchar service_name
    }
    UTILITY_ACCOUNTS {
        uuid utility_account_id PK
        uuid utility_customer_id FK
        uuid service_id FK
        varchar account_number
        varchar account_status
    }
    MONTHLY_BILLS {
        uuid bill_id PK
        uuid utility_account_id FK
        date billing_month
        decimal bill_amount
        decimal arrears_amount
    }
    BILL_PAYMENTS {
        uuid payment_id PK
        uuid bill_id FK
        date payment_date
        decimal paid_amount
    }

    UTILITY_CUSTOMERS ||--o{ UTILITY_ACCOUNTS : owns
    UTILITY_SERVICES ||--o{ UTILITY_ACCOUNTS : provides
    UTILITY_ACCOUNTS ||--o{ MONTHLY_BILLS : generates
    MONTHLY_BILLS ||--o{ BILL_PAYMENTS : paid_by
```

---

## 5. FBR Provider (Chapter 8)

```mermaid
erDiagram
    TAXPAYERS {
        uuid taxpayer_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar ntn
        varchar taxpayer_type
        varchar tax_status
    }
    TAX_RETURNS {
        uuid return_id PK
        uuid taxpayer_id FK
        int tax_year
        decimal declared_income
        decimal tax_paid
        varchar filing_status
    }
    TAX_PAYMENTS {
        uuid payment_id PK
        uuid return_id FK
        date payment_date
        decimal payment_amount
    }
    BUSINESS_REGISTRATIONS {
        uuid registration_id PK
        uuid taxpayer_id FK
        varchar business_name
        varchar business_type
        varchar business_status
    }
    SALES_TAX_PROFILES {
        uuid profile_id PK
        uuid registration_id FK
        bool sales_tax_registered
        decimal annual_taxable_sales
    }

    TAXPAYERS ||--o{ TAX_RETURNS : files
    TAX_RETURNS ||--o{ TAX_PAYMENTS : has
    TAXPAYERS ||--o{ BUSINESS_REGISTRATIONS : may_have
    BUSINESS_REGISTRATIONS ||--o{ SALES_TAX_PROFILES : has
```

---

## 6. Telco Provider (Chapter 9)

```mermaid
erDiagram
    SUBSCRIBERS {
        uuid subscriber_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar mobile_number
        varchar subscriber_status
    }
    MOBILE_CONNECTIONS {
        uuid connection_id PK
        uuid subscriber_id FK
        varchar connection_type
        varchar current_plan
    }
    RECHARGE_HISTORY {
        uuid recharge_id PK
        uuid connection_id FK
        date recharge_date
        decimal recharge_amount
    }
    MONTHLY_POSTPAID_BILLS {
        uuid bill_id PK
        uuid connection_id FK
        date billing_month
        decimal bill_amount
        decimal outstanding_amount
    }
    DEVICE_HISTORY {
        uuid device_history_id PK
        uuid connection_id FK
        varchar imei
        varchar manufacturer
    }

    SUBSCRIBERS ||--o{ MOBILE_CONNECTIONS : has
    MOBILE_CONNECTIONS ||--o{ RECHARGE_HISTORY : has
    MOBILE_CONNECTIONS ||--o{ MONTHLY_POSTPAID_BILLS : has
    MOBILE_CONNECTIONS ||--o{ DEVICE_HISTORY : has
```

---

## 7. Investment Provider (Chapter 10)

```mermaid
erDiagram
    INVESTORS {
        uuid investor_id PK
        uuid customer_id FK
        uuid business_id FK
        varchar investor_status
    }
    INVESTMENT_ACCOUNTS {
        uuid investment_account_id PK
        uuid investor_id FK
        varchar account_type
        varchar account_status
    }
    INVESTMENT_PRODUCTS {
        uuid product_id PK
        varchar product_name
        varchar product_type
        varchar risk_category
    }
    INVESTMENT_HOLDINGS {
        uuid holding_id PK
        uuid investment_account_id FK
        uuid product_id FK
        decimal units_owned
        decimal market_value
    }
    INVESTMENT_TRANSACTIONS {
        uuid transaction_id PK
        uuid investment_account_id FK
        uuid product_id FK
        varchar transaction_type
        decimal total_amount
    }
    DIVIDEND_PAYMENTS {
        uuid dividend_id PK
        uuid holding_id FK
        date payment_date
        decimal dividend_amount
    }

    INVESTORS ||--o{ INVESTMENT_ACCOUNTS : owns
    INVESTMENT_ACCOUNTS ||--o{ INVESTMENT_HOLDINGS : holds
    INVESTMENT_PRODUCTS ||--o{ INVESTMENT_HOLDINGS : is_held_as
    INVESTMENT_ACCOUNTS ||--o{ INVESTMENT_TRANSACTIONS : has
    INVESTMENT_PRODUCTS ||--o{ INVESTMENT_TRANSACTIONS : traded_in
    INVESTMENT_HOLDINGS ||--o{ DIVIDEND_PAYMENTS : generates
```

---

## 8. E-Commerce Provider (Chapter 11)

```mermaid
erDiagram
    MERCHANTS {
        uuid merchant_id PK
        uuid business_id FK
        varchar merchant_name
        varchar merchant_status
    }
    STORES {
        uuid store_id PK
        uuid merchant_id FK
        varchar platform_name
        varchar store_name
    }
    PRODUCTS {
        uuid product_id PK
        uuid store_id FK
        varchar product_name
        decimal unit_price
    }
    CUSTOMERS {
        uuid customer_id PK
        date first_order_date
    }
    ORDERS {
        uuid order_id PK
        uuid store_id FK
        uuid customer_id FK
        varchar order_status
        decimal total_amount
    }
    ORDER_ITEMS {
        uuid order_item_id PK
        uuid order_id FK
        uuid product_id FK
        int quantity
        decimal line_total
    }
    PAYMENTS {
        uuid payment_id PK
        uuid order_id FK
        varchar payment_method
        decimal paid_amount
    }
    REFUNDS {
        uuid refund_id PK
        uuid order_id FK
        decimal refund_amount
    }

    MERCHANTS ||--o{ STORES : operates
    STORES ||--o{ PRODUCTS : lists
    STORES ||--o{ ORDERS : receives
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--o{ ORDER_ITEMS : contains
    PRODUCTS ||--o{ ORDER_ITEMS : included_in
    ORDERS ||--o{ PAYMENTS : paid_by
    ORDERS ||--o{ REFUNDS : may_have
```

*Note: here `merchants` (businesses selling) use `business_id`, while `customers` (buyers) use `customer_id` — they are deliberately never merged, per the migration.*
