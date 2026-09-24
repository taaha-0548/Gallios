# Gallios AI � Database Documentation

## 1. Overview

All 28 provider databases are hosted inside a **single PostgreSQL 16 instance** running as a Docker container. Each provider has a dedicated, isolated database. Isolation is enforced at the application layer: each NestJS microservice connects exclusively to its own database via the DB_NAME environment variable and has no credentials or knowledge of any other database.

**Database Engine:** PostgreSQL 16 (Alpine)
**ORM:** TypeORM 0.3.x with schema synchronize enabled
**Schema Strategy:** TypeORM auto-synchronizes tables from entity class definitions on every service startup. No manual SQL migrations are required for PoC.

---

## 2. The 28 Databases

| # | Database Name | Provider | Domain |
|---|---|---|---|
| 1 | bank001_db | HBL | Commercial Bank |
| 2 | bank002_db | Meezan Bank | Commercial Bank |
| 3 | bank003_db | UBL | Commercial Bank |
| 4 | bank004_db | MCB | Commercial Bank |
| 5 | bank005_db | Bank Alfalah | Commercial Bank |
| 6 | cb001_db | National Credit Bureau | Credit Bureau |
| 7 | wal001_db | JazzCash | Digital Wallet |
| 8 | wal002_db | Easypaisa | Digital Wallet |
| 9 | wal003_db | SadaPay | Digital Wallet |
| 10 | wal004_db | NayaPay | Digital Wallet |
| 11 | utl001_db | K-Electric | Utility |
| 12 | utl002_db | SSGC | Utility |
| 13 | utl003_db | PTCL | Utility |
| 14 | utl004_db | StormFiber | Utility |
| 15 | utl005_db | KWSC | Utility |
| 16 | fbr001_db | Federal Board of Revenue | Tax Authority |
| 17 | tel001_db | Jazz | Telco |
| 18 | tel002_db | Zong | Telco |
| 19 | tel003_db | Telenor | Telco |
| 20 | tel004_db | Ufone | Telco |
| 21 | inv001_db | AKD Securities | Investment |
| 22 | inv002_db | Arif Habib Limited | Investment |
| 23 | inv003_db | JS Global | Investment |
| 24 | inv004_db | UBL Funds | Investment |
| 25 | inv005_db | Al Meezan Investments | Investment |
| 26 | eco001_db | Daraz | E-Commerce |
| 27 | eco002_db | Shopify | E-Commerce |
| 28 | eco003_db | Foodpanda | E-Commerce |

---

## 3. Schema Documentation by Domain

---

### 3.1 Commercial Bank Schema (bank001_db - bank005_db)

Identical schema across all 5 bank databases. Supports both individual customers and SME businesses.

#### Table: customers

| Column | Type | Constraints | Description |
|---|---|---|---|
| customer_id | uuid | PK, auto-generated | Unique customer identifier |
| cnic | varchar(15) | NOT NULL | National identity card number |
| first_name | varchar(100) | NOT NULL | Customer first name |
| last_name | varchar(100) | NOT NULL | Customer last name |
| date_of_birth | date | NOT NULL | Date of birth |
| gender | varchar(20) | NOT NULL | Gender |
| marital_status | varchar(20) | NOT NULL | Marital status |
| phone_number | varchar(50) | NOT NULL | Contact phone |
| email | varchar(100) | NOT NULL | Email address |
| address | text | NOT NULL | Physical address |
| occupation | varchar(100) | nullable | Current occupation |
| employer_name | varchar(200) | nullable | Employer name |
| employment_type | varchar(30) | nullable | Type of employment |
| employment_start_date | date | nullable | Employment start date |
| annual_income_declared | decimal(15,2) | nullable | Self-declared annual income |
| created_at | timestamp | DEFAULT NOW() | Record creation timestamp |

#### Table: businesses

