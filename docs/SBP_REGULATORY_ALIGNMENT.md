# SBP regulatory limits vs. the scoring implementation, and feature gaps

Research date: 2026-12-06, extended 2026-12-31 (consumer clean limits, microfinance, IFRS 9, SECP digital lending). This document records what State Bank of Pakistan (SBP) rules say about the four
products, compares them with what `apps/ai-core` enforces today, and lists the feature changes the research supports.
Nothing here is legal advice; confirm limits with the partner bank's compliance team before relying on them.

## 1. Verified regulatory limits

Each row was read in an SBP primary document unless marked otherwise.

| Rule | Limit | Source | Status |
|---|---|---|---|
| Consumer financing DBR (R-3) | Total monthly amortisation of consumer financing at most **40%** of net disposable income (was 50%) | SBP BPRD Circular Letter 29/2021 (23 Sep 2021) | Primary, read |
| Auto: minimum down payment (R-12) | **30%** of vehicle value (was 15%), so loan-to-value at most **70%** | BPRD CL 29/2021 | Primary, read |
| Auto: maximum tenor (R-11) | 5 years (2021); then **3 years above 1,000 cc, 5 years up to 1,000 cc** | BPRD CL 29/2021; BPRD CL 19/2022 (24 May 2022) | Primary, read |
| Auto: aggregate limit per borrower | **Rs 3,000,000** across all banks/DFIs | BPRD CL 29/2021 | Primary, read |
| Auto: imported vehicles | New and used imported vehicles **not eligible** | BPRD CL 29/2021 (O-7) | Primary, read |
| Personal loans: maximum tenor (R-17) | 4 years (was 5) | BPRD CL 29/2021 | Primary, read |
| Housing: maximum tenor (HF-4) | **30 years** (10 for renewable-energy finance) | SBP Prudential Regulations for Housing Finance, updated 18 Aug 2026 | Primary, read |
| Housing: loan-to-value (HF-5) | **90:10** | same | Primary, read |
| Housing: DBR (HF-6) | Housing plus all other consumer-financing amortisation at most **65%** of net disposable income; PBA proxy models for informal income | same | Primary, read |
| SME: clean exposure (R-9) | Cash-flow based facilities secured only by personal guarantee: at most **PKR 50 million** per SME, excluding the sponsor's consumer limits | SBP Prudential Regulations for SME Financing, 16 Jul 2026 | Primary, read |
| SME: per-party exposure (R-5) | Micro/small up to PKR 100M, medium up to PKR 500M | same | Primary, read |
| Consumer clean limits (R-8) | Credit cards + personal loans: **Rs 3M** clean, **Rs 7M** clean + secured, in aggregate from all banks/DFIs; prime customers Rs 7M clean, of which personal loans at most Rs 4M | SBP BPRD Circular Letter 26/2020 (29 Jun 2020) | Primary (SBP circular page, via search index) |
| Housing (re-checked) | Tenor 30 years, LTV 90:10, DBR 65% incl. other consumer financing; the 2017 rules were 25 years, 85:15, 50% | SBP PRs for Housing Finance, SHSFD Circular 4/2026 annex; 2017 annex (superseded) | Primary |
| Housing: Apna Ghar | HF-3 and HF-7 relaxed for that programme only | SBP SHSFD Circular 2/2026 (28 Apr 2026) | Primary; programme-specific, not applied |
| Microfinance banks | General loan up to **Rs 500,000**; microenterprise and housing up to **Rs 5M** (housing only for annual income up to Rs 1.5M); credit report needed from Rs 25,000 and no older than one month | SBP PRs for Microfinance Banks, 16 May 2025 (ACFID Circular 1/2025) | Primary; applies only if the lender is an MFB |
| IFRS 9 (banks, from 1 Jan 2024) | Default presumed at **90 days past due**, significant increase in credit risk at **30 DPD**; PD/LGD/EAD models must be forward-looking (macro overlay); no direct stage 3 to stage 1 upgrade | SBP IFRS 9 Application Instructions (BPRD Circular 3/2022, annex II); BPRD CL 7/2023 | Primary |
| Credit information | Lenders report all borrowers to eCIB monthly; credit reports may also come from SBP-licensed private bureaus (Credit Bureau Act 2015) | SBP eCIB FAQs; FTC framework (BPRD Circular 4/2025) | Primary |
| BNPL (banks) | No BNPL-specific SBP regulation found; bank BNPL is treated as consumer financing (DBR 40%, Rs 3M clean limit, 4-year tenor) | | Not found; treatment is our reading |
| BNPL / nano loans (non-banks) | SECP, not SBP, regulates NBFC lenders: digital nano loans capped at Rs 25,000 per app and Rs 75,000 across apps, tenor at most 90 days; Circular 12/2024 added BNPL and embedded lending; NBFC lending amendments notified 14 Nov 2025 | SECP Circular 10/2023, Circular 12/2024, SECP press release 14 Nov 2025 | Primary (SECP); APR caps in Circular 15/2023 and Circular 26/2026 **not read**, not used |

