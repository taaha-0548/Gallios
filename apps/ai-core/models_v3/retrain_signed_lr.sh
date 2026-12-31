#!/usr/bin/env bash
# Retrain the four deployable (live) stacks with the sign-constrained LR learner, then their extra-model comparisons.
cd "$(dirname "$0")/../../.." || exit 1
M=apps/ai-core/models_v3
S=apps/ai-core/scripts/model_v2
step() { local name=$1; shift; [ -f "$M/done/$name" ] && { echo "skip $name"; return; }
  echo "$(date +%T) start $name"
  if "$@" >> "$M/log_$name.txt" 2>&1; then touch "$M/done/$name"; echo "$(date +%T) done $name"; else echo "$(date +%T) FAILED $name"; fi; }
for uc in bnpl car_loan home_loan sme_lending; do
  step "train_${uc}_deployable" env FEATURE_SETS=deployable python -I $S/train_models_v2.py data/model_ready $M apps/ai-core/app/models $uc
done
for uc in bnpl car_loan home_loan sme_lending; do
  step "extra_${uc}_deployable" python -I $S/extra_models.py data/model_ready $M $uc deployable
done
echo "$(date +%T) retrain finished"