| Column | Type | Constraints | Description |
|---|---|---|---|
| business_id | uuid | PK, auto-generated | Unique business identifier |
| ntn | varchar(20) | NOT NULL | National Tax Number |
| business_registration_number | varchar(50) | NOT NULL | SECP registration number (BRN) |
| business_name | varchar(255) | NOT NULL | Legal business name |
| incorporation_date | date | NOT NULL | Date of incorporation |
| legal_structure | varchar(50) | NOT NULL | e.g., Pvt. Ltd., Sole Proprietor |
| industry | varchar(100) | NOT NULL | Industry sector |
| phone_number | varchar(50) | NOT NULL | Business phone |
| email | varchar(100) | NOT NULL | Business email |
| registered_address | text | NOT NULL | SECP registered address |
| annual_turnover_declared | decimal(15,2) | NOT NULL | Declared annual turnover |
| created_at | timestamp | DEFAULT NOW() | Record creation timestamp |

#### Table: accounts

| Column | Type | Constraints | Description |
|---|---|---|---|
| account_id | uuid | PK, auto-generated | Unique account identifier |
| customer_id | uuid | nullable, FK -> customers | Owner (if individual) |
| business_id | uuid | nullable, FK -> businesses | Owner (if business) |
| account_number | varchar(50) | NOT NULL | Bank account number |
| account_type | varchar(30) | NOT NULL | e.g., Current, Savings, CASA |
| currency | varchar(3) | NOT NULL | ISO currency code (e.g., PKR) |
| opened_date | date | NOT NULL | Date account was opened |
| status | varchar(20) | NOT NULL | e.g., Active, Dormant, Closed |

#### Table: transactions

| Column | Type | Constraints | Description |
|---|---|---|---|
| transaction_id | uuid | PK, auto-generated | Unique transaction identifier |
| account_id | uuid | NOT NULL, FK -> accounts | The account this transaction belongs to |
| merchant_id | uuid | nullable, FK -> merchants | Merchant if POS/online transaction |
| counterparty_id | uuid | nullable, FK -> counterparties | Transfer counterparty |
| transaction_date | timestamp | NOT NULL | Date and time of transaction |
| amount | decimal(15,2) | NOT NULL | Transaction amount |
| direction | varchar(10) | NOT NULL | DEBIT or CREDIT |
| transaction_type | varchar(50) | NOT NULL | e.g., Transfer, POS, IBFT, ATM |
| payment_channel | varchar(30) | NOT NULL | e.g., Mobile App, Branch, ATM |
| description | text | nullable | Narration / description |
| running_balance | decimal(15,2) | NOT NULL | Account balance after transaction |

#### Table: account_daily_balances

| Column | Type | Constraints | Description |
|---|---|---|---|
| id | uuid | PK | Unique record identifier |
| account_id | uuid | NOT NULL, FK -> accounts | Associated account |
| balance_date | date | NOT NULL | Date of the balance snapshot |
| closing_balance | decimal(15,2) | NOT NULL | End-of-day balance |
| currency | varchar(3) | NOT NULL | ISO currency code |

#### Table: loans

| Column | Type | Constraints | Description |
|---|---|---|---|
| loan_id | uuid | PK, auto-generated | Unique loan identifier |
| customer_id | uuid | nullable, FK -> customers | Borrower (if individual) |
| business_id | uuid | nullable, FK -> businesses | Borrower (if business) |
| loan_type | varchar(30) | NOT NULL | e.g., Personal, Home, Auto, SME |
| approved_amount | decimal(15,2) | NOT NULL | Total approved loan amount |
| outstanding_balance | decimal(15,2) | NOT NULL | Remaining balance to pay |
| interest_rate | decimal(5,2) | NOT NULL | Annual interest rate (%) |
| monthly_installment | decimal(15,2) | NOT NULL | Monthly EMI amount |
| start_date | date | NOT NULL | Loan disbursement date |
| maturity_date | date | NOT NULL | Final repayment date |
| status | varchar(20) | NOT NULL | e.g., Active, Closed, Defaulted |

#### Table: loan_repayments

