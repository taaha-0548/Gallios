# Open Finance Platform Technical Design Specification

**Version:** 1.0 (Draft)

## Purpose

This document is the single source of truth for the Open Finance PoC.

Goals:

-   Define provider capabilities.
-   Define provider database schemas.
-   Define aggregation logic.
-   Define AI feature catalog.
-   Define mock datasets.
-   Define API contracts.

------------------------------------------------------------------------

# Table of Contents

1.  System Overview
2.  Architecture
3.  Provider Capability Matrix
4.  Commercial Banking Provider
5.  Credit Bureau Provider
6.  Digital Wallet Provider
7.  Utility Provider
8.  FBR Provider
9.  Telco Provider
10. Investment Provider
11. E-Commerce Provider
12. Non-Provider Application-Time Data (SME Financials, Vehicle Collateral, Property Collateral)
13. Aggregation Engine
14. AI Feature Catalog
15. Mock Data Specification
16. API Contracts
17. Appendix

------------------------------------------------------------------------

# Chapter 1 -- System Overview

## Scope

The PoC simulates an Open Finance Aggregator.

The platform aggregates data from multiple provider categories and
exposes a unified Open API to fintechs for:

-   BNPL
-   Car Loan
-   Home Loan
-   SME Lending

The platform **does not make lending decisions**. It produces normalized
customer/business data and derived features for AI scoring agents.

------------------------------------------------------------------------

# Chapter 2 -- High-Level Architecture

``` text
Fintech
    │
    ▼
NestJS Core (Open Finance API)
    │
    ├── Bank Connector
    ├── Credit Bureau Connector
    ├── Wallet Connector
    ├── Utility Connector
    ├── FBR Connector
    ├── Telco Connector
    ├── Investment Connector
    └── Ecommerce Connector
             │
             ▼
    Aggregation Layer
             │
             ▼
          AI Core
             │
     ├── BNPL Agent
     ├── Auto Loan Agent
     ├── Home Loan Agent
     └── SME Lending Agent
             │
             ▼
          NestJS Core
             │
             ▼
          Fintech
```

------------------------------------------------------------------------

# Chapter 3 -- Provider Capability Matrix (Draft)

  Provider           BNPL   Auto   Home   SME  Priority
  ----------------- ------ ------ ------ ----- ----------
  Commercial Bank     ✅     ✅     ✅    ✅   Critical
  Credit Bureau       ✅     ✅     ✅    ✅   Critical
  Wallet              ✅     ◐      ◐      ◐   High
  Utility             ◐      ◐      ✅    ✅   Medium
  FBR                 ❌     ◐      ✅    ✅   High
  Ecommerce           ◐     ❌     ❌    ✅   High
  Telco               ◐      ◐      ◐      ◐   Low
  Investment          ❌     ◐      ◐      ◐   Low

------------------------------------------------------------------------

Chapter 3 --- Canonical IDs

customer_id business_id provider_id account_id loan_id transaction_id

These IDs link records across all provider databases.

# Chapter 4 — Commercial Bank Provider

---

# 4.1 Purpose

The Commercial Bank Provider is the most important provider in the Open Finance ecosystem.

Data Owner

Commercial Bank

It represents traditional banks such as:

- HBL
- UBL
- Meezan Bank
- MCB
- Allied Bank
- Bank Alfalah
- Faysal Bank
- Askari Bank
- Standard Chartered
- JS Bank

Each bank exposes the same logical schema.

The purpose of this provider is to expose an entity's financial relationship with the bank.

An entity may be either:

- Individual Customer
- Business Customer

The provider exposes:

- Identity
- Accounts
- Transactions
- Loans
- Credit Cards
- Fixed Deposits

This provider contributes data to all lending products:

- BNPL
- Car Loan
- Home Loan
- SME Lending

---

# 4.2 Provider Instances

For the PoC, create five commercial bank instances.

| Provider ID | Bank |
|------------|------|
| BANK001 | HBL |
| BANK002 | Meezan Bank |
| BANK003 | UBL |
| BANK004 | MCB |
| BANK005 | Bank Alfalah |

Each instance uses the same schema.

Only the data differs.

---

# 4.3 Database Schema

## Tables

1. customers
2. businesses
3. accounts
4. account_daily_balance
5. merchant_categories
6. merchants
7. counterparties
8. transactions
9. cards
10. loans
11. loan_repayments
12. fixed_deposits

The `customers` table represents Individual Customers only.

The `businesses` table represents Business Customers only.

A Business must not be modeled as a Customer.

---

# 4.4 Entity Relationship Diagram

customers

↓

accounts

businesses

↓

accounts

accounts

↓

account_daily_balance

↓

transactions

↓

merchants

↓

merchant_categories

transactions

↓

counterparties

customers

↓

cards

businesses

↓

cards

customers

↓

loans

businesses

↓

loans

↓

loan_repayments

customers

↓

fixed_deposits

businesses

↓

fixed_deposits

---

# 4.5 Table Definitions

## customers

Contains only individuals.

Primary Key

customer_id

| Column | Type |
|---------|------|
| customer_id | UUID |
| cnic | VARCHAR(15) |
| first_name | VARCHAR(100) |
| last_name | VARCHAR(100) |
| date_of_birth | DATE |
| gender | ENUM |
| marital_status | ENUM |
| phone_number | VARCHAR |
| email | VARCHAR |
| address | TEXT |
| occupation | VARCHAR NULL |
| employer_name | VARCHAR NULL |
| employment_type | ENUM NULL |
| employment_start_date | DATE NULL |
| annual_income_declared | DECIMAL NULL |
| created_at | TIMESTAMP |

---

## businesses

Contains only businesses.

Primary Key

business_id

| Column | Type |
|---------|------|
| business_id | UUID |
| ntn | VARCHAR(20) |
| business_registration_number | VARCHAR(50) |
| business_name | VARCHAR(255) |
| incorporation_date | DATE |
| legal_structure | ENUM |
| industry | VARCHAR |
| phone_number | VARCHAR |
| email | VARCHAR |
| registered_address | TEXT |
| annual_turnover_declared | DECIMAL |
| created_at | TIMESTAMP |

---

## accounts

Primary Key

account_id

Foreign Keys

customer_id (Nullable)

business_id (Nullable)

Exactly one of customer_id or business_id is populated.

| Column | Type |
|---------|------|
| account_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| account_number | VARCHAR |
| account_type | ENUM(Current,Savings,Foreign,Business) |
| currency | VARCHAR(3) |
| opened_date | DATE |
| status | ENUM |

Business accounts use the same schema as individual accounts.

---

## account_daily_balance

Stores one balance snapshot per account per day.

Primary Key

balance_id

Foreign Key

account_id

| Column | Type |
|---------|------|
| balance_id | UUID |
| account_id | UUID |
| balance_date | DATE |
| end_of_day_balance | DECIMAL |

---

## merchant_categories

Primary Key

category_id

| Column | Type |
|---------|------|
| category_id | UUID |
| category_name | VARCHAR |

Example Values

- Grocery
- Fuel
- Restaurant
- Utility
- Healthcare
- Pharmacy
- Education
- Telecom
- Insurance
- Government
- Entertainment
- Travel
- Investment
- Salary
- ATM
- Bank Transfer

---

## merchants

Primary Key

merchant_id

Foreign Key

merchant_category_id

| Column | Type |
|---------|------|
| merchant_id | UUID |
| merchant_name | VARCHAR |
| merchant_category_id | UUID |
| country | VARCHAR |
| city | VARCHAR |
| status | ENUM |

---

## counterparties

Primary Key

counterparty_id

| Column | Type |
|---------|------|
| counterparty_id | UUID |
| counterparty_type | ENUM(Customer,Business,Merchant,Employer,Utility,Government,Bank,Wallet,Other) |
| counterparty_name | VARCHAR |
| provider_name | VARCHAR |

---

## transactions

Primary Key

transaction_id

Foreign Keys

account_id

merchant_id (Nullable)

counterparty_id (Nullable)

| Column | Type |
|---------|------|
| transaction_id | UUID |
| account_id | UUID |
| merchant_id | UUID NULL |
| counterparty_id | UUID NULL |
| transaction_date | TIMESTAMP |
| amount | DECIMAL |
| direction | ENUM(CREDIT,DEBIT) |
| transaction_type | ENUM |
| payment_channel | ENUM |
| description | TEXT |
| running_balance | DECIMAL |

Transaction Type Examples

- Salary
- Business Revenue
- Utility
- Transfer
- Cash Deposit
- Cash Withdrawal
- Loan EMI
- Card Payment
- POS Purchase
- QR Payment
- Online Purchase
- ATM Withdrawal
- ATM Deposit

---

## cards

Primary Key

card_id

Foreign Keys

customer_id (Nullable)

business_id (Nullable)

Exactly one of customer_id or business_id is populated.

| Column | Type |
|---------|------|
| card_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| card_type | ENUM(Debit,Credit) |
| issued_date | DATE |
| expiry_date | DATE |
| credit_limit | DECIMAL |
| outstanding_balance | DECIMAL |
| minimum_due | DECIMAL |
| due_date | DATE |
| card_status | ENUM |

Cards may belong to either Individual Customers or Business Customers.

---

## loans

Primary Key

loan_id

Foreign Keys

customer_id (Nullable)

business_id (Nullable)

Exactly one of customer_id or business_id is populated.

| Column | Type |
|---------|------|
| loan_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| loan_type | ENUM(Personal,Auto,Mortgage,SME,Education) |
| approved_amount | DECIMAL |
| outstanding_balance | DECIMAL |
| interest_rate | DECIMAL |
| monthly_installment | DECIMAL |
| start_date | DATE |
| maturity_date | DATE |
| status | ENUM |

Loans may belong to either Individual Customers or Business Customers.

---

## loan_repayments

Primary Key

repayment_id

Foreign Key

loan_id

| Column | Type |
|---------|------|
| repayment_id | UUID |
| loan_id | UUID |
| installment_date | DATE |
| due_amount | DECIMAL |
| paid_amount | DECIMAL |
| payment_date | DATE |
| days_late | INTEGER |

---

## fixed_deposits

