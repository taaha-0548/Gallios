# Credit scoring engine: trained model first, rules as the fallback

The first ML foundation (dataset preparation, training pipeline, inference module, consent-aware feature extraction,
the PDO score mapping, and the first integration into the four agents) is Kinza's work on `data/dataset-addition`.
This document describes the model the service serves now (v2, `*_ml_v4`), how it is wired into the platform, and
what it can and cannot claim. The full method and results are in `docs/dataset_report/main.pdf`.

## What it is, honestly

**One stacked-ensemble model per use case, trained on real loan outcomes, but not on Pakistani ones.**

- **Data:** the finalized datasets in `data/final/` (version 1.0.0, `DATASET_VERSION.json`). Each use case has a
  real anchor loan book with real repayment labels: Home Credit (BNPL), L&T vehicle loans, India (car), Lending
  Club home-purpose loans, US (home) and SBA 7(a), US (SME). Pakistani domains (wallet, utility, FBR, e-commerce) are
  matched in from PBS HIES 2024-25 and Pakistani e-commerce data, and amounts are converted to PKR.
- **Model:** XGBoost + HistGBM + logistic regression, combined by a logistic meta-learner (stacking). Class
  imbalance is handled by cost weighting; the unweighted meta-learner returns a calibrated probability of default.
- **Features:** only fields a connector payload supplies (`app/ml/feature_mapper.py`, `SERVING_FEATURES`): 20 for
  BNPL, 12 car, 13 home, 5 SME. Absolute loan amounts are excluded for car and home; only unit-free ratios enter.
- **Safety constraints:** risk features (loan-to-value, debt burden, days past due, utilisation, inquiries) are
  monotone, so a riskier value can never lower the PD, and stacking keeps only non-negative learner weights.
- **Held-out test ROC-AUC on real outcomes:** BNPL **0.76**, car 0.62, home **0.68**, SME **0.70** (the original
  per-use-case models scored 0.64, 0.62, 0.52 and 0.52 on the same kind of split; the two-feature demo model's 0.65
  was measured on a synthetic label and is not comparable). Metrics per model are in
  `app/models/<use_case>_model_metrics.json`.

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
- **Retrain:** the service serves the v2 stacked-ensemble models. Rebuild the datasets
  (`apps/ai-core/scripts/build_dataset`, see `docs/dataset_report/README.md`), then run
  `python apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving data/final apps/ai-core/app/models`
  and `python apps/ai-core/scripts/register_models.py`. The bundles are pickled with specific library versions;
  `requirements.txt` pins them, so change the pins and retrain together.
- **Legacy model:** `scripts/train_models.py` (the two-feature logistic demo) refuses to write into `app/models`
  while v2 models are registered; use `--out DIR` to train it elsewhere.
- **Datasets:** the finalized datasets are committed in `data/final/` (car and home as CSV, BNPL and SME as
  `.csv.zip`). Rebuilding them from the public sources is described in `docs/dataset_report/README.md`.
- **Registry:** after retraining, `scripts/register_models.py` rewrites `app/models/model_registry.json`; AI Core
  refuses to load a model whose hash does not match. Bump `model_variant` in `packages/use-case-config` so cached
  scores from the previous models are not served.

## Known limits and next steps

- **No Pakistani outcomes yet.** Run `SCORING_ENGINE=shadow` to collect model scores next to the rules' decisions,
  then recalibrate (and later retrain) on real Pakistani repayment outcomes.
- **Cut-offs are statistical, not policy.** The 560 anchor is each model's Youden threshold, and the PDs carry the
  anchor books' default rates (BNPL 8%, car 22%, home 19%, SME 18%). Credit policy should set the approve/decline
  cut-offs from Gallios's risk appetite.
- **SME live model is weak** (5 features, AUC 0.70 against 0.83 with all research columns): the payload lacks
  business revenue, age, employees and guarantee share. The SME connector should supply them.
- **Car is capped near 0.62 AUC**: the L&T book records no income, so the car model has no affordability input.
- **Pakistani domains barely reach the model.** Wallet, utility, telco and FBR features are matched from survey data
  and carry no default signal of their own; they feed the rules, not the model.
- **Explanations are partial**: the factors come from the XGBoost learner, while the PD blends XGBoost and HistGBM.
- **Monitoring:** track the input-monitor flag rate, the rules-fallback rate and input drift in production.
