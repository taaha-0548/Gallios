# Gallios training datasets: sources and construction (Pakistan-calibrated)

Built by `apps/ai-core/scripts/build_dataset/` (`download_sources.py`, `download_berka.py`, `build_gallios_datasets.py`).
Raw downloads are in `data/external/raw/<source>/`.

## Output files

| File | Rows | Columns | Default rate | Validation AUC* |
|---|---|---|---|---|
| `gallios_bnpl_dataset.csv` | 307,511 | 95 | 8.07% | 0.767 |
| `gallios_car_loan_dataset.csv` | 233,154 | 43 | 21.71% | 0.645 |
| `gallios_home_loan_dataset.csv` | 15,357 | 55 | 19.03% | 0.704 |
| `gallios_sme_lending_dataset.csv` | 897,167 | 66 | 17.56% | 0.820 |
| `gallios_master_dataset.csv` | 1,453,189 | 195 | – | – |

\* Hold-out AUC of a plain XGBoost model on 25% of the data (up to 200k sampled rows). It is a sanity check that no target leakage remains, not a tuned result.

- `samples/`: 5,000-row random previews of each file. The full files are too large for editor previews.
- `data_dictionary.csv`: every column with its domain, type, share filled, use cases and provenance.
- `dataset_summary.csv`: rows, columns and default rate per use case.

Columns are named `<domain>__<feature>`. Domains per use case follow `packages/use-case-config/use_case_config.json` and `docs/use case to db mapping.md`. Each row also has:

- `target_default`: the label, 1 = default / charged off / payment difficulty
- `<domain>__provenance`: where that domain's values came from
- `pk_context__*`: Pakistani province, urban/rural and household size
- `derived__*`: ready-made model features (`dbr`, `credit_utilization`, `cash_flow_stability`, `credit_history_length`, `car_ltv`, `asset_coverage`, `profit_margin`) where the data allows

**All money columns are in PKR.** Columns ending `_pkr_2016_18` are Pakistani e-commerce rupees at 2016–18 prices.

## How much of the data is Pakistani

There is **no public Pakistani loan book with observed defaults**. SBP, eCIB, banks, JazzCash/Easypaisa, telcos, DISCOs and FBR do not release borrower-level data. So the **target label must come from foreign lending books**.

Everything else that can be Pakistani now is:

| | Pakistani source |
|---|---|
| Currency | Every amount in PKR. Home Credit and Lending Club incomes are calibrated so their median equals the **HIES 2024-25 median household income (PKR 49,333 per month)**. L&T and SBA are converted at fixed FX rates. |
| Geography | Every row has a Pakistani province and urban/rural flag from a matched HIES household |
| Wallet | HIES (Easypaisa/JazzCash and bank account ownership, committee payments) and the Pakistani e-commerce dataset (COD vs Easypaisa/JazzCash payment shares, cancellations, refunds) |
| Telco | HIES mobile and internet charges, smartphone ownership, internet use |
| Utility | HIES electricity, gas and water bills (households) and business utility charges (enterprises) |
| Investment | HIES savings, gold and jewellery, shares and securities, dividends |
| SME financials | HIES Section 11 household enterprises: revenue, operating cost, profit margin, assets, taxes and licence fees, digital-platform selling |
| E-commerce | Pakistani e-commerce vendor storefronts (orders, GMV, cancel and refund rates, wallet share) |

Pakistani-sourced (matched) feature columns per file: **BNPL 24/86, car loan 3/35, home loan 14/45, SME 21/56**. SME also has 15 columns matched from a foreign donor, Lending Club. Counts match `docs/dataset_report/tables/tab_summary.tex`. The remaining columns are the base dataset's own borrower records, which carry the default signal.

**Still foreign:** the base loan books, and the SME bureau block, since there is no public Pakistani credit-bureau data.

## Sources

### Base datasets (these carry the real default label)

| Use case | Dataset | Target | Original source | Mirror downloaded |
|---|---|---|---|---|
| BNPL | **Home Credit Default Risk**: point-of-sale and consumer instalment lender in emerging markets | `TARGET` = payment difficulties | https://www.kaggle.com/c/home-credit-default-risk | Hugging Face `mohameddhameem/home-credit-default-risk` |
| Car loan | **L&T Vehicle Loan Default** (India, the closest market to Pakistan). Asset cost is mostly two-wheeler scale: median PKR 234k after conversion. | `loan_default` | https://www.kaggle.com/datasets/avikpaul4u/vehicle-loan-default-prediction | GitHub `xavierigneous/Vehicle-Loan-Default-Prediction` `Data/train.csv` |
| Home loan | **Lending Club 2007–2014**, `purpose ∈ {house, home_improvement}` | Charged Off, Default or Late 31–120 = 1; Fully Paid = 0 | https://www.kaggle.com/datasets/devanshi23/loan-data-2007-2014 | Hugging Face `zafar0171/loan_default_dataset` |
| SME | **U.S. SBA 7(a) national loans** (Li, Mickel & Taylor, 2018) | `MIS_Status` CHGOFF = 1, P I F = 0 | https://www.kaggle.com/datasets/mirbektoktogaraev/should-this-loan-be-approved-or-denied | Hugging Face `MaddRaf/SBAnational` |