Primary Key

deposit_id

Foreign Keys

customer_id (Nullable)

business_id (Nullable)

Exactly one of customer_id or business_id is populated.

| Column | Type |
|---------|------|
| deposit_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| principal_amount | DECIMAL |
| interest_rate | DECIMAL |
| start_date | DATE |
| maturity_date | DATE |
| maturity_amount | DECIMAL |

Fixed Deposits may belong to either Individual Customers or Business Customers.

---

# 4.6 Exposed Attributes

## Customer

### Individual Customer

- CNIC
- First Name
- Last Name
- Date of Birth
- Age
- Gender
- Marital Status
- Phone Number
- Email
- Address
- Occupation
- Employer
- Employment Type
- Employment Start Date
- Annual Declared Income

---

### Business Customer

- Business Registration Number
- NTN
- Business Name
- Incorporation Date
- Business Age
- Industry
- Legal Structure
- Phone Number
- Email
- Registered Address
- Annual Declared Turnover

---

## Accounts

- Account Type
- Currency
- Account Open Date
- Account Status

---

## Daily Balance

- End Of Day Balance

---

## Transactions

- Amount
- Credit / Debit
- Transaction Date
- Transaction Type
- Payment Channel
- Merchant
- Merchant Category
- Counterparty

---

## Cards

- Credit Limit
- Outstanding Balance
- Minimum Due
- Due Date

---

## Loans

- Loan Amount
- Outstanding Balance
- Interest Rate
- Monthly Installment
- Loan Type

---

## Fixed Deposits

- Principal Amount
- Interest Rate
- Maturity Amount

---

# 4.7 Derived Variables

## Individual Customers

### Average Monthly Income

Formula

SUM(Salary Credits)

/

Number Of Months

Source

transactions

Filter

transaction_type = Salary

---

### Income Stability

Formula

1 -

(

STDDEV(Monthly Salary)

/

AVG(Monthly Salary)

)

---

### Average Monthly Expense

Formula

SUM(All Debit Transactions)

/

Number Of Months

---

### Net Cash Flow

Formula

Monthly Credits

-

Monthly Debits

---

### Savings Rate

Formula

Net Cash Flow

/

Monthly Income

---

### Expense Ratio

Formula

Monthly Expenses

/

Monthly Income

---

### Income Growth Rate

Formula

(Current Month Income - Previous Month Income)

/

Previous Month Income

---

### Expense Growth Rate

Formula

(Current Month Expense - Previous Month Expense)

/

Previous Month Expense

---

### Deposit-to-Income Ratio

Formula

Total Fixed Deposit Value

/

Annual Declared Income

---

### Salary Regularity

Formula

Months With Salary Credit

/

Months Analysed

---

### Employer Stability

Formula

COUNT(DISTINCT Salary Counterparties)

during the analysis period

---

## Business Customers

### Average Monthly Business Revenue

Formula

SUM(Business Revenue Credits)

/

Number Of Months

Source

transactions

Filter

transaction_type = Business Revenue

---

### Revenue Stability

Formula

1 -

(

STDDEV(Monthly Business Revenue)

/

AVG(Monthly Business Revenue)

)

---

### Average Monthly Business Expense

Formula

SUM(All Debit Transactions)

/

Number Of Months

---

### Net Business Cash Flow

Formula

Monthly Credits

-

Monthly Debits

---

### Revenue Growth Rate

Formula

(Current Month Revenue - Previous Month Revenue)

/

Previous Month Revenue

---

### Business Expense Growth Rate

Formula

(Current Month Expense - Previous Month Expense)

/

Previous Month Expense

---

### Deposit-to-Turnover Ratio

Formula

Total Fixed Deposit Value

/

Annual Declared Turnover

---

### Business Revenue Regularity

Formula

Months With Business Revenue

/

Months Analysed

---

## Common Derived Variables

### Average Daily Balance

Formula

SUM(End Of Day Balance)

/

Number Of Days

Source

account_daily_balance

---

### Average Monthly Balance

Formula

SUM(Monthly Average Daily Balance)

/

Number Of Months

---

### Credit Utilization

Formula

Outstanding Credit

/

Credit Limit

Source

cards

---

### Total Existing Debt

Formula

SUM(Outstanding Loan Balance)

Source

loans

---

### Monthly Debt Obligation

Formula

SUM(Monthly Installments)

Source

loans

---

### Cash Buffer (Months)

Formula

Latest End Of Day Balance

/

Average Monthly Expense

---

### Transaction Frequency

Formula

Total Transactions

/

Number Of Months

---

### Merchant Diversity

Formula

COUNT(DISTINCT merchant_id)

---

### Merchant Concentration Ratio

Formula

Largest Merchant Spend

/

Total Spend

---

### Merchant Category Distribution

Formula

Category Spend

/

Total Spend

---

### Utility Payment Consistency

Formula

Months With Utility Payments

/

Months Analysed

---

### ATM Withdrawal Ratio

Formula

ATM Withdrawal Amount

/

Total Debit Amount

---

### Digital Payment Ratio

Formula

Digital Payment Amount

/

Total Debit Amount

Digital Payments Include

- QR
- POS
- Online
- Wallet Transfer

---

### Wallet Dependency Ratio

Formula

Wallet Transfer Amount

/

Total Debit Amount

---

### Loan Repayment Ratio

Formula

Paid Installments

/

Total Due Installments

Source

loan_repayments

---

### Average Repayment Delay

Formula

SUM(Days Late)

/

Number Of Installments

# 4.8 Lending Products Using Bank Data

## Individual Customers

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Income | ✓ | ✓ | ✓ | ○ |
| Income Stability | ✓ | ✓ | ✓ | ○ |
| Expense Ratio | ✓ | ✓ | ✓ | ○ |
| Cash Flow | ✓ | ✓ | ✓ | ○ |
| Existing Loans | ✓ | ✓ | ✓ | ○ |
| Credit Card Usage | ✓ | ✓ | ✓ | ○ |
| Fixed Deposits | ○ | ○ | ✓ | ○ |
| Repayment Behaviour | ✓ | ✓ | ✓ | ○ |
| Average Balance | ✓ | ✓ | ✓ | ○ |
| Merchant Behaviour | ✓ | ○ | ○ | ○ |

---

## Business Customers

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Business Revenue | ○ | ○ | ○ | ✓ |
| Revenue Stability | ○ | ○ | ○ | ✓ |
| Business Cash Flow | ○ | ○ | ○ | ✓ |
| Existing Loans | ○ | ○ | ○ | ✓ |
| Credit Utilization | ○ | ○ | ○ | ✓ |
| Average Balance | ○ | ○ | ○ | ✓ |
| Fixed Deposits | ○ | ○ | ○ | ○ |
| Repayment Behaviour | ○ | ○ | ○ | ✓ |
| Merchant Behaviour | ○ | ○ | ○ | ✓ |
| Transaction Behaviour | ○ | ○ | ○ | ✓ |

Legend

✓ Required

○ Optional

---

# 4.9 Mock Data Requirements

Provider Instances

5 Banks

Individual Customers per Bank

100

Business Customers per Bank

30

Accounts

260

Daily Balance Records

189,800

Merchant Categories

15

Merchants

500

Counterparties

900

Transactions

20,000

Cards

180

Loans

180

Loan Repayments

2,200

Fixed Deposits

60

History

24 Months

Currency

PKR

Customer Overlap Between Banks

30%

Business Overlap Between Banks

20%

Customer overlap simulates individuals maintaining relationships with multiple banks.

Business overlap simulates companies maintaining banking relationships with multiple commercial banks, enabling cross-bank aggregation for SME lending within the PoC.

--------------------------------------------------------------------------------------------------------------------------------

# Chapter 5 — Credit Bureau Provider

---

# 5.1 Purpose

The Credit Bureau Provider maintains a consolidated view of a customer's borrowing
history across multiple financial institutions.

Unlike commercial banks, which only know about products issued by themselves,
the Credit Bureau aggregates credit information from all participating lenders.

This provider is responsible for exposing:

- Existing credit obligations
- Historical loans
- Repayment behavior
- Defaults
- Delinquencies
- Credit inquiries

This provider contributes to:

- BNPL
- Car Loan
- Home Loan
- SME Lending

---

# 5.2 Provider Instances

For the PoC, only **one** Credit Bureau instance is required.

Example:

| Provider ID | Provider |
|------------|----------|
| CB001 | National Credit Bureau |

Unlike banks, multiple bureau instances are unnecessary for this PoC because
the bureau already represents consolidated market information.

---

# 5.3 Database Schema

## Tables

1. borrowers
2. lending_institutions
3. credit_accounts
4. repayment_history
5. credit_inquiries
6. defaults

---

# 5.4 Entity Relationship Diagram

borrowers

↓

credit_accounts

↓

repayment_history

borrowers

↓

credit_inquiries

borrowers

↓

defaults

credit_accounts

↓

lending_institutions

---

# 5.5 Table Definitions

## borrowers

A borrower may be a customer or a business.

Primary Key

borrower_id

| Column | Type |
|---------|------|
| borrower_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| cnic | VARCHAR(15) NULL |
| first_reported_date | DATE |
| last_updated_date | DATE |

Notes

Exactly one of customer_id or business_id is populated.

customer_id links this provider to the Open Finance canonical individual customer.

business_id links this provider to the Open Finance canonical business.

---

## lending_institutions

Primary Key

institution_id

| Column | Type |
|---------|------|
| institution_id | UUID |
| institution_name | VARCHAR |
| institution_type | ENUM(Bank,Microfinance,Digital Bank,Leasing,Finance Company) |
| regulator | VARCHAR |
| status | ENUM(Active,Inactive) |

Examples

- HBL
- Meezan Bank
- UBL
- MCB
- Bank Alfalah
- NRSP
- Khushhali Bank

---

## credit_accounts

Primary Key

credit_account_id

Foreign Keys

borrower_id

institution_id

