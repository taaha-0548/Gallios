# Credit scoring engine: trained model first, rules as the fallback

The first ML foundation (dataset preparation, training pipeline, inference module, consent-aware feature extraction,
the PDO score mapping, and the first integration into the four agents) is Kinza's work on `data/dataset-addition`.
This document describes the model the service serves now (v2, `*_ml_v4`), how it is wired into the platform, and
what it can and cannot claim. The full method and results are in `docs/dataset_report/main.pdf`.

## What it is, honestly

**One stacked-ensemble model per use case, trained on real loan outcomes, but not on Pakistani ones.**

- **Data:** the model-ready loan books in `data/model_ready/` (built by `scripts/model_v2/build_model_datasets.py`;
  one real book per product, never pooled): Home Credit (BNPL, 307,511 loans, 8.1% default), L&T vehicle loans,
  India (car, 233,154; 21.7%), LendingClub home-purpose loans, US (home, 74,467; 17.9%) and SBA 7(a), US (SME,
  309,234; 7.3%). Split 80/20, stratified, seed 42.
- **Model (v3, `app/ml/stack.py`):** logistic regression + monotone random forest + monotone XGBoost, trained with
  5-fold out-of-fold predictions and combined by a logistic meta-learner with non-negative weights (a learner that
  would get a negative weight is dropped; the car stack keeps RF and XGBoost only). The unweighted meta-learner
  returns a calibrated probability of default; the decision threshold is the Youden point on the out-of-fold PDs.
- **Features (deployable set):** only fields a connector payload supplies (`app/ml/feature_mapper.py`): 9 for BNPL,
  8 car, 9 home, 4 SME, all unit-free (ratios, counts, normalised scores).
- **Safety constraints:** risk features (loan-to-value, debt burden, days past due, utilisation, inquiries) are
  monotone in all three learners (RF and XGBoost by monotone constraints, LR by sign-constrained coefficients: a
  constrained feature whose LR coefficient comes out with the wrong sign is dropped from the LR and the LR refitted),
  and stacking keeps only non-negative learner weights, so the stacked PD can never fall as a risk feature rises.
- **Held-out test ROC-AUC of the live (deployable) stacks:** BNPL **0.732**, car 0.617, home 0.643, SME 0.593. With
  every origination-time field (research set, not servable) the stacks reach 0.790, 0.664, 0.733 and 0.696. Metrics
  per model are in `app/models/<use_case>_model_metrics.json`; the full evaluation is in
  `docs/ieee_report/main.pdf`.

The default behaviour learned is that of Home Credit's markets, India and the US. Present it as "ML-assisted scoring
trained on international loan books"; it needs recalibration on Pakistani repayment outcomes (see Known limits)
before it can be presented as validated for Pakistan.

## How a score is produced (`app/scoring/engine.py`)

Every use case has two implementations of the same contract: `app/scoring/ml/*` (the model) and
`app/scoring/rules/*` (the original deterministic scorecards). `app/scoring/<use_case>_agent.py` are thin entry points
the orchestrator calls, so nothing upstream changed.

`SCORING_ENGINE` (read on every call, so it can be flipped without a rebuild):

| value | behaviour |
|---|---|
| `ml` (default) | the model scores; the rules take over, and say so, in the cases below |
| `rules` | the rules score; the model is not consulted |
| `shadow` | the rules score and decide; the model's score is attached (`shadow`) and logged for comparison |

In `ml` mode the rules stay in charge of:

1. **Hard stops.** If the rules decline (DBR over the limit, delinquency, default, LTV), that decision stands.
2. **Inputs the model was not trained for.** A PCA input monitor fitted on the training data rejects an applicant
   whose profile it cannot reconstruct (error above the training 99th percentile), who has a third or more of the
   features outside the central 99% training range, or who has any single feature more than one range-width beyond
   it (e.g. a utilisation of 350%). The rules score instead (`model_input_out_of_range`) and pipeline-crew sends the
   case to manual review.
3. **Gross disagreement.** If the model and the rules land two risk segments apart (low vs high), the rules decide
   (`model_disagrees_with_rules`).
4. **Failure.** A missing model file, a bad payload or a library error falls back to the rules
   (`scored_by_rules_fallback`). A model that cannot score never blocks a decision.