### What I could not confirm
- **The MFB debt-burden ratio.** A secondary site says 50%; I did not find it in the regulation text, so it is not used.
- **SECP APR caps.** Reports cite 90% (new) and 70% (repeat borrowers) for nano loans; the SECP primary text with those
  numbers was not read, so they are not in the config.
- **sbp.org.pk blocks automated page fetches (HTTP 403).** The December 2026 extension was verified from SBP's own
  pages as indexed by search (titles, dates and quoted text), not by downloading the PDFs. Re-read the PDFs before go-live.
- **Later changes to the auto and consumer limits.** I found no amendment after May 2022, but an absence in search
  is not proof. Treat the 2021-22 figures as "last confirmed", and re-check before go-live.
- **How SBP defines "net disposable income"** for the 40% test, and whether the 2021 exemptions for locally
  assembled vehicles up to 1,000 cc, Roshan Apni Car and local EVs were fully removed (BPRD CL 19/2022 says the
  other 2021 amendments now apply to them too, with a 5-year tenor cap up to 1,000 cc).
- **The Rs 10M SME clean limit** I quoted earlier came from a 2024 circular (SHSFD 3/2024). The July 2026
  regulation supersedes it with PKR 50M.
- **The housing limits** were first seen in a Dawn report (21 Aug 2026), then confirmed in the SBP document.

## 2. What the platform enforces today

All limits are hard-coded constants in `apps/ai-core/app/scoring/rules/*_agent.py`. The ML engine
(`app/scoring/engine.py`) lets the rules' hard stops stand, so these constants decide declines in both modes.

| Product | Check | Platform value | SBP | Gap |
|---|---|---|---|---|
| Car | DBR hard stop (`HARD_STOP_DTI`) | 0.55 | 0.40 | Platform approves up to 15 points above what a bank may lend |
| Car | LTV hard stop (`HARD_STOP_LTV`) | 0.90 | 0.70 | Platform allows 10% down; SBP requires 30% |
| Car | Recommended tenor | "60_months" for low risk | 36 months above 1,000 cc | No engine capacity in payload, so cannot be checked |
| Car | Aggregate auto limit | not checked | Rs 3M | Missing |
| Car | Imported vehicle | not checked | ineligible | No payload field |
| Home | DBR hard stop | 0.50 | 0.65 | Platform is stricter: a lender policy choice, not a violation |
| Home | LTV | **computed as 0.80 always** (`down_pct = 0.20` is assumed) | 0.90 | The 0.85 hard stop can never fire; the real requested amount is ignored |
| Home | Recommended tenor | 240 months max | 360 | Conservative, acceptable |
| BNPL | DBR hard stop | 0.65 | none | Internal policy |
| SME | D/E hard stop | 3.0 | none | Internal policy |
| SME | Clean-exposure cap | not checked | PKR 50M | Missing |
| All | EMI used in DBR | `amount / tenure` (zero markup) | amortised payment incl. markup | DBR understated |

The last row matters most for accuracy. Rs 3M over 60 months at 12% markup is about Rs 66.7k a month amortised,
against Rs 50k under the flat formula, so DBR is understated by roughly a third. Fixing it needs an assumed markup rate
per product, which is a business decision (see section 5).

## 3. Rule: the stricter of policy and regulation

A regulatory limit is a ceiling, not a target. The effective hard stop should be `min(lender policy, SBP limit)`:
home DBR stays at the platform's 0.50 policy even though SBP allows 0.65, while car DBR drops from 0.55 to 0.40
because the regulation binds. Scoring curves keep their existing denominators, so scores for compliant applicants do
not shift; only the decline boundary and the flags change.

### Implemented (step 1)

- Limits live in `packages/use-case-config/sbp_limits.json`, loaded by `app/config/sbp_limits.py`.
- **Car:** decline at DBR 0.40 (was 0.55) and LTV above 0.70 (was 0.90); declines carry the extra flags `sbp_dbr_cap` /
  `sbp_min_down_payment`. New soft flags `tenure_exceeds_sbp_max` (over 60 months) and `auto_limit_exceeds_sbp_cap`
  (over Rs 3M). Recommended tenor is capped at the config maximum.