| Column | Type |
|---------|------|
| credit_account_id | UUID |
| borrower_id | UUID |
| institution_id | UUID |
| account_number | VARCHAR |
| loan_type | ENUM(Personal,Auto,Home,SME,Credit Card,Microfinance,Education) |
| secured_flag | BOOLEAN |
| approved_amount | DECIMAL |
| outstanding_balance | DECIMAL |
| credit_limit | DECIMAL |
| monthly_installment | DECIMAL |
| interest_rate | DECIMAL |
| account_status | ENUM(Active,Closed,Written Off,Defaulted) |
| opened_date | DATE |
| closed_date | DATE NULL |

Notes

For loans,

credit_limit is NULL.

For credit cards,

approved_amount is NULL.

---

## repayment_history

Primary Key

repayment_id

Foreign Key

credit_account_id

| Column | Type |
|---------|------|
| repayment_id | UUID |
| credit_account_id | UUID |
| installment_due_date | DATE |
| installment_amount | DECIMAL |
| payment_date | DATE |
| paid_amount | DECIMAL |
| days_past_due | INTEGER |

---

## credit_inquiries

Primary Key

inquiry_id

Foreign Key

borrower_id

| Column | Type |
|---------|------|
| inquiry_id | UUID |
| borrower_id | UUID |
| institution_id | UUID |
| inquiry_date | DATE |
| inquiry_type | ENUM(Hard,Soft) |
| product_type | ENUM(BNPL,Personal Loan,Auto Loan,Mortgage,SME,Credit Card) |

---

## defaults

Primary Key

default_id

Foreign Key

credit_account_id

| Column | Type |
|---------|------|
| default_id | UUID |
| credit_account_id | UUID |
| default_date | DATE |
| default_amount | DECIMAL |
| recovered_amount | DECIMAL |
| settlement_date | DATE NULL |
| default_status | ENUM(Open,Settled,Written Off) |

---

# 5.6 Exposed Attributes

## Borrower

- First Reported Date
- Last Updated Date

---

## Credit Accounts

- Loan Type
- Approved Amount
- Outstanding Balance
- Credit Limit
- Interest Rate
- Monthly Installment
- Account Status
- Open Date
- Close Date
- Secured Flag

---

## Repayment History

- Installment Amount
- Payment Date
- Paid Amount
- Days Past Due

---

## Credit Inquiries

- Inquiry Date
- Inquiry Type
- Product Type
- Lending Institution

---

## Defaults

- Default Amount
- Recovery Amount
- Settlement Date
- Default Status

---

# 5.7 Derived Variables

---

## Total Outstanding Debt

Formula

SUM(outstanding_balance)

Source

credit_accounts

---

## Number of Active Credit Accounts

Formula

COUNT(credit_account_id)

WHERE account_status = Active

---

## Number of Closed Credit Accounts

Formula

COUNT(credit_account_id)

WHERE account_status = Closed

---

## Credit Utilization Ratio

Applicable only to revolving credit products (e.g., credit cards).

Formula

SUM(outstanding_balance)

/

SUM(credit_limit)

Filter

loan_type = Credit Card

---

## Secured Loan Ratio

Formula

COUNT(secured loans)

/

COUNT(all loans)

---

## Average Loan Size

Formula

SUM(approved_amount)

/

COUNT(loans)

---

## Average Interest Rate

Formula

SUM(interest_rate)

/

COUNT(active loans)

---

## Monthly Debt Obligation

Formula

SUM(monthly_installment)

---

## Delinquency Rate

Formula

COUNT(repayments WHERE days_past_due > 0)

/

COUNT(all repayments)

---

## Average Days Past Due

Formula

SUM(days_past_due)

/

COUNT(repayments)

---

## Maximum Days Past Due

Formula

MAX(days_past_due)

---

## On-Time Payment Ratio

Formula

COUNT(repayments WHERE days_past_due = 0)

/

COUNT(all repayments)

---

## Default Count

Formula

COUNT(defaults)

---

## Total Default Amount

Formula

SUM(default_amount)

---

## Recovery Ratio

Formula

SUM(recovered_amount)

/

SUM(default_amount)

---

## Hard Inquiry Count (Last 6 Months)

Formula

COUNT(hard inquiries)

WHERE inquiry_date >= Current Date - 180 Days

---

## Hard Inquiry Count (Last 12 Months)

Formula

COUNT(hard inquiries)

WHERE inquiry_date >= Current Date - 365 Days

---

## Credit History Length

Formula

Current Date

-

MIN(opened_date)

Expressed in months or years.

---

## Average Credit Age

Formula

SUM(Current Date - opened_date)

/

COUNT(active accounts)

---

## Active Institution Count

Formula

COUNT(DISTINCT institution_id)

WHERE account_status = Active

---

## Loan Mix Diversity

Formula

COUNT(DISTINCT loan_type)

---

## Written-Off Loan Ratio

Formula

COUNT(accounts WHERE account_status = Written Off)

/

COUNT(all accounts)

---

# 5.8 Lending Products Using Bureau Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Outstanding Debt | ✓ | ✓ | ✓ | ✓ |
| Delinquencies | ✓ | ✓ | ✓ | ✓ |
| Defaults | ✓ | ✓ | ✓ | ✓ |
| Credit Utilization | ✓ | ✓ | ✓ | ✓ |
| Inquiry History | ✓ | ✓ | ✓ | ✓ |
| Credit Age | ✓ | ✓ | ✓ | ✓ |
| Loan Mix | ○ | ✓ | ✓ | ✓ |
| Repayment Behaviour | ✓ | ✓ | ✓ | ✓ |

Legend

✓ Required

○ Useful enrichment

---

# 5.9 Data Lineage

| Derived Variable | Source Table | Source Columns |
|------------------|-------------|----------------|
| Total Outstanding Debt | credit_accounts | outstanding_balance |
| Monthly Debt Obligation | credit_accounts | monthly_installment |
| Credit Utilization Ratio | credit_accounts | outstanding_balance, credit_limit |
| Delinquency Rate | repayment_history | days_past_due |
| Average Days Past Due | repayment_history | days_past_due |
| On-Time Payment Ratio | repayment_history | payment_date, installment_due_date |
| Hard Inquiry Count | credit_inquiries | inquiry_type, inquiry_date |
| Credit History Length | credit_accounts | opened_date |
| Loan Mix Diversity | credit_accounts | loan_type |
| Recovery Ratio | defaults | recovered_amount, default_amount |

---

# 5.10 Mock Data Requirements

Provider Instances

1 Credit Bureau

Borrowers

500

Credit Accounts

1,200

Repayment Records

30,000

Credit Inquiries

5,000

Default Records

80

History

10 Years

Customer overlap with banks

100%

The Credit Bureau should contain customers from all participating commercial
banks so that it represents a market-wide consolidated credit profile.

---

# Chapter 6 — Digital Wallet Provider

---

# 6.1 Purpose

The Digital Wallet Provider represents Electronic Money Institutions (EMIs) and
mobile wallets regulated by the State Bank of Pakistan.

Examples include:

- JazzCash
- Easypaisa
- SadaPay
- NayaPay

Unlike commercial banks, digital wallets focus on day-to-day digital payments,
P2P transfers, merchant payments, and Raast transactions.

This provider contributes primarily to:

- BNPL
- Car Loan (Optional)
- Home Loan (Optional)
- SME Lending (Optional)

---

# 6.2 Provider Instances

For the PoC, create four wallet providers.

| Provider ID | Provider |
|------------|----------|
| WAL001 | JazzCash |
| WAL002 | Easypaisa |
| WAL003 | SadaPay |
| WAL004 | NayaPay |

Each provider uses the same schema.

Only the data differs.

---

# 6.3 Database Schema

## Tables

1. wallet_customers
2. wallets
3. wallet_transactions
4. wallet_merchants
5. merchant_categories

---

# 6.4 Entity Relationship Diagram

wallet_customers

↓

wallets

↓

wallet_transactions

↓

wallet_merchants

↓

merchant_categories

---

# 6.5 Table Definitions

## wallet_customers

Primary Key

wallet_customer_id

| Column | Type |
|---------|------|
| wallet_customer_id | UUID |
| customer_id | UUID |
| mobile_number | VARCHAR |
| wallet_status | ENUM(Active,Inactive,Suspended) |
| kyc_level | ENUM(Level0,Level1,Level2) |
| registration_date | DATE |

Wallets remain consumer-oriented for this PoC. Optional future support for a
`business_id` field (for corporate wallets) may be added later; no such
support is implemented in this schema.

---

## wallets

Primary Key

wallet_id

Foreign Key

wallet_customer_id

| Column | Type |
|---------|------|
| wallet_id | UUID |
| wallet_customer_id | UUID |
| wallet_type | ENUM(Personal,Business) |
| currency | VARCHAR(3) |
| opened_date | DATE |
| wallet_status | ENUM(Active,Blocked,Closed) |

---

## merchant_categories

Primary Key

category_id

| Column | Type |
|---------|------|
| category_id | UUID |
| category_name | VARCHAR |

Example Values

- Grocery
- Restaurant
- Utility
- Fuel
- Healthcare
- Education
- Telecom
- Government
- E-Commerce
- Entertainment

---

## wallet_merchants

Primary Key

merchant_id

Foreign Key

category_id

| Column | Type |
|---------|------|
| merchant_id | UUID |
| merchant_name | VARCHAR |
| category_id | UUID |
| city | VARCHAR |
| status | ENUM(Active,Inactive) |

---

## wallet_transactions

Primary Key

transaction_id

Foreign Keys

wallet_id

merchant_id (Nullable)

| Column | Type |
|---------|------|
| transaction_id | UUID |
| wallet_id | UUID |
| merchant_id | UUID NULL |
| transaction_date | TIMESTAMP |
| transaction_type | ENUM(CashIn,CashOut,P2P,MerchantPayment,RaastSend,RaastReceive,BillPayment,MobileTopup) |
| direction | ENUM(CREDIT,DEBIT) |
| amount | DECIMAL |
| payment_channel | ENUM(App,QR,Raast,Agent) |
| reference_number | VARCHAR |
| remarks | TEXT |

---

# 6.6 Exposed Attributes

## Customer

- Mobile Number
- Wallet Status
- KYC Level
- Registration Date

---

## Wallet

- Wallet Type
- Currency
- Open Date