Whichever engine produced the answer is in the result: `scoringEngine` (`ml`, `rules`, `rules_fallback`),
`modelVersion`, and `engineNote` (why, on a fallback). The portal shows it as the model label on the case.

## The score

`P(default)` from the ensemble, mapped to 300-900 with a points-to-double-the-odds scorecard (50 points). Each model's
**decision threshold**, the PD at which it predicts a default (chosen by Youden's J on out-of-fold predictions), is
anchored at **560**, the boundary between high and medium risk:

    score = 560 + (50 / ln 2) * ln( odds(PD) / odds(threshold) ),   odds(p) = (1 - p) / p,   clamped to 300-900

So `high_risk` (below 560) means the model predicts a default; `low_risk` (700+) means default odds at least
2^(140/50), about 7x, better than the threshold. The threshold is stored in each bundle (`threshold`).

The result also carries:

- `riskIncreasingFactors` / `riskReducingFactors`: the largest TreeSHAP contributions of the XGBoost learner, as
  sentences ("Loan-to-value raises the estimated default risk"); a missing input is marked "(not provided)".
- `modelDiagnostics`: the input monitor's reconstruction error, out-of-range features, input coverage, and the
  flags `model_out_of_distribution` / `model_low_input_coverage` (fewer than half of the model's inputs present).
  pipeline-crew turns both flags into manual review.

## What changed, and why

| first version | now | why |
|---|---|---|
| `monthly_income`, `credit_history_length` and loan-to-value as features | two unit-free ratios | The training data is in dollars and the platform's is in rupees: a scaler fitted on one saturated on the other, so a Rs 150,000 applicant scored 894 whether their debt burden was 42% or 99%. Loan-to-value, home loan-to-value and profit margin were constants in training (no information); credit history length was derived from age. |
| 620 points at 100:1 odds | 600 points at the population's odds | see above |
| XGBoost / random forest / `shap` | logistic regression | identical metrics on these features; removes `xgboost` and `shap` (which were never in `requirements.txt`, so two of four models could not load in the container) |
| model sentences written into `flags` | codes in `flags`, sentences in `explainableDecisionFactors` | the portal maps flags by code |
| first consenting institution only | most conservative reading across all consenting bureaus | |
| rules replaced | rules kept as the fallback | |
| personal columns (gender, address, coordinates, birth date) in the committed CSV | amounts and label only | the model never used them |
| one synthetic-label logistic model for all four use cases (v3) | one stacked ensemble per use case on real outcomes (v4) | the synthetic label could only imitate a rule; the v2 datasets carry real repayment labels per product |
| 1st-99th percentile range check | PCA input monitor + gross out-of-range check | catches unusual combinations of individually normal values, and a single impossible value |
| `xgboost` removed | `xgboost` back, pinned with scikit-learn, numpy, pandas, scipy | the ensembles need it; pickles load only with the versions they were trained with |

## Operating it

- **Config:** `SCORING_ENGINE` in `.env` / `infra/docker/docker-compose.yml` (default `ml`).
- **Retrain (v3):** the service serves the v3 stacks (LR + random forest + XGBoost, `app/ml/stack.py`). From the
  repository root:
  `python -I apps/ai-core/scripts/model_v2/build_model_datasets.py data/consolidated/cleaned/by_source data/model_ready`,
  then `bash apps/ai-core/models_v3/run_all.sh` (resumable; trains both feature sets per use case, writes the live
  bundles to `app/models/` and runs the class-imbalance study), then
  `python -I apps/ai-core/scripts/register_models.py`. The bundles are pickled with specific library versions;
  `requirements.txt` pins them, so change the pins and retrain together. The v2 bundles are kept in
  `apps/ai-core/models_archive_v2/` for rollback.
- **Legacy model:** `scripts/train_models.py` (the two-feature logistic demo) refuses to write into `app/models`
  while v2 models are registered; use `--out DIR` to train it elsewhere.
- **Datasets:** the v3 models train on `data/model_ready/` (see its README). The v1 PKR-fused datasets in
  `data/final/` are kept for the v2 models and are no longer used for training.
- **Registry:** after retraining, `scripts/register_models.py` rewrites `app/models/model_registry.json`; AI Core
  refuses to load a model whose hash does not match. Bump `model_variant` in `packages/use-case-config` so cached
  scores from the previous models are not served.

## Known limits and next steps

- **No Pakistani outcomes yet.** Run `SCORING_ENGINE=shadow` to collect model scores next to the rules' decisions,
  then recalibrate (and later retrain) on real Pakistani repayment outcomes.
- **Cut-offs are statistical, not policy.** The 560 anchor is each model's Youden threshold, and the PDs carry the
  anchor books' default rates (BNPL 8.1%, car 21.7%, home 17.9%, SME 7.3%). Credit policy should set the approve/decline
  cut-offs from Gallios's risk appetite.
- **SME live model is weak** (4 features, AUC 0.593 against 0.696 with all research columns): the payload lacks
  business revenue, age, employees and guarantee share. The SME connector should supply them.
- **Car is capped near 0.62 AUC**: the L&T book records no income, so the car model has no affordability input.
- **Pakistani domains barely reach the model.** Wallet, utility, telco and FBR features are matched from survey data
  and carry no default signal of their own; they feed the rules, not the model.
- **Explanations are partial**: the factors come from the XGBoost learner, while the PD blends LR, RF and XGBoost.
- **LR monotonicity (fixed 2026-12-31)**: the BNPL LR learner used to lower the PD as recent inquiries rose; the LR
  is now sign-constrained (`SignedLogistic` in `app/ml/stack.py`), which drops `d_inquiries_3m` from the BNPL LR only.
  Test AUCs are unchanged to three decimals; the previous models are kept in `models_v3/pre_signed_lr/` locally.
- **Incomplete applications fall back to rules**: without the loan request (`loanContext`, and `vehicleDetails` for a
  car loan) the instalment-to-income ratio and LTV are missing, the model sees a riskier-than-average applicant, and a
  two-band disagreement with the rules sends the case to the rules. This is intended: the platform always merges the
  loan request before scoring, and complete reference applications score through the model (BNPL 578, car 592,
  medium risk). On a fallback the compliance flags the ML agent raised (Shariah, P2P velocity, collateral) are kept.
- **AUC ceiling (v4 experiment, `scripts/model_v2/improve_ids.py`)**: all six learners land within ~0.01 AUC on
  every feature set, so the data, not the algorithm, is the limit. A tuned LightGBM matches the stack (BNPL 0.789,
  car 0.664, home 0.731, SME 0.695). Origination-time identifiers with out-of-fold target encoding add +0.008 to car
  (dealer, area, loan officer; 0.672) and +0.022 to SME (lending bank, county, district; 0.717), both DeLong
  p < 0.001. For car, disbursal timing, LTV/amount relative to the dealer's and manufacturer's typical loans and
  ID-pair encodings, with a LightGBM + CatBoost blend (`scripts/model_v2/car_improve.py`), reach 0.678. These identifiers
  are Indian dealer and US bank IDs with no meaning for a Pakistani lender, so they are not
  deployed. Higher published AUCs on these data sets use leaking fields we exclude (SBA term, LendingClub grade and
  rate). BNPL with 401 wide credit-history aggregates (`scripts/model_v2/hc_wide.py`, `hc_wide_eval.py`) reaches
  0.796 (three-seed LightGBM, +0.005 over 0.791, p < 0.001).
- Synthetic training data (`scripts/model_v2/synth_oversample.py`): SMOTE-NC or Gaussian-copula defaulters added to
  the full training split never raise the test AUC (BNPL, car, home -0.001 to -0.005; SME -0.044 / -0.085), and a model
  trained on a fully synthetic book loses 0.03-0.07 AUC on real loans. A classifier separates real from synthetic
  defaulters with AUC 0.95-1.00. Synthetic rows are never used to train a deployed model. Only Pakistani HIES credit access passes 0.80 (0.813).
- **Risk-band cut-off**: the 560 anchor is the Youden threshold, which lies near the base default rate, so an applicant
  somewhat above average risk is labelled high risk. A lender-set policy cut-off can replace it without retraining.
- **Monitoring:** track the input-monitor flag rate, the rules-fallback rate and input drift in production.
