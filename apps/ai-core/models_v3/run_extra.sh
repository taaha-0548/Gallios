#!/usr/bin/env bash
# Extra learners (WoE-LR, LightGBM, CatBoost, HistGBM, ExtraTrees, MLP) after the main experiment; resumable.
cd "$(dirname "$0")/../../.." || exit 1
M=apps/ai-core/models_v3
for uc in home_loan car_loan sme_lending bnpl; do
  for fs in deployable research; do
    name="extra_${uc}_${fs}"
    [ -f "$M/done/$name" ] && { echo "skip $name"; continue; }
    echo "$(date +%T) start $name"
    if python -I apps/ai-core/scripts/model_v2/extra_models.py data/model_ready $M $uc $fs >> "$M/log_$name.txt" 2>&1; then
      touch "$M/done/$name"; echo "$(date +%T) done $name"; else echo "$(date +%T) FAILED $name"; fi
  done
done
echo "$(date +%T) extra finished"
