#!/usr/bin/env bash
# Resumable v3 experiment runner (repository root as cwd). Each step runs in its own process and leaves a marker
# in apps/ai-core/models_v3/done/ when it succeeds; rerunning skips finished steps.
cd "$(dirname "$0")/../../.." || exit 1
M=apps/ai-core/models_v3
S=apps/ai-core/scripts/model_v2
step() {  # name, command...
  local name=$1; shift
  [ -f "$M/done/$name" ] && { echo "skip $name"; return; }
  echo "$(date +%T) start $name"
  if "$@" >> "$M/log_$name.txt" 2>&1; then touch "$M/done/$name"; echo "$(date +%T) done $name"; else echo "$(date +%T) FAILED $name"; fi
}
for uc in bnpl car_loan home_loan sme_lending; do
  for fs in deployable research; do
    step "train_${uc}_${fs}" env FEATURE_SETS=$fs python -I $S/train_models_v2.py data/model_ready $M apps/ai-core/app/models $uc
  done
done
for uc in bnpl car_loan home_loan sme_lending; do
  step "imbalance_${uc}" python -I $S/imbalance_study.py data/model_ready $M $uc
done
echo "$(date +%T) all steps finished"