- **Home:** LTV is now requested amount / property value (it was fixed at 0.80, so the hard stop never fired); the old
  0.80 is used only when either value is missing. Effective DBR and LTV stops are unchanged (0.50 / 0.85, the platform
  policy is stricter than SBP). New flag `tenure_exceeds_sbp_max` (over 360 months). Side effect: `asset_coverage` now uses
  the real requested amount instead of 80% of the property value, which can move home scores.
- **Not done (step 1):** SME clean cap and the ML feature additions in section 4 (see decisions below).

### Implemented (step 3, 2026-12-31)

- `sbp_limits.json` gains `consumer.clean_limit_pkr` and the related R-8 limits, `consumer.personal_loan_max_tenor_months`,
  the SME per-party limits, and new sections `microfinance`, `ifrs9`, `secp_digital_lending` and `bnpl`, each with its source.
- **BNPL:** flags `amount_exceeds_sbp_clean_consumer_limit` (over Rs 3M) and `tenure_exceeds_sbp_max` (over 48 months).
- **SME:** flags `amount_exceeds_sbp_sme_clean_cap` (over PKR 50M), `amount_exceeds_sbp_small_enterprise_limit` (over 100M) and
  `amount_exceeds_sbp_sme_per_party_limit` (over 500M). They are flags, not declines: the payload carries neither the
  security nor the enterprise size, and the clean limits are aggregates across all lenders.
- **ML outputs:** `pakistanCalibration` re-expresses the model PD at the SBP June 2026 infection ratio for the product
  (`packages/use-case-config/pk_calibration.json`), and `ficoStyleScore` shows the platform score on a 300-850 scale.
  Neither changes the score or the decision.
- **Labels:** the training targets map onto the IFRS 9 presumptions as follows: LendingClub "charged off" and SBA
  "charged off" are later than 90 DPD; Home Credit "payment difficulties" (late on at least one of the first instalments) and
  L&T first-EMI default are earlier, closer to the 30 DPD stage-2 trigger. The research report states this.
- Existing unit tests and golden fixtures were **not** re-run for these changes; any that exercise car DBR between 0.40
  and 0.55, car LTV between 0.70 and 0.90, home LTV, or an exact EMI/DBR value will need updated expectations.

### Implemented (step 2: decisions taken)

1. **Amortised EMI.** `app/config/emi.py` replaces `amount / tenure` in all nine places that estimate the instalment
   (four rules scorecards, four ML agents, `entity_engine`). Markup is an **assumption** in `sbp_limits.json`: SBP policy
   rate 12% (MPC, 26 Oct 2026) plus a spread of 3 points for car and home and 4 for SME; BNPL stays at 0%, so its
   result is unchanged. For example, Rs 3M over 60 months: Rs 71.4k (was Rs 50k) at 15%; Rs 20M over 240 months: Rs 263k
   (was Rs 83k). DBRs, and therefore declines, rise accordingly. Replace the spreads with the partner bank's actual rates.
2. **Engine capacity and import status.** `vehicleDetails.engineCapacityCC` and `vehicleDetails.isImported` are now optional
   fields in the scoring request. `isImported: true` declines (`imported_vehicle_not_eligible`). Above 1,000 cc the tenor
   cap is 36 months (flag `tenure_exceeds_sbp_max`, recommended tenor capped). With no engine capacity the scorer assumes
   up to 1,000 cc and adds `engine_capacity_unknown` when the requested tenor is over 36 months. **The intake form does
   not collect these fields yet** (`apps/gallio-web`, `applications.service.ts` required-field list).
3. **ML feature additions: deferred, by decision.** Retraining on the current data would not help: the car book has no
   income column, the SME model needs cash-flow fields absent from the SBA book, and the home set has 12k rows. Do it
   when an income-bearing auto book or real repayment outcomes (collected via `SCORING_ENGINE=shadow`) are available.
   Until then the rules supply affordability, and the `dbr` they compute is now amortised.

## 4. Feature recommendations (ML models)

Source: model metrics in `apps/ai-core/app/models/*_model_metrics.json`, the serving features in
`app/ml/feature_mapper.py`, and the research below. The research results are abstracts I read, not full papers, so
they indicate direction, not effect size in Pakistan.