| Column | Type | Constraints | Description |
|---|---|---|---|
| repayment_id | uuid | PK | Unique repayment record |
| loan_id | uuid | NOT NULL, FK -> loans | Associated loan |
| payment_date | date | NOT NULL | Date payment was made |
| amount_paid | decimal(15,2) | NOT NULL | Amount paid in this installment |
| payment_method | varchar(30) | NOT NULL | e.g., Online Transfer, Cash |

#### Table: cards

| Column | Type | Description |
|---|---|---|
| card_id | uuid | PK |
| customer_id / business_id | uuid | Card holder |
| card_type | varchar(30) | Debit, Credit, Prepaid |
| card_network | varchar(20) | VISA, Mastercard, UnionPay |
| last_four_digits | varchar(4) | Last 4 digits of card number |
| expiry_date | date | Card expiry |
| status | varchar(20) | Active, Blocked, Expired |

#### Table: fixed_deposits

| Column | Type | Description |
|---|---|---|
| deposit_id | uuid | PK |
| customer_id / business_id | uuid | Account holder |
| deposit_amount | decimal(15,2) | Principal amount |
| interest_rate | decimal(5,2) | Annual rate |
| start_date | date | FD start date |
| maturity_date | date | FD end date |
| status | varchar(20) | Active, Matured, Redeemed |

#### Table: merchants (Bank-specific)

| Column | Type | Description |
|---|---|---|
| merchant_id | uuid | PK |
| merchant_name | varchar(200) | Merchant name |
| merchant_category_code | varchar(10) | MCC code |
| city | varchar(100) | City |

#### Entity Relationship Diagram (Bank)

`
customers (1) ---< (N) accounts ---< (N) transactions
customers (1) ---< (N) cards
customers (1) ---< (N) loans ---< (N) loan_repayments
customers (1) ---< (N) fixed_deposits
customers (1) ---< (N) account_daily_balances [via accounts]

businesses (1) ---< (N) accounts
businesses (1) ---< (N) cards
businesses (1) ---< (N) loans
businesses (1) ---< (N) fixed_deposits
`

---

### 3.2 Credit Bureau Schema (cb001_db)

#### Table: borrowers

| Column | Type | Description |
|---|---|---|
| borrower_id | uuid | PK |
| customer_id | uuid | nullable, links to master population |
| business_id | uuid | nullable, links to master population |
| cnic | varchar(15) | National ID (individual) |
| business_registration_number | varchar(50) | SECP BRN (business) |
| first_reported_date | date | First time this borrower appeared in bureau |
| last_updated_date | date | Last data refresh date |

#### Table: lending_institutions

| Column | Type | Description |
|---|---|---|
| institution_id | uuid | PK |
| institution_name | varchar(200) | Bank/Lender name |
| institution_type | varchar(50) | Bank, MFI, Leasing Co. |
| regulator | varchar(100) | SBP, SECP, etc. |
| status | varchar(20) | Active, Inactive |

#### Table: credit_accounts

| Column | Type | Description |
|---|---|---|
| credit_account_id | uuid | PK |
| borrower_id | uuid | FK -> borrowers |
| institution_id | uuid | FK -> lending_institutions |
| account_number | varchar(50) | Lender account number |
| loan_type | varchar(30) | Personal, Home, SME, Credit Card |
| secured_flag | boolean | Secured or unsecured |
| approved_amount | decimal(15,2) | Approved credit limit |
| outstanding_balance | decimal(15,2) | Current outstanding |
| credit_limit | decimal(15,2) | nullable, credit card limit |
| monthly_installment | decimal(15,2) | EMI amount |
| interest_rate | decimal(5,2) | Annual interest rate |
| account_status | varchar(30) | Active, Closed, Delinquent |
| opened_date | date | Account open date |
| closed_date | date | nullable, closure date |

#### Table: repayment_history

| Column | Type | Description |
|---|---|---|
| repayment_id | uuid | PK |
| credit_account_id | uuid | FK -> credit_accounts |
| installment_due_date | date | When payment was due |
| installment_amount | decimal(15,2) | Amount due |
| payment_date | date | When actually paid |
| paid_amount | decimal(15,2) | Amount paid |
| days_past_due | integer | 0 = on time, >0 = late |

#### Table: defaults