---

## Transactions

- Amount
- Date
- Transaction Type
- Payment Channel
- Direction

---

## Merchant

- Merchant
- Merchant Category

---

# 6.7 Derived Features

---

## Total Wallet Credits

Formula

SUM(amount)

WHERE direction = CREDIT

---

## Total Wallet Debits

Formula

SUM(amount)

WHERE direction = DEBIT

---

## Average Monthly Wallet Spend

Formula

SUM(all debit transactions)

/

Number of Months

---

## Average Monthly Wallet Income

Formula

SUM(all credit transactions)

/

Number of Months

---

## Wallet Transaction Frequency

Formula

COUNT(wallet transactions)

/

Number of Months

---

## Cash-In Ratio

Formula

Cash-In Amount

/

Total Credits

---

## Cash-Out Ratio

Formula

Cash-Out Amount

/

Total Debits

---

## Merchant Payment Ratio

Formula

Merchant Payment Amount

/

Total Debits

---

## P2P Transfer Ratio

Formula

P2P Transfer Amount

/

Total Transactions Amount

---

## Bill Payment Ratio

Formula

Bill Payment Amount

/

Total Debits

---

## Raast Usage Ratio

Formula

Raast Transaction Amount

/

Total Transaction Amount

---

## Merchant Diversity

Formula

COUNT(DISTINCT merchant_id)

---

## Merchant Category Diversity

Formula

COUNT(DISTINCT category_id)

---

## Digital Activity Score

Formula

COUNT(wallet transactions)

/

Number of Active Days

---

## Wallet Activity Consistency

Formula

Months With Activity

/

Months Analysed

---

## Average Transaction Value

Formula

SUM(transaction amount)

/

COUNT(wallet transactions)

---

## Wallet Age

Formula

Current Date

-

Registration Date

Expressed in months.

---

# 6.8 Lending Products Using Wallet Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Wallet Spending | ✓ | ○ | ○ | ○ |
| Transaction Frequency | ✓ | ○ | ○ | ○ |
| Merchant Payments | ✓ | ○ | ○ | ○ |
| Bill Payments | ✓ | ○ | ○ | ○ |
| Raast Usage | ✓ | ○ | ○ | ○ |
| Wallet Age | ✓ | ○ | ○ | ○ |
| Wallet Consistency | ✓ | ○ | ○ | ○ |

Legend

✓ Required

○ Optional

---

# 6.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Average Monthly Wallet Spend | wallet_transactions | amount, direction |
| Average Monthly Wallet Income | wallet_transactions | amount, direction |
| Wallet Transaction Frequency | wallet_transactions | transaction_date |
| Merchant Payment Ratio | wallet_transactions | amount, transaction_type |
| Bill Payment Ratio | wallet_transactions | amount, transaction_type |
| Raast Usage Ratio | wallet_transactions | amount, transaction_type |
| Merchant Diversity | wallet_transactions | merchant_id |
| Merchant Category Diversity | wallet_merchants | category_id |
| Wallet Activity Consistency | wallet_transactions | transaction_date |
| Wallet Age | wallet_customers | registration_date |

---

# 6.10 Mock Data Requirements

Provider Instances

4 Wallet Providers

Wallet Customers

1,000

Wallets

1,000

Wallet Transactions

60,000

Wallet Merchants

600

Merchant Categories

10

History

24 Months

Customer overlap with banks

80%

The overlap represents customers using both commercial banks and digital wallets,
allowing cross-provider aggregation within the Open Finance platform.

---

# Chapter 7 — Utility Provider

---

# 7.1 Purpose

The Utility Provider represents organizations that issue recurring household or
business utility bills.

Examples include:

Electricity

- K-Electric
- LESCO
- FESCO
- IESCO

Gas

- SSGC
- SNGPL

Water

- KWSC

Internet

- PTCL
- StormFiber
- Nayatel
- Transworld

This provider is primarily used to measure payment discipline and recurring
financial obligations.

It contributes to:

- Home Loan
- SME Lending

and optionally to:

- BNPL
- Car Loan

---

# 7.2 Provider Instances

For the PoC, create five utility providers.

Each Utility Provider instance is deployed as its own database/service
(matching the platform's architecture, where every data provider is a
separate Docker image and database). Each instance is a single-service
biller — one provider instance never issues bills for more than one utility
type.

| Provider ID | Provider | Service Type |
|------------|----------|--------------|
| UTL001 | K-Electric | Electricity |
| UTL002 | SSGC | Gas |
| UTL003 | PTCL | Internet |
| UTL004 | StormFiber | Internet |
| UTL005 | KWSC | Water |

Each provider uses the same schema template.

Only the data — and the fixed `service_type` value for that instance — differs.

---

# 7.3 Database Schema

## Tables

1. utility_customers
2. utility_accounts
3. monthly_bills
4. bill_payments

There is no shared `utility_services` lookup table. Since each Utility
Provider instance is its own separate database (one instance = one biller =
one service type), a cross-service enum table would imply a single instance
could issue bills for multiple utility types, which never happens in this
architecture. Instead, `service_type` is a fixed value on `utility_accounts`,
identical across every row within a given instance's database.

---

# 7.4 Entity Relationship Diagram

utility_customers

↓

utility_accounts

↓

monthly_bills

↓

bill_payments

---

# 7.5 Table Definitions

## utility_customers

Utility ownership may belong to a customer or a business.

Primary Key

utility_customer_id

| Column | Type |
|---------|------|
| utility_customer_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| customer_name | VARCHAR |
| registration_date | DATE |

Exactly one of customer_id or business_id is populated.

Billing schema (monthly_bills, bill_payments) remains unchanged.

---

## utility_accounts

Primary Key

utility_account_id

Foreign Key

utility_customer_id

| Column | Type |
|---------|------|
| utility_account_id | UUID |
| utility_customer_id | UUID |
| service_type | ENUM(Electricity,Gas,Water,Internet,Cable) |
| account_number | VARCHAR |
| connection_date | DATE |
| account_status | ENUM(Active,Disconnected,Closed) |

Notes

`service_type` is fixed per provider instance (see 7.2). Every row in a given
instance's `utility_accounts` table carries the same `service_type` value —
e.g. every row in K-Electric's database is `Electricity`.

---

## monthly_bills

Primary Key

bill_id

Foreign Key

utility_account_id

| Column | Type |
|---------|------|
| bill_id | UUID |
| utility_account_id | UUID |
| billing_month | DATE |
| bill_issue_date | DATE |
| due_date | DATE |
| bill_amount | DECIMAL |
| units_consumed | DECIMAL |
| arrears_amount | DECIMAL |

---

## bill_payments

Primary Key

payment_id

Foreign Key

bill_id

| Column | Type |
|---------|------|
| payment_id | UUID |
| bill_id | UUID |
| payment_date | DATE |
| paid_amount | DECIMAL |
| payment_channel | ENUM(Bank,Wallet,Counter,Raast,AutoDebit) |

---

# 7.6 Exposed Attributes

## Customer

- Registration Date

---

## Utility Account

- Service Type
- Connection Date
- Account Status

---

## Monthly Bill

- Billing Month
- Bill Amount
- Due Date
- Units Consumed
- Arrears Amount

---

## Payment

- Payment Date
- Paid Amount
- Payment Channel

---

# 7.7 Derived Features

---

## Average Monthly Bill

Formula

SUM(bill_amount)

/

Number of Bills

---

## Average Monthly Consumption

Formula

SUM(units_consumed)

/

Number of Bills

---

## Total Outstanding Utility Balance

Formula

SUM(arrears_amount)

---

## On-Time Payment Ratio

Formula

COUNT(payment_date <= due_date)

/

COUNT(total bills)

---

## Late Payment Ratio

Formula

COUNT(payment_date > due_date)

/

COUNT(total bills)

---

## Average Payment Delay

Formula

SUM(payment_date - due_date)

/

COUNT(late payments)

Expressed in days.

---

## Utility Payment Consistency

Formula

Months With Successful Payment

/

Months Analysed

---

## Bill Growth Rate

Formula

(Current Month Bill

-

Previous Month Bill)

/

Previous Month Bill

---

## Consumption Growth Rate

Formula

(Current Month Consumption

-

Previous Month Consumption)

/

Previous Month Consumption

---

## Average Arrears

Formula

SUM(arrears_amount)

/

Number of Bills

---

## Utility Account Age

Formula

Current Date

-

Connection Date

Expressed in months.

---

# 7.8 Lending Products Using Utility Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Average Bill | ○ | ○ | ✓ | ✓ |
| Payment Discipline | ○ | ○ | ✓ | ✓ |
| Utility Arrears | ○ | ○ | ✓ | ✓ |
| Consumption Trend | ○ | ○ | ✓ | ✓ |
| Account Age | ○ | ○ | ✓ | ✓ |

Legend

✓ Required

○ Optional

---

# 7.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Average Monthly Bill | monthly_bills | bill_amount |
| Average Monthly Consumption | monthly_bills | units_consumed |
| Outstanding Utility Balance | monthly_bills | arrears_amount |
| On-Time Payment Ratio | monthly_bills + bill_payments | due_date, payment_date |
| Average Payment Delay | monthly_bills + bill_payments | due_date, payment_date |
| Utility Payment Consistency | bill_payments | payment_date |
| Bill Growth Rate | monthly_bills | bill_amount, billing_month |
| Consumption Growth Rate | monthly_bills | units_consumed, billing_month |
| Utility Account Age | utility_accounts | connection_date |

---

# 7.10 Mock Data Requirements

Provider Instances

5 Utility Providers

Utility Customers

1,200

Utility Accounts

2,000

Monthly Bills

48,000

Bill Payments

48,000

History

24 Months

Customer overlap with banks

85%

The overlap represents customers maintaining bank accounts while paying recurring
utility bills through different payment channels.

---

# Chapter 8 — FBR Provider

---

# 8.1 Purpose

The FBR Provider represents data maintained by the Federal Board of Revenue (FBR)
or other government agencies responsible for tax administration and business
registration.

This provider exposes tax compliance information for both individuals and
businesses.

