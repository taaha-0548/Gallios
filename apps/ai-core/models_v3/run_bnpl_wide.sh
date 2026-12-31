#!/usr/bin/env bash
# v4 experiment: wide Home Credit history aggregates, then the tuned LightGBM with and without them.
cd "$(dirname "$0")/../../.." || exit 1
S=apps/ai-core/scripts/model_v2
W=data/model_ready/history/home_credit_wide.csv
[ -f "$W" ] || python -I $S/hc_wide.py data/external/raw/home_credit "$W" || exit 1
python -I $S/hc_wide_eval.py data/model_ready data/consolidated/cleaned/by_source "$W" apps/ai-core/models_v3/improve