| Column | Type | Description |
|---|---|---|
| default_id | uuid | PK |
| credit_account_id | uuid | FK -> credit_accounts |
| default_date | date | Date of default |
| default_amount | decimal(15,2) | Amount defaulted |
| recovered_amount | decimal(15,2) | Amount recovered |
| settlement_date | date | nullable, settlement date |
| default_status | varchar(30) | Active, Settled, Written Off |

#### Table: credit_inquiries

| Column | Type | Description |
|---|---|---|
| inquiry_id | uuid | PK |
| borrower_id | uuid | FK -> borrowers |
| inquiry_date | date | Date of inquiry |
| inquiry_type | varchar(50) | Hard, Soft |
| product_type | varchar(50) | Loan type requested |

#### Entity Relationship Diagram (Bureau)

`
borrowers (1) ---< (N) credit_accounts ---< (N) repayment_history
                                        ---< (N) defaults
                                        ---> (1) lending_institutions
borrowers (1) ---< (N) credit_inquiries
`

---

### 3.3 Digital Wallet Schema (wal001_db - wal004_db)

#### Table: wallet_customers

| Column | Type | Description |
|---|---|---|
| wallet_customer_id | uuid | PK |
| customer_id | uuid | nullable, FK to master population |
| cnic | varchar(15) | National ID |
| mobile_number | varchar(20) | Registered mobile number |
| registration_date | date | Account opening date |
| kyc_level | varchar(20) | Level 0, 1, 2, 3 |

#### Table: wallets

| Column | Type | Description |
|---|---|---|
| wallet_id | uuid | PK |
| wallet_customer_id | uuid | FK -> wallet_customers |
| wallet_type | varchar(20) | Personal, Merchant |
| currency | varchar(3) | PKR |
| opened_date | date | Open date |
| wallet_status | varchar(20) | Active, Suspended |

#### Table: wallet_transactions

| Column | Type | Description |
|---|---|---|
| transaction_id | uuid | PK |
| wallet_id | uuid | FK -> wallets |
| transaction_date | timestamp | Date/time of transaction |
| amount | decimal(12,2) | Amount |
| direction | varchar(10) | DEBIT or CREDIT |
| transaction_type | varchar(50) | Transfer, Bill Payment, Topup |
| channel | varchar(30) | App, USSD, Agent |
| status | varchar(20) | Success, Failed, Pending |

#### Table: wallet_merchants

| Column | Type | Description |
|---|---|---|
| merchant_id | uuid | PK |
| merchant_name | varchar(200) | Merchant name |
| category | varchar(100) | Food, Transport, Retail |
| city | varchar(100) | City |

---

### 3.4 Utility Schema (utl001_db - utl005_db)

Identical schema across all utility providers. The SERVICE_TYPE env var identifies the utility type (Electricity, Gas, Internet, Water).

#### Table: utility_customers

| Column | Type | Description |
|---|---|---|
| utility_customer_id | uuid | PK |
| customer_id | uuid | nullable |
| business_id | uuid | nullable |
| cnic | varchar(15) | nullable, individual identifier |
| business_registration_number | varchar(50) | nullable, business identifier |
| customer_name | varchar(200) | Full name |
| registration_date | date | Service registration date |

#### Table: utility_accounts

| Column | Type | Description |
|---|---|---|
| utility_account_id | uuid | PK |
| utility_customer_id | uuid | FK -> utility_customers |
| service_id | uuid | FK -> utility_services |
| account_number | varchar(50) | Consumer/Reference number |
| address | text | Service address |
| connection_type | varchar(50) | Residential, Commercial, Industrial |
| connection_date | date | Date connected |
| status | varchar(20) | Active, Disconnected |

#### Table: monthly_bills

| Column | Type | Description |
|---|---|---|
| bill_id | uuid | PK |
| utility_account_id | uuid | FK -> utility_accounts |
| bill_month | date | Billing month |
| units_consumed | decimal(10,2) | Units used (kWh, cubic meters, etc.) |
| bill_amount | decimal(12,2) | Total bill amount |
| due_date | date | Payment due date |
| bill_status | varchar(20) | Paid, Unpaid, Overdue |