Unlike banks, the FBR does not provide transaction-level financial data. It
provides declared financial information submitted through tax filings and
registrations.

This provider contributes primarily to:

- Home Loan
- SME Lending

and optionally to:

- Car Loan

---

# 8.2 Provider Instances

For the PoC, create one FBR provider.

| Provider ID | Provider |
|------------|----------|
| FBR001 | Federal Board of Revenue |

---

# 8.3 Database Schema

## Tables

1. taxpayers
2. tax_returns
3. tax_payments
4. business_registrations
5. sales_tax_profiles

---

# 8.4 Entity Relationship Diagram

taxpayers

↓

tax_returns

↓

tax_payments

taxpayers

↓

business_registrations

↓

sales_tax_profiles

---

# 8.5 Table Definitions

## taxpayers

Primary Key

taxpayer_id

| Column | Type |
|---------|------|
| taxpayer_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| ntn | VARCHAR |
| taxpayer_type | ENUM(Individual,Business) |
| registration_date | DATE |
| tax_status | ENUM(Active,Inactive,Suspended) |

---

## tax_returns

Primary Key

return_id

Foreign Key

taxpayer_id

| Column | Type |
|---------|------|
| return_id | UUID |
| taxpayer_id | UUID |
| tax_year | INTEGER |
| filing_date | DATE |
| declared_income | DECIMAL |
| taxable_income | DECIMAL |
| tax_payable | DECIMAL |
| tax_paid | DECIMAL |
| filing_status | ENUM(Filed,Revised,Pending) |

---

## tax_payments

Primary Key

payment_id

Foreign Key

return_id

| Column | Type |
|---------|------|
| payment_id | UUID |
| return_id | UUID |
| payment_date | DATE |
| payment_amount | DECIMAL |
| payment_method | ENUM(Bank,Raast,Online) |

---

## business_registrations

Primary Key

registration_id

Foreign Key

taxpayer_id

| Column | Type |
|---------|------|
| registration_id | UUID |
| taxpayer_id | UUID |
| business_name | VARCHAR |
| business_type | ENUM(Sole Proprietorship,Partnership,Private Limited,Public Limited) |
| registration_date | DATE |
| business_status | ENUM(Active,Inactive,Dissolved) |
| industry_sector | VARCHAR |

---

## sales_tax_profiles

Primary Key

profile_id

Foreign Key

registration_id

| Column | Type |
|---------|------|
| profile_id | UUID |
| registration_id | UUID |
| sales_tax_registered | BOOLEAN |
| gst_registration_date | DATE |
| annual_taxable_sales | DECIMAL |
| annual_sales_tax_paid | DECIMAL |

---

# 8.6 Exposed Attributes

## Taxpayer

- NTN
- Taxpayer Type
- Registration Date
- Tax Status

---

## Tax Return

- Tax Year
- Filing Date
- Declared Income
- Taxable Income
- Tax Payable
- Tax Paid
- Filing Status

---

## Tax Payment

- Payment Date
- Payment Amount
- Payment Method

---

## Business Registration

- Business Name
- Business Type
- Registration Date
- Business Status
- Industry Sector

---

## Sales Tax Profile

- GST Registration Status
- GST Registration Date
- Annual Taxable Sales
- Annual Sales Tax Paid

---

# 8.7 Derived Features

---

## Tax Filing Consistency

Formula

Filed Returns

/

Expected Returns

---

## Average Declared Annual Income

Formula

SUM(declared_income)

/

Number of Filed Returns

---

## Average Taxable Income

Formula

SUM(taxable_income)

/

Number of Filed Returns

---

## Effective Tax Rate

Formula

SUM(tax_paid)

/

SUM(taxable_income)

---

## Tax Payment Ratio

Formula

SUM(tax_paid)

/

SUM(tax_payable)

---

## Filing Delay

Formula

SUM(filing_date - Tax Return Due Date)

/

Number of Filed Returns

Expressed in days.

---

## Business Age

Formula

Current Date

-

Business Registration Date

Expressed in months.

---

## GST Registration Age

Formula

Current Date

-

GST Registration Date

Expressed in months.

---

## Average Annual Taxable Sales

Formula

SUM(annual_taxable_sales)

/

Number of Financial Years

---

## Average Annual Sales Tax Paid

Formula

SUM(annual_sales_tax_paid)

/

Number of Financial Years

---

# 8.8 Lending Products Using FBR Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Declared Income | ✗ | ○ | ✓ | ✓ |
| Tax Filing History | ✗ | ○ | ✓ | ✓ |
| Business Registration | ✗ | ✗ | ○ | ✓ |
| GST Registration | ✗ | ✗ | ○ | ✓ |
| Annual Taxable Sales | ✗ | ✗ | ○ | ✓ |
| Business Age | ✗ | ✗ | ○ | ✓ |

Legend

✓ Required

○ Optional

✗ Not Used

---

# 8.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Tax Filing Consistency | tax_returns | tax_year, filing_status |
| Average Declared Income | tax_returns | declared_income |
| Average Taxable Income | tax_returns | taxable_income |
| Effective Tax Rate | tax_returns | tax_paid, taxable_income |
| Tax Payment Ratio | tax_returns | tax_paid, tax_payable |
| Filing Delay | tax_returns | filing_date |
| Business Age | business_registrations | registration_date |
| GST Registration Age | sales_tax_profiles | gst_registration_date |
| Average Annual Taxable Sales | sales_tax_profiles | annual_taxable_sales |
| Average Annual Sales Tax Paid | sales_tax_profiles | annual_sales_tax_paid |

---

# 8.10 Mock Data Requirements

Provider Instances

1 FBR Provider

Individual Taxpayers

500

Business Taxpayers

150

Tax Returns

2,600

Tax Payments

2,600

Business Registrations

150

Sales Tax Profiles

90

History

5 Years

Customer overlap with banks

70%

Business overlap with SME applicant businesses

100%

Every business submitting an SME lending application should have a
corresponding business registration in the FBR Provider. Individual
taxpayers should overlap with customers from the Commercial Bank Provider
where applicable.

---

# Chapter 9 — Telco Provider

---

# 9.1 Purpose

The Telco Provider represents mobile network operators (MNOs) operating in
Pakistan.

Examples include:

- Jazz
- Zong
- Telenor
- Ufone

This provider exposes customer mobile subscription information, SIM ownership,
recharge behavior, postpaid billing history, and device usage.

Unlike banks or wallets, the Telco Provider does not provide financial account
information. Instead, it provides behavioral signals that may be useful for
customers with limited financial history (thin-file customers).

This provider contributes as an enrichment source to:

- BNPL
- Car Loan
- Home Loan
- SME Lending

---

# 9.2 Provider Instances

For the PoC, create four telco providers.

| Provider ID | Provider |
|------------|----------|
| TEL001 | Jazz |
| TEL002 | Zong |
| TEL003 | Telenor |
| TEL004 | Ufone |

Each provider uses the same schema.

Only the data differs.

---

# 9.3 Database Schema

## Tables

1. subscribers
2. mobile_connections
3. recharge_history
4. monthly_postpaid_bills
5. device_history

---

# 9.4 Entity Relationship Diagram

subscribers

↓

mobile_connections

↓

recharge_history

↓

monthly_postpaid_bills

↓

device_history

---

# 9.5 Table Definitions

## subscribers

Subscriber ownership may belong to a customer or a business (for corporate SIMs).

Primary Key

subscriber_id

| Column | Type |
|---------|------|
| subscriber_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| mobile_number | VARCHAR |
| registration_date | DATE |
| subscriber_status | ENUM(Active,Suspended,Disconnected) |
| biometric_verified | BOOLEAN |

Exactly one of customer_id or business_id is populated.

---

## mobile_connections

Primary Key

connection_id

Foreign Key

subscriber_id

| Column | Type |
|---------|------|
| connection_id | UUID |
| subscriber_id | UUID |
| connection_type | ENUM(Prepaid,Postpaid) |
| activation_date | DATE |
| current_plan | VARCHAR |
| monthly_plan_amount | DECIMAL NULL |

---

## recharge_history

Primary Key

recharge_id

Foreign Key

connection_id

| Column | Type |
|---------|------|
| recharge_id | UUID |
| connection_id | UUID |
| recharge_date | DATE |
| recharge_amount | DECIMAL |
| recharge_channel | ENUM(App,Retailer,Bank,Wallet) |

---

## monthly_postpaid_bills

Primary Key

bill_id

Foreign Key

connection_id

| Column | Type |
|---------|------|
| bill_id | UUID |
| connection_id | UUID |
| billing_month | DATE |
| bill_amount | DECIMAL |
| due_date | DATE |
| payment_date | DATE NULL |
| paid_amount | DECIMAL |
| outstanding_amount | DECIMAL |

---

## device_history

Primary Key

device_history_id

Foreign Key

connection_id

| Column | Type |
|---------|------|
| device_history_id | UUID |
| connection_id | UUID |
| imei | VARCHAR |
| manufacturer | VARCHAR |
| model | VARCHAR |
| first_seen_date | DATE |
| last_seen_date | DATE |

---

# 9.6 Exposed Attributes

## Subscriber

- Mobile Number
- Registration Date
- Subscriber Status
- Biometric Verification Status

---

## Mobile Connection

- Connection Type
- Activation Date
- Monthly Plan Amount

---

## Recharge

- Recharge Date
- Recharge Amount
- Recharge Channel

---

## Postpaid Bill

- Billing Month
- Bill Amount
- Due Date
- Payment Date
- Outstanding Amount

---

## Device

- Manufacturer
- Model
- First Seen Date
- Last Seen Date

---

# 9.7 Derived Features

---

## Mobile Number Age

Formula

Current Date

-

Registration Date

Expressed in months.

---

## Connection Age

Formula

Current Date

-

Activation Date

---

## Average Monthly Recharge

Formula

SUM(recharge_amount)

/

Number of Months

---

## Recharge Frequency

Formula

COUNT(recharges)

/

Number of Months

---

## Recharge Consistency

Formula

Months With Recharge

/

Months Analysed

---

## Average Postpaid Bill

Formula

SUM(bill_amount)

/

Number of Bills

---

