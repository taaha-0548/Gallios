#!/usr/bin/env bash
# v4 experiment: legitimate origination-time identifiers + tuned LightGBM on the research sets.
cd "$(dirname "$0")/../../.." || exit 1
for uc in sme_lending car_loan home_loan bnpl; do
  echo "$(date +%T) start $uc"
  python -I apps/ai-core/scripts/model_v2/improve_ids.py data/model_ready data/consolidated/cleaned/by_source \
    apps/ai-core/models_v3/improve "$uc" > "apps/ai-core/models_v3/improve/log_$uc.txt" 2>&1 \
    && echo "$(date +%T) done $uc" || echo "$(date +%T) FAILED $uc"
done