#### Table: bill_payments

| Column | Type | Description |
|---|---|---|
| payment_id | uuid | PK |
| bill_id | uuid | FK -> monthly_bills |
| payment_date | date | Date payment was made |
| amount_paid | decimal(12,2) | Amount paid |
| payment_method | varchar(50) | Online, Bank Branch, Cash |

---

### 3.5 FBR Schema (fbr001_db)

#### Table: taxpayers

| Column | Type | Description |
|---|---|---|
| taxpayer_id | uuid | PK |
| customer_id | uuid | nullable |
| business_id | uuid | nullable |
| cnic | varchar(15) | nullable, individual CNIC |
| business_registration_number | varchar(50) | nullable, SECP BRN |
| ntn | varchar(20) | nullable, National Tax Number |
| taxpayer_type | varchar(30) | Individual, Company, AOP |
| registration_date | date | NTN registration date |
| tax_status | varchar(20) | Active Filer, Non-Filer, Inactive |

#### Table: tax_returns

| Column | Type | Description |
|---|---|---|
| return_id | uuid | PK |
| taxpayer_id | uuid | FK -> taxpayers |
| tax_year | integer | e.g., 2024 |
| filing_date | date | Date filed |
| gross_income | decimal(15,2) | Declared gross income |
| tax_payable | decimal(15,2) | Total tax due |
| tax_paid | decimal(15,2) | Tax paid |
| return_status | varchar(20) | Filed, Amended, Under Audit |

#### Table: tax_payments

| Column | Type | Description |
|---|---|---|
| payment_id | uuid | PK |
| taxpayer_id | uuid | FK -> taxpayers |
| payment_date | date | Date of payment |
| tax_year | integer | Tax year this payment covers |
| amount | decimal(15,2) | Amount paid |
| payment_type | varchar(50) | Advance, Withholding, Self-Assessment |
| challan_number | varchar(50) | CPR number |

#### Table: business_registrations

| Column | Type | Description |
|---|---|---|
| registration_id | uuid | PK |
| taxpayer_id | uuid | FK -> taxpayers |
| business_name | varchar(255) | Business name |
| registration_date | date | Registration date |
| legal_structure | varchar(50) | Pvt. Ltd., Sole Prop., Partnership |
| industry | varchar(100) | Industry sector |
| registration_status | varchar(20) | Active, Wound Up |

#### Table: sales_tax_profiles

| Column | Type | Description |
|---|---|---|
| profile_id | uuid | PK |
| taxpayer_id | uuid | FK -> taxpayers |
| str_number | varchar(50) | Sales Tax Registration Number |
| registration_date | date | Registration date |
| status | varchar(20) | Active, Inactive |

---

### 3.6 Telco Schema (tel001_db - tel004_db)

#### Table: subscribers

| Column | Type | Description |
|---|---|---|
| subscriber_id | uuid | PK |
| customer_id | uuid | nullable |
| business_id | uuid | nullable |
| cnic | varchar(15) | nullable, individual CNIC |
| business_registration_number | varchar(50) | nullable, BRN for business SIMs |
| mobile_number | varchar(20) | MSISDN (phone number) |
| registration_date | date | SIM activation date |
| subscriber_status | varchar(20) | Active, Blocked, Ported Out |
| biometric_verified | boolean | NADRA biometric verification status |

#### Table: mobile_connections

| Column | Type | Description |
|---|---|---|
| connection_id | uuid | PK |
| subscriber_id | uuid | FK -> subscribers |
| sim_number | varchar(20) | ICCID |
| connection_type | varchar(20) | Prepaid, Postpaid |
| activation_date | date | Connection activation date |
| status | varchar(20) | Active, Suspended |

#### Table: monthly_postpaid_bills