## Postpaid Payment Ratio

Formula

SUM(paid_amount)

/

SUM(bill_amount)

---

## Outstanding Bill Ratio

Formula

SUM(outstanding_amount)

/

SUM(bill_amount)

---

## Average Payment Delay

Formula

SUM(payment_date - due_date)

/

Number of Paid Bills

Expressed in days.

---

## Device Change Frequency

Formula

COUNT(DISTINCT imei)

/

Connection Age (Years)

---

## Device Retention Period

Formula

AVG(last_seen_date - first_seen_date)

Expressed in days.

---

# 9.8 Lending Products Using Telco Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Mobile Number Age | ✓ | ○ | ○ | ○ |
| Recharge Behaviour | ✓ | ○ | ○ | ○ |
| Recharge Consistency | ✓ | ○ | ○ | ○ |
| Postpaid Payment History | ○ | ○ | ○ | ○ |
| Device Stability | ○ | ○ | ○ | ○ |

Legend

✓ Required

○ Optional

---

# 9.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Mobile Number Age | subscribers | registration_date |
| Connection Age | mobile_connections | activation_date |
| Average Monthly Recharge | recharge_history | recharge_amount |
| Recharge Frequency | recharge_history | recharge_date |
| Recharge Consistency | recharge_history | recharge_date |
| Average Postpaid Bill | monthly_postpaid_bills | bill_amount |
| Postpaid Payment Ratio | monthly_postpaid_bills | paid_amount, bill_amount |
| Outstanding Bill Ratio | monthly_postpaid_bills | outstanding_amount, bill_amount |
| Average Payment Delay | monthly_postpaid_bills | payment_date, due_date |
| Device Change Frequency | device_history | imei |
| Device Retention Period | device_history | first_seen_date, last_seen_date |

---

# 9.10 Mock Data Requirements

Provider Instances

4 Telco Providers

Subscribers

1,500

Mobile Connections

1,500

Recharge Records

90,000

Postpaid Bills

12,000

Device History Records

3,000

History

24 Months

Customer overlap with banks

90%

Customer overlap with wallet providers

85%

The dataset should contain both prepaid and postpaid subscribers, with realistic
recharge patterns, billing history, and occasional device changes to simulate
real-world customer behavior.

---

# Chapter 10 — Investment Provider

---

# 10.1 Purpose

The Investment Provider represents financial institutions that manage customer
investments and wealth products.

Examples include:

Brokerage Firms

- AKD Securities
- Arif Habib Limited
- Topline Securities
- JS Global

Asset Management Companies

- UBL Funds
- NBP Funds
- HBL Asset Management
- Meezan Asset Management
- Al Meezan Investments

This provider exposes investment holdings, portfolio value, investment activity,
and dividend income.

Unlike commercial banks, investment providers do not manage customer deposits
for day-to-day banking.

This provider contributes as an enrichment source to:

- Car Loan
- Home Loan
- SME Lending

---

# 10.2 Provider Instances

For the PoC, create five investment providers.

| Provider ID | Provider |
|------------|----------|
| INV001 | AKD Securities |
| INV002 | Arif Habib Limited |
| INV003 | JS Global |
| INV004 | UBL Funds |
| INV005 | Al Meezan Investments |

Each provider uses the same schema.

Only the data differs.

---

# 10.3 Database Schema

## Tables

1. investors
2. investment_accounts
3. investment_products
4. investment_holdings
5. investment_transactions
6. dividend_payments

---

# 10.4 Entity Relationship Diagram

investors

↓

investment_accounts

↓

investment_holdings

↓

investment_products

investment_accounts

↓

investment_transactions

investment_holdings

↓

dividend_payments

---

# 10.5 Table Definitions

## investors

Investment accounts may belong to a customer or a business.

Primary Key

investor_id

| Column | Type |
|---------|------|
| investor_id | UUID |
| customer_id | UUID NULL |
| business_id | UUID NULL |
| registration_date | DATE |
| investor_status | ENUM(Active,Inactive) |

Exactly one of customer_id or business_id is populated.

---

## investment_accounts

Primary Key

investment_account_id

Foreign Key

investor_id

| Column | Type |
|---------|------|
| investment_account_id | UUID |
| investor_id | UUID |
| account_number | VARCHAR |
| account_type | ENUM(Brokerage,Mutual Fund,Retirement) |
| opened_date | DATE |
| account_status | ENUM(Active,Closed) |

---

## investment_products

Primary Key

product_id

| Column | Type |
|---------|------|
| product_id | UUID |
| product_name | VARCHAR |
| product_type | ENUM(Stock,Mutual Fund,Sukuk,Bond,ETF) |
| risk_category | ENUM(Low,Medium,High) |

---

## investment_holdings

Primary Key

holding_id

Foreign Keys

investment_account_id

product_id

| Column | Type |
|---------|------|
| holding_id | UUID |
| investment_account_id | UUID |
| product_id | UUID |
| units_owned | DECIMAL |
| average_purchase_price | DECIMAL |
| current_market_price | DECIMAL |
| market_value | DECIMAL |
| purchase_date | DATE |

---

## investment_transactions

Primary Key

transaction_id

Foreign Key

investment_account_id

| Column | Type |
|---------|------|
| transaction_id | UUID |
| investment_account_id | UUID |
| transaction_date | DATE |
| transaction_type | ENUM(Buy,Sell) |
| product_id | UUID |
| units | DECIMAL |
| price_per_unit | DECIMAL |
| total_amount | DECIMAL |

---

## dividend_payments

Primary Key

dividend_id

Foreign Key

holding_id

| Column | Type |
|---------|------|
| dividend_id | UUID |
| holding_id | UUID |
| payment_date | DATE |
| dividend_amount | DECIMAL |

---

# 10.6 Exposed Attributes

## Investor

- Registration Date
- Investor Status

---

## Investment Account

- Account Type
- Open Date
- Account Status

---

## Investment Product

- Product Name
- Product Type
- Risk Category

---

## Investment Holding

- Units Owned
- Purchase Price
- Current Market Price
- Market Value

---

## Investment Transaction

- Transaction Type
- Transaction Date
- Units
- Total Amount

---

## Dividend Payment

- Payment Date
- Dividend Amount

---

# 10.7 Derived Features

---

## Total Portfolio Value

Formula

SUM(market_value)

---

## Number of Investment Accounts

Formula

COUNT(investment_account_id)

---

## Number of Investment Products

Formula

COUNT(DISTINCT product_id)

---

## Average Holding Value

Formula

SUM(market_value)

/

COUNT(holding_id)

---

## Average Investment Size

Formula

SUM(total_amount)

/

COUNT(investment_transactions)

---

## Buy-to-Sell Ratio

Formula

COUNT(Buy Transactions)

/

COUNT(Sell Transactions)

---

## Total Dividend Income

Formula

SUM(dividend_amount)

---

## Average Annual Dividend Income

Formula

SUM(dividend_amount)

/

Number of Years

---

## High-Risk Portfolio Ratio

Formula

SUM(market_value WHERE risk_category = High)

/

SUM(total portfolio value)

---

## Portfolio Diversification

Formula

COUNT(DISTINCT product_type)

---

## Investment Account Age

Formula

Current Date

-

Opened Date

Expressed in months.

---

## Investor Relationship Length

Formula

Current Date

-

Registration Date

Expressed in months.

---

# 10.8 Lending Products Using Investment Data

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Portfolio Value | ✗ | ○ | ✓ | ○ |
| Dividend Income | ✗ | ○ | ✓ | ○ |
| Investment History | ✗ | ○ | ✓ | ○ |
| Portfolio Diversification | ✗ | ○ | ○ | ○ |
| Investor Relationship Length | ✗ | ○ | ○ | ○ |

Legend

✓ Required

○ Optional

✗ Not Used

---

# 10.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Total Portfolio Value | investment_holdings | market_value |
| Number of Investment Accounts | investment_accounts | investment_account_id |
| Number of Investment Products | investment_holdings | product_id |
| Average Holding Value | investment_holdings | market_value |
| Average Investment Size | investment_transactions | total_amount |
| Buy-to-Sell Ratio | investment_transactions | transaction_type |
| Total Dividend Income | dividend_payments | dividend_amount |
| Average Annual Dividend Income | dividend_payments | payment_date, dividend_amount |
| High-Risk Portfolio Ratio | investment_holdings + investment_products | market_value, risk_category |
| Portfolio Diversification | investment_products | product_type |
| Investment Account Age | investment_accounts | opened_date |
| Investor Relationship Length | investors | registration_date |

---

# 10.10 Mock Data Requirements

Provider Instances

5 Investment Providers

Investors

400

Investment Accounts

550

Investment Products

80

Investment Holdings

3,500

Investment Transactions

15,000

Dividend Payments

2,500

History

5 Years

Customer overlap with banks

60%

Customer overlap with wallet providers

40%

The dataset should include a mix of equity, mutual fund, Sukuk, bond, and ETF
investments with varying portfolio sizes, transaction histories, and dividend
payments to simulate realistic investor behavior.

---

# Chapter 11 — E-Commerce Provider

---

# 11.1 Purpose

The E-Commerce Provider represents online commerce platforms where businesses
sell products and services.

Examples include:

Marketplace Platforms

- Daraz
- Foodpanda

Platform Providers

- Shopify

This provider exposes two distinct lenses on the same order data:

- Merchant / seller performance (sales volume, refund ratio, store age,
  operational metrics) — used for SME Lending.
- Buyer / customer purchase behaviour (order frequency, average order value,
  refund and cancellation ratios, payment reliability) — used as an
  enrichment signal for BNPL.

Unlike banks, this provider measures commerce activity rather than financial
products.

This provider contributes primarily to:

- SME Lending (merchant/seller data)

and optionally to:

- BNPL (buyer/customer purchase behaviour, enrichment only — not a required
  signal, since not every applicant will have E-Commerce order history)

---

# 11.2 Provider Instances

For the PoC, create three E-Commerce providers.

| Provider ID | Provider |
|------------|----------|
| ECO001 | Daraz |
| ECO002 | Shopify |
| ECO003 | Foodpanda |

