# Credit scoring engine: trained model first, rules as the fallback

The ML foundation (dataset preparation, training pipeline, inference module, consent-aware feature extraction, the
PDO score mapping, and the first integration into the four agents) is Kinza's work on `data/dataset-addition`. This
document describes how it is wired into the platform for the MVP, and what it can and cannot claim.

## What it is, honestly

**A demo-grade model, not a validated credit model.**

- Trained on a public US financial dataset (amounts in **dollars**), 2,000 users.
- The "default" label is **synthetic**: a rule over the dataset's own columns (bureau score under 600, a dark-web
  card, or heavy card stress). It is not repayment history, so the model can only learn to imitate that rule.
- Two features, both unit-free: **debt burden ratio** and **credit utilisation**. The same model serves all four use
  cases; use-case specifics (loan-to-value, tenure, business checks) stay in the rule-based hard stops.
- Held-out ROC-AUC about **0.65**. Useful as a signal, not as proof of predictive power. `app/models/model_summary.json`
  has the numbers.

Present it as "ML-assisted scoring (demo model)". Do not present it as validated.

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
2. **Inputs outside the training range.** Each model records the 1st-99th percentile of its features; an input outside
   it would make the model extrapolate. The rules score instead (`model_input_out_of_range`).
3. **Gross disagreement.** If the model and the rules land two risk segments apart (low vs high), the rules decide
   (`model_disagrees_with_rules`).
4. **Failure.** A missing model file, a bad payload or a library error falls back to the rules
   (`scored_by_rules_fallback`). A model that cannot score never blocks a decision.

Whichever engine produced the answer is in the result: `scoringEngine` (`ml`, `rules`, `rules_fallback`),
`modelVersion`, and `engineNote` (why, on a fallback). The portal shows it as the model label on the case.

## The score

`P(default)` from a logistic regression, mapped to 300-900 with the points-to-double-the-odds scorecard:

    score = offset + factor * ln(good:bad odds),   factor = PDO / ln 2,   offset = base_score - factor * ln(base_odds)

The calibration is stored **in the model bundle** and anchored to the training population: **600 points at the
population's own odds, 50 points to double the odds**. (The common bank-portfolio calibration, 620 at 100:1, assumes a
1% default rate and scores every applicant of this 11%-default population as high risk.) Segments use the platform's
cutoffs: 700+ low risk, 560-699 medium, below 560 high.

## What changed from the first integration, and why

| first version | now | why |
|---|---|---|
| `monthly_income`, `credit_history_length` and loan-to-value as features | two unit-free ratios | The training data is in dollars and the platform's is in rupees: a scaler fitted on one saturated on the other, so a Rs 150,000 applicant scored 894 whether their debt burden was 42% or 99%. Loan-to-value, home loan-to-value and profit margin were constants in training (no information); credit history length was derived from age. |
| 620 points at 100:1 odds | 600 points at the population's odds | see above |
| XGBoost / random forest / `shap` | logistic regression | identical metrics on these features; removes `xgboost` and `shap` (which were never in `requirements.txt`, so two of four models could not load in the container) |
| model sentences written into `flags` | codes in `flags`, sentences in `explainableDecisionFactors` | the portal maps flags by code |
| first consenting institution only | most conservative reading across all consenting bureaus | |
| rules replaced | rules kept as the fallback | |
| personal columns (gender, address, coordinates, birth date) in the committed CSV | amounts and label only | the model never used them |

## Operating it

- **Config:** `SCORING_ENGINE` in `.env` / `infra/docker/docker-compose.yml` (default `ml`).
- **Retrain:** the service serves the v2 stacked-ensemble models. Rebuild the datasets
  (`apps/ai-core/scripts/build_dataset`, see `docs/dataset_report/README.md`), then run
  `python apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving data/final apps/ai-core/app/models`
  and `python apps/ai-core/scripts/register_models.py`. The bundles are pickled with specific library versions;
  `requirements.txt` pins them, so change the pins and retrain together.
- **Legacy model:** `scripts/train_models.py` (the two-feature logistic demo) refuses to write into `app/models`
  while v2 models are registered; use `--out DIR` to train it elsewhere.
- **Regenerate the dataset** (`scripts/prepare_dataset.py`) needs the raw files in `data/`. They are no longer tracked in git (they were LFS pointers, and a hosted clone tried to fetch the 1.26 GB file); get them from Kinza and keep them local. They are git-ignored.
  The transactions file is 1.26 GB. They are not needed to retrain or run.

## Known limits and next steps

- Replace the synthetic label with real outcomes as soon as any exist; until then the model cannot claim predictive power.
- The model's features are approximations of the training definitions (monthly debt service is taken as 3.5% of
  the outstanding balance in training; at runtime it is the real debt service plus the requested instalment).
- One model for four use cases. Per-use-case models are only worth building when use-case-specific data exists.
- `low_risk` is rare by construction (about 15% of the training population, and it needs a very low debt burden and utilisation).
- Check the dataset's source and licence before relying on it beyond a demo.
