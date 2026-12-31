"""Inventory entries for sources that were evaluated but are NOT in the consolidated files.

Every URL here was checked to respond during the 2026-12-14 research pass (see consolidation_report.md).
Where no URL is given, none was verified and none is invented.
"""

PARTNERSHIP_NOTE = ("No public borrower-level release. Access needs a data-sharing agreement with the institution, "
                    "documented customer consent and compliance with SBP rules and applicable data-protection law.")

OTHER_SOURCES = [
    # --- downloaded, not consolidated -------------------------------------------------------
    dict(source_id="lending_club", source_name="LendingClub loans 2007-2014 (Kaggle devanshi23)",
         country="USA", currency="USD", status="superseded",
         status_reason="Superseded by lending_club_2007_2018, which contains these loans (coverage check in the "
                       "report). Kept as raw for reproducibility of dataset v1.0.0.",
         label="loan_status", data_nature="real anonymised lender records"),
    dict(source_id="uci_taiwan_credit_card_default", source_name="Default of Credit Card Clients (Taiwan, 2005)",
         publisher="UCI Machine Learning Repository, id 350 (Yeh & Lien 2009)",
         original_url="https://archive.ics.uci.edu/dataset/350/default+of+credit+card+clients",
         country="TWN", currency="TWD", licence="CC BY 4.0", status="downloaded_not_consolidated",
         status_reason="Revolving credit-card accounts with a next-month payment-default label; the product and label "
                       "do not match BNPL instalment loans or any other use case.",
         label="default payment next month (1 = yes)", data_nature="real anonymised lender records"),
    dict(source_id="pbs_hies_2024_25", source_name="PBS Household Integrated Economic Survey 2024-25 (microdata)",
         country="PAK", currency="PKR", status="downloaded_not_consolidated",
         status_reason="Pakistani household survey: income, expenditure, assets, liabilities and household "
                       "enterprises, but no loan-level repayment outcome. Cannot be stacked with loan books without "
                       "fabricating a label. Useful as Pakistani population context.",
         label="none", data_nature="real survey microdata"),
    dict(source_id="pk_ecommerce", source_name="Pakistan's Largest E-Commerce Dataset (2016-18), cleaned",
         country="PAK", currency="PKR", status="downloaded_not_consolidated",
         status_reason="Pakistani order lines (payment method incl. COD / Easypaisa / JazzCash, cancellations, "
                       "refunds) with no credit product and no repayment outcome.",
         label="none", data_nature="real anonymised transaction records"),
    dict(source_id="sbp_aggregate_statistics", source_name="SBP aggregate statistics (NPLs, credit by borrower, "
                                                            "advances classification, finance by type)",
         country="PAK", currency="PKR", status="downloaded_aggregate_only",
         status_reason="Official Pakistani aggregates (portfolio and NPL totals). Not record-level, so not "
                       "consolidated; usable as Pakistani benchmarks for the record-level files.",
         label="none (aggregate)", data_nature="official aggregate statistics"),
    dict(source_id="source_data_dictionaries", source_name="Data dictionaries for L&T and LendingClub",
         country="", currency="", status="documentation",
         status_reason="Column definitions used for the metadata files.", label="n/a", data_nature="documentation"),
    # --- present in the project, origin unrecorded ------------------------------------------
    *[dict(source_id=s, source_name=n, country=c, currency=cur, status="present_unused_origin_unrecorded",
           status_reason="Already in data/external/raw but its origin and licence are not recorded anywhere in the "
                         "project; not a loan book with repayment outcomes. Not used.",
           label=lab, data_nature=nat)
      for s, n, c, cur, lab, nat in [
          ("paysim", "PaySim mobile-money simulation", "", "", "isFraud (fraud, not credit)", "synthetic (simulated)"),
          ("ibm_telco", "IBM Telco customer churn sample", "USA", "USD", "Churn (not credit)", "sample data"),
          ("berka", "Berka / PKDD'99 Czech bank (derived extracts)", "CZE", "CZK", "not in extracted files",
           "real anonymised bank records (derived extracts)"),
          ("fed_scf_2022", "US Survey of Consumer Finances 2022", "USA", "USD", "none", "real survey microdata"),
          ("olist", "Olist Brazilian e-commerce", "BRA", "BRL", "none", "real anonymised transaction records"),
      ]],
    # --- not downloaded: access restricted ---------------------------------------------------
    dict(source_id="kiva_loans", source_name="Kiva loans (incl. Pakistani field partners)",
         publisher="Kiva Microfunds", original_url="https://www.kiva.org/build/data-snapshots",
         country="PAK;IND;multi", currency="multi (incl. PKR)", status="not_downloaded_access_restricted",
         status_reason="Snapshot links on the page point to s3.kiva.org, which did not resolve; the public GraphQL "
                       "and v1 APIs (api.kivaws.org) returned HTTP 403 to this client. Not circumvented. Also note: "
                       "Kiva 'defaulted' reflects repayment to Kiva lenders via field partners, not necessarily the "
                       "borrower. Request access from Kiva for a Pakistani microloan outcome sample.",
         label="loan status incl. paid / defaulted (API)", data_nature="real loan records"),
    dict(source_id="kaggle_kiva_crowdfunding", source_name="Data Science for Good: Kiva Crowdfunding (Kaggle)",
         original_url="https://www.kaggle.com/datasets/kiva/data-science-for-good-kiva-crowdfunding",
         country="multi (incl. PAK)", currency="multi (incl. PKR)", status="not_downloaded_requires_login",
         status_reason="Kaggle download needs an account/API token (none configured). Contains Pakistani microloans "
                       "but only funding status, no repayment outcome, so it could not be consolidated anyway.",
         label="none (funding status only)", data_nature="real loan records"),
    dict(source_id="bondora_loan_dataset", source_name="Bondora public loan dataset",
         original_url="https://www.bondora.com/en/public-reports", country="EST;FIN;ESP;SVK", currency="EUR",
         status="not_downloaded_access_restricted",
         status_reason="Public-reports page and file returned HTTP 403 to this client; terms of use for the dataset "
                       "were not found. Not circumvented.",
         label="not verified (dataset not accessible)", data_nature="real loan records"),
    # --- not downloaded: registration / licence ---------------------------------------------
    dict(source_id="freddie_mac_sfll", source_name="Freddie Mac Single-Family Loan-Level Dataset",
         original_url="https://www.freddiemac.com/research/datasets/sf-loanlevel-dataset", country="USA",
         currency="USD", status="not_downloaded_requires_registration",
         status_reason="Free registration and acceptance of terms required. Would provide true mortgage outcomes "
                       "for the home-loan use case.", label="monthly delinquency / zero-balance codes",
         data_nature="real loan records"),
    dict(source_id="fannie_mae_sflp", source_name="Fannie Mae Single-Family Loan Performance Data",
         original_url="https://capitalmarkets.fanniemae.com/credit-risk-transfer/fannie-mae-single-family-loan-performance-data",
         country="USA", currency="USD", status="not_downloaded_requires_registration",
         status_reason="Registration required. Would provide true mortgage outcomes.",
         label="monthly delinquency status", data_nature="real loan records"),
    dict(source_id="wb_enterprise_survey_pak_2022", source_name="World Bank Enterprise Survey, Pakistan 2022",
         original_url="https://microdata.worldbank.org/catalog/6461", country="PAK", currency="PKR",
         status="not_downloaded_external_portal",
         status_reason="Firm-level Pakistani survey (1,300 firms per catalog); the catalog redirects downloads to "
                       "enterprisesurveys.org (external portal, account terms apply). Has access-to-finance questions but no loan "
                       "repayment outcome.", label="none", data_nature="real survey microdata"),
    dict(source_id="wb_findex_2021_pak", source_name="Global Findex 2021, Pakistan microdata",
         original_url="https://microdata.worldbank.org/catalog/4691", country="PAK", currency="",
         status="not_downloaded_out_of_scope",
         status_reason="Individual survey on account ownership and borrowing (1,002 cases per catalog); no loan "
                       "outcome, so it cannot be a credit-risk record. Access terms on the catalog page.",
         label="none", data_nature="real survey microdata"),
    dict(source_id="wb_bangladesh_microcredit_panel",
         source_name="Bangladesh Long-Term Impact of Microcredit (1991-92, 1998-99)",
         original_url="https://datacatalog.worldbank.org/search/dataset/0047473/bangladesh-long-term-impact-of-microcredit-impacts-1991-1992",
         country="BGD", currency="BDT", status="not_downloaded_requires_registration",
         status_reason="Household panel with loan-level repayment modules (1998-99 round) under a World Bank research "
                       "data licence. Candidate South Asian microcredit outcome source; requires a licence request.",
         label="loan repayment (survey-reported)", data_nature="real survey microdata"),
    dict(source_id="kurosaki_pk_mfi", source_name="Pakistani MFI repayment records 1998-2007 (Kurosaki 2012 study)",
         original_url="https://www.ier.hit-u.ac.jp/~kurosaki/mf_pak_stdef4.pdf", country="PAK", currency="PKR",
         status="not_public",
         status_reason="Research paper on a Pakistani MFI's borrower and instalment records; the data is not "
                       "publicly released. Contact the authors / institution for access.",
         label="instalment repayment delays / default", data_nature="real loan records"),
    # --- Pakistani institutional sources: partnership and consent required -------------------
    dict(source_id="pk_sbp_ecib", source_name="SBP electronic Credit Information Bureau (eCIB)",
         original_url="https://www.sbp.org.pk/our-operations/consumer-protection#credit-bureaus", country="PAK",
         currency="PKR", status="requires_partnership_consent",
         status_reason="Borrower-level credit reports are available only to regulated financial institutions, for "
                       "their own customers. " + PARTNERSHIP_NOTE, label="n/a", data_nature="restricted"),
    dict(source_id="pk_private_credit_bureaus", source_name="Licensed private credit bureaus (e.g. Tasdeeq, DataCheck)",
         original_url="https://tasdeeq.com/", country="PAK", currency="PKR", status="requires_partnership_consent",
         status_reason="Licensed under the Credit Bureaus Act, 2015; data for members with a permissible purpose "
                       "and borrower consent. " + PARTNERSHIP_NOTE, label="n/a", data_nature="restricted"),
    *[dict(source_id=s, source_name=n, country="PAK", currency="PKR", status="requires_partnership_consent",
           status_reason=PARTNERSHIP_NOTE, label="n/a", data_nature="restricted")
      for s, n in [("pk_banks_loan_books", "Pakistani bank / DFI consumer, auto, housing and SME loan books"),
                   ("pk_bnpl_providers", "Pakistani BNPL / digital nano-lending providers"),
                   ("pk_digital_wallets", "Digital wallets (JazzCash, Easypaisa, others)"),
                   ("pk_telecom_operators", "Mobile network operators (airtime, top-up, tenure data)"),
                   ("pk_utilities", "Electricity DISCOs and gas utilities (bill payment histories)"),
                   ("pk_fbr", "Federal Board of Revenue (tax filing status, NTN)")]],
    # --- evaluated and excluded: synthetic / derivative / unverifiable ----------------------
    dict(source_id="hf_mstz_nbfi", source_name="NBFI vehicle loan repayment (HF mstz/nbfi)",
         original_url="https://huggingface.co/datasets/mstz/nbfi", country="", currency="",
         status="excluded_unverified_derivative",
         status_reason="Dataset card lists features that mirror Home Credit's application table (income, owns car, "
                       "credit, annuity, ...); origin undocumented; licence given only as 'cc'. Likely duplicates "
                       "Home Credit records.", label="default", data_nature="unverified"),
    dict(source_id="hf_africa_synth_bnpl_nigeria", source_name="africa-synth-banking-bnpl-nigeria",
         original_url="https://huggingface.co/datasets/electricsheepafrica/africa-synth-banking-bnpl-nigeria",
         country="NGA", currency="", status="excluded_synthetic",
         status_reason="Synthetic data per its name; synthetic records are out of scope.", label="", data_nature="synthetic"),
    dict(source_id="hf_bnpl_thailand_synthetic", source_name="bnpl-micro-installments-thailand",
         original_url="https://huggingface.co/datasets/thanatchon36/bnpl-micro-installments-thailand",
         country="THA", currency="", status="excluded_synthetic",
         status_reason="Repository files are synthetic simulations (synthetic_*.csv, REPORT_synthetic.md).",
         label="", data_nature="synthetic"),
    dict(source_id="hf_rsali_bnpl_credit_performance", source_name="bnpl-credit-performance",
         original_url="https://huggingface.co/datasets/rsali/bnpl-credit-performance", country="", currency="",
         status="excluded_unverified_provenance",
         status_reason="No dataset card, no stated origin or licence; cannot be verified as real BNPL data.",
         label="unknown", data_nature="unverified"),
]