Daraz and Foodpanda are both marketplaces — many independent merchants (retail
sellers for Daraz, restaurants for Foodpanda) selling through one platform.
Shopify is a storefront engine — its instance should be seeded as a handful of
independent merchant stores rather than one large retailer. All three fit the
existing schema (`merchants → stores → products/orders`) without any
modification: for Foodpanda, `merchants` are restaurants, `products` are menu
items, and `orders`/`order_items`/`payments`/`refunds` map directly to food
orders, cancellations, and refunds.

Each provider uses the same schema.

Only the data differs.

---

# 11.3 Database Schema

## Tables

1. merchants
2. stores
3. products
4. customers
5. orders
6. order_items
7. payments
8. refunds

---

# 11.4 Entity Relationship Diagram

merchants

↓

stores

↓

products

↓

order_items

↓

orders

↓

payments

↓

refunds

customers

↓

orders

---

# 11.5 Table Definitions

## merchants

Primary Key

merchant_id

| Column | Type |
|---------|------|
| merchant_id | UUID |
| business_id | UUID |
| merchant_name | VARCHAR |
| registration_date | DATE |
| merchant_status | ENUM(Active,Suspended,Closed) |

---

## stores

Primary Key

store_id

Foreign Key

merchant_id

| Column | Type |
|---------|------|
| store_id | UUID |
| merchant_id | UUID |
| platform_name | VARCHAR |
| store_name | VARCHAR |
| created_date | DATE |
| store_status | ENUM(Active,Inactive) |

---

## products

Primary Key

product_id

Foreign Key

store_id

| Column | Type |
|---------|------|
| product_id | UUID |
| store_id | UUID |
| product_name | VARCHAR |
| category | VARCHAR |
| unit_price | DECIMAL |
| active_status | BOOLEAN |

---

## customers

Primary Key

customer_id

| Column | Type |
|---------|------|
| customer_id | UUID |
| first_order_date | DATE |

---

## orders

Primary Key

order_id

Foreign Keys

store_id

customer_id

| Column | Type |
|---------|------|
| order_id | UUID |
| store_id | UUID |
| customer_id | UUID |
| order_date | TIMESTAMP |
| order_status | ENUM(Pending,Completed,Cancelled,Returned) |
| total_amount | DECIMAL |
| shipping_fee | DECIMAL |
| discount_amount | DECIMAL |

---

## order_items

Primary Key

order_item_id

Foreign Keys

order_id

product_id

| Column | Type |
|---------|------|
| order_item_id | UUID |
| order_id | UUID |
| product_id | UUID |
| quantity | INTEGER |
| unit_price | DECIMAL |
| line_total | DECIMAL |

---

## payments

Primary Key

payment_id

Foreign Key

order_id

| Column | Type |
|---------|------|
| payment_id | UUID |
| order_id | UUID |
| payment_date | DATE |
| payment_method | ENUM(Card,Bank Transfer,Wallet,COD,Raast) |
| paid_amount | DECIMAL |
| payment_status | ENUM(Paid,Pending,Failed) |

---

## refunds

Primary Key

refund_id

Foreign Key

order_id

| Column | Type |
|---------|------|
| refund_id | UUID |
| order_id | UUID |
| refund_date | DATE |
| refund_amount | DECIMAL |
| refund_reason | VARCHAR |

---

# 11.6 Exposed Attributes

## Merchant

- Merchant Name
- Registration Date
- Merchant Status

---

## Store

- Platform
- Store Name
- Store Creation Date
- Store Status

---

## Product

- Product Name
- Product Category
- Unit Price

---

## Order

- Order Date
- Order Status
- Total Amount
- Shipping Fee
- Discount Amount

---

## Payment

- Payment Date
- Payment Method
- Paid Amount
- Payment Status

---

## Refund

- Refund Date
- Refund Amount
- Refund Reason

---

# 11.7 Derived Features

---

## Merchant / Seller-Level Features

These are computed across all orders belonging to a merchant's store(s) and
are used for SME Lending.

---

## Total Sales

Formula

SUM(total_amount)

WHERE order_status = Completed

---

## Number of Orders

Formula

COUNT(order_id)

---

## Average Order Value

Formula

SUM(total_amount)

/

COUNT(completed orders)

---

## Monthly Sales

Formula

SUM(total_amount)

Grouped By Month

---

## Monthly Sales Growth

Formula

(Current Month Sales

-

Previous Month Sales)

/

Previous Month Sales

---

## Order Completion Ratio

Formula

Completed Orders

/

Total Orders

---

## Cancellation Ratio

Formula

Cancelled Orders

/

Total Orders

---

## Refund Ratio

Formula

SUM(refund_amount)

/

SUM(completed sales)

---

## Customer Repeat Ratio

Formula

Customers With More Than One Order

/

Total Customers

---

## Average Products Per Order

Formula

SUM(quantity)

/

COUNT(order_id)

---

## Store Age

Formula

Current Date

-

Created Date

Expressed in months.

---

## Product Diversity

Formula

COUNT(DISTINCT product_id)

---

## Product Category Diversity

Formula

COUNT(DISTINCT category)

---

## Payment Success Ratio

Formula

Successful Payments

/

Total Payments

---

## Buyer / Customer-Level Features

These are computed per individual `customer_id` (buyer), across all stores
and merchants they have ordered from, and are used as enrichment signals for
BNPL. Unlike the merchant-level features above, these describe the applicant's
own purchasing behaviour rather than a seller's business performance.

---

## Customer Order Frequency

Formula

COUNT(orders)

/

Number Of Months

Filter

customer_id = Applicant

---

## Customer Average Order Value

Formula

SUM(total_amount)

/

COUNT(completed orders)

Filter

customer_id = Applicant, order_status = Completed

---

## Customer Lifetime Spend

Formula

SUM(total_amount)

Filter

customer_id = Applicant, order_status = Completed

---

## Customer Refund Ratio

Formula

SUM(refund_amount)

/

SUM(total_amount)

Filter

customer_id = Applicant

---

## Customer Cancellation Ratio

Formula

Cancelled Orders

/

Total Orders

Filter

customer_id = Applicant

---

## Customer Repeat Purchase Behaviour

Formula

COUNT(orders) > 1

Filter

customer_id = Applicant

---

## Customer Merchant Diversity

Formula

COUNT(DISTINCT merchant_id)

Filter

customer_id = Applicant

Source

orders joined through stores to merchants

---

## Customer Payment Failure Ratio

Formula

Failed Payments

/

Total Payments

Filter

customer_id = Applicant

---

## Customer Recency

Formula

Current Date

-

MAX(order_date)

Filter

customer_id = Applicant

Expressed in days.

---

## Customer Tenure

Formula

Current Date

-

first_order_date

Filter

customer_id = Applicant

Expressed in months.

---

# 11.8 Lending Products Using E-Commerce Data

## Merchant / Seller-Level (Business Applicants)

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Sales Volume | ✗ | ✗ | ✗ | ✓ |
| Sales Growth | ✗ | ✗ | ✗ | ✓ |
| Order Volume | ✗ | ✗ | ✗ | ✓ |
| Average Order Value | ✗ | ✗ | ✗ | ✓ |
| Refund Ratio | ✗ | ✗ | ✗ | ✓ |
| Customer Retention | ✗ | ✗ | ✗ | ✓ |
| Store Age | ✗ | ✗ | ✗ | ✓ |
| Product Diversity | ✗ | ✗ | ✗ | ○ |

---

## Buyer / Customer-Level (Individual Applicants)

| Feature | BNPL | Car | Home | SME |
|----------|:---:|:---:|:---:|:---:|
| Customer Order Frequency | ○ | ✗ | ✗ | ✗ |
| Customer Average Order Value | ○ | ✗ | ✗ | ✗ |
| Customer Lifetime Spend | ○ | ✗ | ✗ | ✗ |
| Customer Refund Ratio | ○ | ✗ | ✗ | ✗ |
| Customer Cancellation Ratio | ○ | ✗ | ✗ | ✗ |
| Customer Repeat Purchase Behaviour | ○ | ✗ | ✗ | ✗ |
| Customer Merchant Diversity | ○ | ✗ | ✗ | ✗ |
| Customer Payment Failure Ratio | ○ | ✗ | ✗ | ✗ |
| Customer Recency | ○ | ✗ | ✗ | ✗ |
| Customer Tenure | ○ | ✗ | ✗ | ✗ |

Buyer-level features are enrichment only (○), not required (✓), since not
every BNPL applicant will have E-Commerce order history. Where present, they
supplement Wallet, Bank, and Telco behavioural signals rather than replacing
them.

Legend

✓ Required

○ Optional / Enrichment

✗ Not Used

---

# 11.9 Data Lineage

| Derived Feature | Source Table | Source Columns |
|-----------------|-------------|----------------|
| Total Sales | orders | total_amount, order_status |
| Monthly Sales | orders | order_date, total_amount |
| Average Order Value | orders | total_amount |
| Order Completion Ratio | orders | order_status |
| Cancellation Ratio | orders | order_status |
| Refund Ratio | refunds + orders | refund_amount, total_amount |
| Customer Repeat Ratio | orders | customer_id |
| Average Products Per Order | order_items | quantity |
| Store Age | stores | created_date |
| Product Diversity | products | product_id |
| Product Category Diversity | products | category |
| Payment Success Ratio | payments | payment_status |
| Customer Order Frequency | orders | order_date, customer_id |
| Customer Average Order Value | orders | total_amount, order_status, customer_id |
| Customer Lifetime Spend | orders | total_amount, customer_id |
| Customer Refund Ratio | refunds + orders | refund_amount, total_amount, customer_id |
| Customer Cancellation Ratio | orders | order_status, customer_id |
| Customer Repeat Purchase Behaviour | orders | customer_id |
| Customer Merchant Diversity | orders + stores | customer_id, merchant_id |
| Customer Payment Failure Ratio | payments + orders | payment_status, customer_id |
| Customer Recency | orders | order_date, customer_id |
| Customer Tenure | customers | first_order_date |

---

# 11.10 Mock Data Requirements

Provider Instances

3 E-Commerce Providers

Merchants

250

Stores