| Use case | Test AUC | Features now | Add | Why |
|---|---|---|---|---|
| Car | 0.62 | 12, no income or affordability | `payment_to_income`, `dbr_after_loan`, `down_payment_pct`, `tenor_months`, `employment_years` | Auto-default studies list income, employment stability and external credit score as top drivers; these are unit-free and mirror the SBP tests. Needs an income-bearing training book (the L&T book has none). |
| SME | 0.70 (0.83 with all research columns) | 5 | monthly inflow mean and coefficient of variation, months with negative net flow, revenue trend, FBR filing consistency | The live model sees almost no cash-flow information. The bank connector already holds it. |
| Home | 0.68 | 13, 12k training rows | `dbr_after_loan`, tenor; try a shallower, more regularised model | Training set is small; stacking may overfit. |
| BNPL | 0.76 | 20 | airtime/wallet frequency and recency | Alternative-data studies (mostly Africa) report signal for thin files. |

Caveats: wallet, utility and telco columns in the current training data are matched from surveys and carry no real
default signal, so adding more of them will not help until real repayment outcomes exist. Collect them in
`SCORING_ENGINE=shadow` first. Check any alternative-data feature for fairness before it affects a decision.

## 5. Remaining decisions

1. Confirm the markup spreads with the partner bank (section 3 of step 2 above).
2. Add engine capacity and import status to the intake form and the application's required fields.
3. Source an income-bearing auto training book, or start collecting outcomes, before the ML feature work.
4. Whether the Rs 3M and tenor flags should become manual-review routes in pipeline-crew.

## 6. Sources

Added 2026-12-31:
- SBP BPRD Circular Letter 26 of 2020 (clean limits): https://www.sbp.org.pk/circulars/bprd-circular-letter-no-26-of-2020
- SBP Prudential Regulations for Consumer Financing (2016 consolidation, superseded in part): https://www.sbp.org.pk/publications/prudential/PRs-Consumer.pdf
- SBP Housing Finance PRs, SHSFD Circular 4/2026 annex: https://www.sbp.org.pk/assets/documents/circulars/SHSFD-2026-C4-Annex.pdf
- SBP SHSFD Circular 2 of 2026 (Apna Ghar): https://www.sbp.org.pk/circulars/shsfd-circular-no-02-of-2026
- SBP Prudential Regulations for Microfinance Banks (16 May 2025): https://www.sbp.org.pk/publications/prudential/PRs-Microfinance-Banks-2025.pdf
- SBP ACFID Circular 1 of 2025: https://www.sbp.org.pk/circulars/acfid-circular-no-01-of-2025
- SBP IFRS 9 Application Instructions (BPRD Circular 3/2022, annex II): https://www.sbp.org.pk/assets/documents/circulars/BPRD-2022-C3-Annex-II.pdf
- SBP FAQs on eCIB: https://www.sbp.org.pk/faqs/faqs-credit-information-bureau-cib
- SBP Business Conduct and Fair Treatment of Consumers framework: https://www.sbp.org.pk/assets/documents/circulars/BPRD-2025-C4-BCFRF.pdf
- SECP press release, NBFC lending amendments (14 Nov 2025): https://www.secp.gov.pk/wp-content/uploads/2025/11/Press-Release-SECP-Notifies-Comprehensive-Amendments-in-Lending-Framework-under-NBFC-Regulations-2008.pdf
- SECP press release on digital nano lending (Aug 2023): https://www.secp.gov.pk/wp-content/uploads/2023/08/Press-Release-Aug-7-SECP-strengthens-measures-to-prevent-predatory-lending-in-Digital-Nano-Lending.pdf
- SECP circulars index: https://www.secp.gov.pk/laws/circulars/

Earlier:

- SBP BPRD Circular Letter 29 of 2021: https://www.sbp.org.pk/circulars/bprd-circular-letter-no-29-of-2021
- SBP BPRD Circular Letter 19 of 2022: https://www.sbp.org.pk/circulars/bprd-circular-letter-no-19-of-2022
- SBP Prudential Regulations for Housing Finance (updated 18 Aug 2026): https://www.sbp.org.pk/assets/documents/circulars/SHSFD-2026-C4-Annex.pdf
- SBP Prudential Regulations for SME Financing (16 Jul 2026): https://www.sbp.org.pk/assets/documents/laws_regulations/Updated_Prudential_Regulations_for_SME_Financing-July_16_2026.pdf
- SBP SHSFD Circular 3 of 2024 (superseded SME clean limit): https://www.sbp.org.pk/circulars/shsfd-circular-no-03-of-2024
- Dawn, "SBP extends housing loan tenor to 30 years", 21 Aug 2026: https://www.dawn.com/news/2024210
- Auto-default and alternative-data literature (abstracts only): ACM DL 10.1145/3789297.3789299 and 10.1145/3778450.3778458; arXiv 2602.01824