| Column | Type | Description |
|---|---|---|
| bill_id | uuid | PK |
| connection_id | uuid | FK -> mobile_connections |
| bill_month | date | Billing period |
| call_charges | decimal(10,2) | Voice call charges |
| data_charges | decimal(10,2) | Data usage charges |
| sms_charges | decimal(10,2) | SMS charges |
| total_bill | decimal(10,2) | Total bill amount |
| due_date | date | Payment due date |
| bill_status | varchar(20) | Paid, Unpaid |

#### Table: recharge_history (Prepaid)

| Column | Type | Description |
|---|---|---|
| recharge_id | uuid | PK |
| connection_id | uuid | FK -> mobile_connections |
| recharge_date | timestamp | Date/time of recharge |
| amount | decimal(10,2) | Recharge amount |
| channel | varchar(50) | App, Retailer, ATM |

#### Table: device_history

| Column | Type | Description |
|---|---|---|
| device_id | uuid | PK |
| connection_id | uuid | FK -> mobile_connections |
| imei | varchar(20) | Device IMEI number |
| device_brand | varchar(50) | e.g., Samsung, Apple |
| device_model | varchar(100) | Model name |
| recorded_date | date | When this device was recorded |

---

### 3.7 Investment Schema (inv001_db - inv005_db)

#### Table: investors

| Column | Type | Description |
|---|---|---|
| investor_id | uuid | PK |
| customer_id | uuid | nullable |
| business_id | uuid | nullable |
| cnic | varchar(15) | nullable, individual CNIC |
| business_registration_number | varchar(50) | nullable, business BRN |
| registration_date | date | Investor registration date |
| investor_status | varchar(20) | Active, Inactive, Suspended |

#### Table: investment_accounts

| Column | Type | Description |
|---|---|---|
| investment_account_id | uuid | PK |
| investor_id | uuid | FK -> investors |
| account_number | varchar(50) | Brokerage account number |
| account_type | varchar(30) | Trading, Retirement, Mutual Fund |
| opened_date | date | Account opening date |
| account_status | varchar(20) | Active, Dormant, Closed |

#### Table: investment_products

| Column | Type | Description |
|---|---|---|
| product_id | uuid | PK |
| product_name | varchar(200) | Name of the security |
| product_type | varchar(30) | Equity, Mutual Fund, Bond, T-Bill |
| ticker_symbol | varchar(20) | Exchange ticker |
| exchange | varchar(50) | PSX, OTC |

#### Table: investment_holdings

| Column | Type | Description |
|---|---|---|
| holding_id | uuid | PK |
| investment_account_id | uuid | FK -> investment_accounts |
| product_id | uuid | FK -> investment_products |
| quantity | decimal(15,4) | Units/shares held |
| average_cost | decimal(15,4) | Average purchase price |
| current_value | decimal(15,2) | Current market value |

#### Table: investment_transactions

| Column | Type | Description |
|---|---|---|
| transaction_id | uuid | PK |
| investment_account_id | uuid | FK -> investment_accounts |
| product_id | uuid | FK -> investment_products |
| transaction_date | timestamp | Date/time |
| transaction_type | varchar(20) | BUY, SELL, DIVIDEND |
| quantity | decimal(15,4) | Units traded |
| price | decimal(15,4) | Price per unit |
| total_amount | decimal(15,2) | Total transaction value |
| status | varchar(20) | Settled, Pending, Cancelled |

#### Table: dividend_payments

| Column | Type | Description |
|---|---|---|
| dividend_id | uuid | PK |
| investment_account_id | uuid | FK -> investment_accounts |
| product_id | uuid | FK -> investment_products |
| payment_date | date | Dividend payment date |
| amount | decimal(12,2) | Dividend amount |
| dividend_type | varchar(20) | Cash, Bonus |

---

### 3.8 E-Commerce Schema (eco001_db - eco003_db)

#### Table: customers

| Column | Type | Description |
|---|---|---|
| customer_id | uuid | PK |
| phone_number | varchar(30) | Primary identifier (mobile number) |
| first_order_date | date | First purchase date |

#### Table: merchants

| Column | Type | Description |
|---|---|---|
| merchant_id | uuid | PK |
| business_id | uuid | Links to business entity |
| business_registration_number | varchar(50) | SECP BRN (primary query identifier) |
| merchant_name | varchar(200) | Store/brand name |
| registration_date | date | Platform registration date |
| merchant_status | varchar(20) | Active, Suspended |