400

Products

12,000

Customers

8,000

Orders

150,000

Order Items

420,000

Payments

150,000

Refunds

9,000

History

36 Months

Business overlap with SME applicant businesses

100%

The dataset should represent merchants of different sizes, including small,
medium, and large online businesses with realistic order volumes, payment
methods, refunds, cancellations, seasonal demand, and repeat customer behavior.

---

# Chapter 12 — Non-Provider Application-Time Data

---

## Chapter Overview

Not all data required for scoring can come from the 8 Open Finance providers. Some
inputs are, by nature, defined by the loan application itself rather than by an
entity's transaction history — and no bank, credit bureau, wallet, utility, tax
authority, telco, brokerage, or e-commerce platform has any reason to hold them.

This chapter groups all such **non-provider, application-time data** in one place:

- **12A — SME Applicant Financial Documents** (SME Lending)
- **12B — Vehicle Collateral Data** (Car Loan)
- **12C — Property Collateral Data** (Home Loan)

None of this data is persisted as a provider database. In every case, the
requesting Fintech collects it from the applicant at application time and passes
it to the Open Finance Platform alongside the aggregated provider data, for the
relevant AI scoring agent to consume.

---

# 12A. SME Applicant Financial Documents

---

# 12A.1 Purpose

The SME Applicant Financial Documents are **not an Open Finance Provider**.

Unlike the providers defined in previous chapters, these documents are submitted directly by the applicant business during the loan application process.

These documents contain financial information that cannot be obtained from Open Finance providers alone and are commonly required by banks and financial institutions when assessing SME lending applications.

The requesting Fintech is responsible for collecting these documents from the applicant company and providing them, together with the aggregated Open Finance data, to the SME Lending Agent.

---

# 12A.2 Document Flow

Applicant Business

↓

Fintech

↓

Open Finance Platform

↓

SME Lending Agent

The Open Finance Platform does not persist these documents as a provider database.

They are considered application-specific inputs.

---

# 12A.3 Required Documents

For the PoC, the following financial documents are supported:

1. Financial Statements
2. Balance Sheet
3. Income Statement
4. Cash Flow Statement
5. Accounts Receivable Summary
6. Accounts Payable Summary

---

# 12A.4 Financial Statements

Purpose

Provides an overall picture of the company's financial health.

Typical Contents

- Balance Sheet
- Income Statement
- Cash Flow Statement
- Notes to Financial Statements

Important Variables

- Total Assets
- Total Liabilities
- Shareholder Equity
- Total Revenue
- Net Profit
- Operating Cash Flow

---

# 12A.5 Balance Sheet

Purpose

Represents the company's financial position at a specific point in time.

Important Variables

- Total Assets
- Current Assets
- Cash and Cash Equivalents
- Accounts Receivable
- Inventory
- Fixed Assets

- Total Liabilities
- Current Liabilities
- Long-Term Liabilities

- Shareholder Equity

Common Derived Variables

Current Ratio

Formula

Current Assets

/

Current Liabilities

---

Debt-to-Equity Ratio

Formula

Total Liabilities

/

Shareholder Equity

---

Working Capital

Formula

Current Assets

-

Current Liabilities

---

# 12A.6 Income Statement

Purpose

Shows the company's profitability over a reporting period.

Important Variables

- Total Revenue
- Cost of Goods Sold
- Gross Profit
- Operating Expenses
- Operating Profit
- Interest Expense
- Tax Expense
- Net Profit

Common Derived Variables

Gross Profit Margin

Formula

Gross Profit

/

Revenue

---

Operating Margin

Formula

Operating Profit

/

Revenue

---

Net Profit Margin

Formula

Net Profit

/

Revenue

---

# 12A.7 Cash Flow Statement

Purpose

Shows how cash moves through the business.

Important Variables

Operating Activities

- Cash Received From Customers
- Cash Paid To Suppliers
- Cash Paid For Operations

Investing Activities

- Capital Expenditure
- Asset Purchases

Financing Activities

- Loan Proceeds
- Loan Repayments
- Dividend Payments

Net Cash Flow

Ending Cash Balance

Common Derived Variables

Operating Cash Flow Ratio

Formula

Operating Cash Flow

/

Current Liabilities

---

Cash Conversion Efficiency

Formula

Operating Cash Flow

/

Net Profit

---

# 12A.8 Accounts Receivable Summary

Purpose

Provides visibility into outstanding customer payments.

Important Variables

- Total Accounts Receivable
- Current Receivables
- 30-Day Receivables
- 60-Day Receivables
- 90+ Day Receivables
- Bad Debt Provision

Common Derived Variables

Average Collection Period

Formula

Accounts Receivable

/

Average Daily Credit Sales

---

Receivable Aging Ratio

Formula

Receivables Older Than 90 Days

/

Total Accounts Receivable

---

# 12A.9 Accounts Payable Summary

Purpose

Provides visibility into outstanding supplier obligations.

Important Variables

- Total Accounts Payable
- Current Payables
- 30-Day Payables
- 60-Day Payables
- 90+ Day Payables

Common Derived Variables

Average Payment Period

Formula

Accounts Payable

/

Average Daily Purchases

---

Payables Coverage Ratio

Formula

Operating Cash Flow

/

Accounts Payable

---

# 12A.10 Usage in SME Lending

These documents supplement the data collected from Open Finance Providers.

Open Finance Providers supply externally verifiable financial behaviour, such as:

- Banking Transactions
- Existing Loans
- Credit History
- Tax Compliance
- Utility Payment Behaviour
- E-Commerce Activity
- Investment Holdings

The applicant documents provide internal financial information that is generally unavailable through Open Finance providers.

The SME Lending Agent combines both sources to produce a more accurate credit assessment.

---

# 12A.11 Mock Data Requirements

Applicant Companies

30

Financial Statements

30

Balance Sheets

30

Income Statements

30

Cash Flow Statements

30

Accounts Receivable Summaries

30

Accounts Payable Summaries

30

Financial History

3 Years

Currency

PKR

---

# 12B. Vehicle Collateral Data

---

# 12B.1 Purpose

Vehicle Collateral Data is **not an Open Finance Provider**.

None of the 8 connected providers — Commercial Bank, Credit Bureau, Digital Wallet, Utility, FBR, Telco, Investment, or E-Commerce — has any reason to know the price or specification of a specific vehicle being financed. This is not a modeling gap; it is simply outside what any of those institutions do.

For Car Loan applications, the vehicle price, make, model, year, and down payment are defined by the loan application itself, not by any entity's transaction history. The fintech's loan application form collects this directly from the applicant (typically from a dealer invoice or sale agreement) and passes it to the Open Finance Platform alongside the aggregated Open Finance data.

The requesting Fintech is responsible for collecting this data from the applicant and providing it, together with the aggregated Open Finance data, to the Auto Loan Agent.

---

# 12B.2 Document Flow

Applicant

↓

Fintech

↓

Open Finance Platform

↓

Auto Loan Agent

The Open Finance Platform does not persist this data as a provider database.

It is considered an application-specific input.

---

# 12B.3 Required Documents

For the PoC, the following are supported:

1. Dealer Invoice / Sale Agreement
2. Vehicle Registration Book (copy)

---

# 12B.4 Vehicle Details

Purpose

Describes the vehicle being financed and the terms of the purchase.

Important Variables

- Vehicle Price
- Make
- Model
- Year of Manufacture
- Mileage (for used vehicles)
- Down Payment Amount

Common Derived Variables

Loan-to-Value (LTV) Ratio

Formula

Loan Amount

/

Vehicle Price

---

# 12B.5 Usage in Car Loan

This data supplements the data collected from Open Finance Providers.

Open Finance Providers supply externally verifiable financial behaviour, such as:

- Banking Transactions
- Existing Loans
- Credit History
- Tax Compliance (where applicable)

The applicant-submitted vehicle data provides collateral information that is generally unavailable through Open Finance providers.

The Auto Loan Agent combines both sources — behavioural creditworthiness and collateral value — to produce a more complete credit assessment, including the Loan-to-Value ratio used in underwriting.

---

# 12B.6 Mock Data Requirements

Applicant Vehicle Records

30

Currency

PKR

---

# 12C. Property Collateral Data

---

# 12C.1 Purpose

Property Collateral Data is **not an Open Finance Provider**.

As with vehicle collateral, none of the 8 connected providers has any reason to know the market value of a specific property. A genuine valuation would require a government Land Registry connector, which does not exist in this platform's architecture.

For Home Loan applications, the property value, type, and location are defined by the loan application itself. The fintech's loan application form collects this directly from the applicant (typically from a sale agreement or valuation report) and passes it to the Open Finance Platform alongside the aggregated Open Finance data.

The requesting Fintech is responsible for collecting this data from the applicant and providing it, together with the aggregated Open Finance data, to the Home Loan Agent.

---

# 12C.2 Document Flow

Applicant

↓

Fintech

↓

Open Finance Platform

↓

Home Loan Agent

The Open Finance Platform does not persist this data as a provider database.

It is considered an application-specific input.

---

# 12C.3 Required Documents

For the PoC, the following are supported:

1. Sale Agreement
2. Property Valuation Report
3. Title Deed (copy)

---

# 12C.4 Property Details

Purpose

Describes the property being financed and its declared value.

Important Variables

- Property Value
- Property Type (House, Apartment, Plot)
- Location / City
- Property Area
- Ownership Type

Common Derived Variables

Loan-to-Value (LTV) Ratio

Formula

Loan Amount

/

Property Value

---

# 12C.5 Usage in Home Loan

This data supplements the data collected from Open Finance Providers.

Open Finance Providers supply externally verifiable financial behaviour, such as:

- Banking Transactions
- Existing Loans
- Credit History
- Tax Compliance
- Utility Payment Behaviour
- Investment Holdings

The applicant-submitted property data provides collateral information that is generally unavailable through Open Finance providers.

The Home Loan Agent combines both sources — behavioural creditworthiness and collateral value — to produce a more complete credit assessment, including the Loan-to-Value ratio used in underwriting.

---

# 12C.6 Mock Data Requirements

Applicant Property Records

30

Currency

PKR