### Pakistani sources for the missing domains

| Dataset | Original source | Used for |
|---|---|---|
| **PBS Household Integrated Economic Survey (HIES) 2024-25**, Stata microdata, 29,788 households with income and 5,879 household enterprises. Sections used: 1A roster, 1B employment and income, 2C ICT, 6C/6D expenditure, 8A transfers and committees, 9B financial assets and liabilities, 11 non-agricultural enterprises. | Pakistan Bureau of Statistics, https://www.pbs.gov.pk/hies/ (file `Stata-data-1.zip`) | pk_context, wallet, telco, utility, investment, SME financials, fbr taxes |
| **Pakistan's Largest E-Commerce Dataset** (2016–18, 584k order lines, 115k customers, 659 vendor codes with at least 20 orders) | Kaggle https://www.kaggle.com/datasets/zusmani/pakistans-largest-ecommerce-dataset | BNPL wallet (customer payment behaviour), SME e-commerce (vendor storefronts) |

### Foreign source still used

| Dataset | Used for |
|---|---|
| Lending Club `small_business` borrowers (as above) | SME bureau block, because no Pakistani public bureau data exists. USD × 280. |

Earlier fillers (PaySim, IBM Telco, Berka, US SCF, Olist) are **no longer used**. Their raw downloads remain in `data/external/raw/`.

## Domain provenance per use case

| Use case | banking | bureau | telco | wallet | fbr | utility | investment | ecommerce | pk_context |
|---|---|---|---|---|---|---|---|---|---|
| BNPL | native (PKR-calibrated) | native | native phone flags + **HIES** | **HIES + PK e-com** | – | – | – | – | **HIES** |
| Car loan | native (INR × 3.3) | native | – | – | native (PAN ≈ NTN flag) | – | – | – | **HIES** |
| Home loan | native (PKR-calibrated) | native | – | – | native (income verification) | **HIES** | **HIES** | – | **HIES** |
| SME | native (USD × 280) + **HIES enterprise** | Lending Club | – | – | native (NAICS, age, employees) + **HIES taxes** | **HIES enterprise** | – | **PK e-com vendors + HIES** | **HIES** |

### How matching works
A matched domain takes a real record from the donor dataset:

1. Rank each row of the base dataset and each donor record on one shared key that is **never the target**:
   - HIES households ↔ income (survey-weighted)
   - car loans ↔ vehicle cost vs household income
   - HIES enterprises ↔ loan size, within the same sector group (manufacturing, trade, services, …)
   - e-commerce ↔ spend or GMV
2. Give each row the donor record with the nearest rank, with a small amount of jitter.
3. Carry household bills and assets across as a share of the HIES household's income, then multiply by the base row's PKR income. This keeps bill-to-income and asset-to-income ratios realistic.

Matched columns are real Pakistani distributions, but **they carry no independent default signal**. Their only link to default comes through the matching key.

### Leakage controls
- **SBA:** `ChgOffPrinGr`, `ChgOffDate`, `BalanceGross`, `DisbursementDate` and **`Term`** are dropped. Term is shortened or zeroed on charged-off loans: median 49 months vs 84 for repaid, and Term = 0 means a 92% default rate. With it, AUC was 0.98.
- **Lending Club:** only origination-time fields are kept. Grade and interest rate are excluded.
- **Home Credit:** all history is from before the application.

## Limitations
- **Labels are not Pakistani.** Default behaviour reflects Home Credit's markets, India (L&T), and the US (Lending Club, SBA).
- **SME loan scale:** SBA amounts converted at USD × 280 (median PKR 25.2M) are far larger than the matched Pakistani micro-enterprises (median revenue PKR 0.96M per year). Don't build loan-to-revenue ratios across these sources.
- **Car loans are mostly two-wheeler scale** and have **no income** column. Use LTV, bureau EMI and bureau score instead.
- **Taxes:** only 0.2% of HIES enterprises report paying taxes or licence fees, which reflects Pakistan's informal sector. `fbr__pays_business_taxes` is therefore sparse.
- **E-commerce prices** are 2016–18 PKR, not adjusted for inflation.
- **Home loans** are home-related personal loans, not mortgages, and there are only 15k rows.
- **FX rates are fixed approximations:** 1 INR = 3.3 PKR and 1 USD = 280 PKR.
- **Licences:** Home Credit is Kaggle competition data (research and non-commercial use). PBS microdata is subject to the PBS data dissemination policy, so cite PBS HIES 2024-25. Check each licence before commercial use.