#### Table: stores

| Column | Type | Description |
|---|---|---|
| store_id | uuid | PK |
| merchant_id | uuid | FK -> merchants |
| store_name | varchar(200) | Store display name |
| store_category | varchar(100) | Electronics, Fashion, Food, etc. |
| city | varchar(100) | City of operation |
| status | varchar(20) | Active, Inactive |

#### Table: products

| Column | Type | Description |
|---|---|---|
| product_id | uuid | PK |
| store_id | uuid | FK -> stores |
| product_name | varchar(255) | Product name |
| category | varchar(100) | Product category |
| price | decimal(12,2) | Listed price |
| stock_quantity | integer | Current stock |
| status | varchar(20) | Active, Discontinued |

#### Table: orders

| Column | Type | Description |
|---|---|---|
| order_id | uuid | PK |
| store_id | uuid | FK -> stores |
| customer_id | uuid | FK -> customers |
| order_date | timestamp | Date/time of order |
| order_status | varchar(30) | Pending, Delivered, Cancelled, Refunded |
| total_amount | decimal(12,2) | Total order value |
| shipping_fee | decimal(12,2) | Delivery charge |
| discount_amount | decimal(12,2) | Discount applied |

#### Table: order_items

| Column | Type | Description |
|---|---|---|
| item_id | uuid | PK |
| order_id | uuid | FK -> orders |
| product_id | uuid | FK -> products |
| quantity | integer | Units ordered |
| unit_price | decimal(12,2) | Price at time of order |
| subtotal | decimal(12,2) | quantity x unit_price |

#### Table: payments

| Column | Type | Description |
|---|---|---|
| payment_id | uuid | PK |
| order_id | uuid | FK -> orders |
| payment_date | timestamp | Date/time of payment |
| amount | decimal(12,2) | Amount paid |
| payment_method | varchar(50) | JazzCash, Card, COD, Easypaisa |
| payment_status | varchar(20) | Success, Failed, Pending |

#### Table: refunds

| Column | Type | Description |
|---|---|---|
| refund_id | uuid | PK |
| order_id | uuid | FK -> orders |
| refund_date | date | Date of refund |
| refund_amount | decimal(12,2) | Refunded amount |
| reason | text | Reason for refund |
| refund_status | varchar(20) | Processed, Pending |

#### Entity Relationship Diagram (E-Commerce)

`
merchants (1) ---< (N) stores ---< (N) products
                               ---< (N) orders ---< (N) order_items
                                               ---< (N) payments
                                               ---< (N) refunds
customers (1) ---< (N) orders
`

---

## 4. Cross-Domain Identity Keys

The following fields serve as the natural keys for linking individuals and businesses across all domains:

| Identity | Field | Used In |
|---|---|---|
| Individual | cnic | Bank, Bureau, Wallet, Utility, FBR, Telco, Investment |
| Business | business_registration_number (BRN) | Bank, Bureau, Utility, FBR, Telco, Investment, E-Commerce |
| Individual NTN | ntn | FBR only (note: for individuals, NTN == CNIC) |
| Mobile Number | mobile_number / phone_number | Wallet, Telco, E-Commerce |

---

## 5. Notes on Schema Design

- **UUID Primary Keys:** All tables use uuid PKs auto-generated by TypeORM (using PostgreSQL's gen_random_uuid() under the hood). This avoids sequential integer PK collisions across distributed databases.
- **Nullable FKs for Dual Ownership:** Tables like ccounts, loans, and subscribers support both individual and business ownership. Either customer_id or usiness_id is set, never both simultaneously.
- **synchronize: true:** TypeORM auto-creates all tables from entity definitions on service startup. This means there is no separate SQL DDL script to maintain.
- **Date Filtering:** High-volume tables (transactions, repayment_history, monthly_bills, etc.) all support start_date and end_date query filters applied at the SQL JOIN level for efficient data retrieval.

