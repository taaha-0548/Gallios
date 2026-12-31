#!/usr/bin/env bash
# Pakistani-only experiments (data/model_ready_pk); resumable via markers in done/.
cd "$(dirname "$0")/../../.." || exit 1
M=apps/ai-core/models_pk
S=apps/ai-core/scripts/model_v2
step() { local name=$1; shift; [ -f "$M/done/$name" ] && { echo "skip $name"; return; }
  echo "$(date +%T) start $name"
  if "$@" >> "$M/log_$name.txt" 2>&1; then touch "$M/done/$name"; echo "$(date +%T) done $name"; else echo "$(date +%T) FAILED $name"; fi; }
for t in pk_credit_access pk_cod_nonpayment pk_order_failure; do
  for fs in research pca; do
    step "train_${t}_${fs}" env FEATURE_SETS=$fs python -I $S/train_models_v2.py data/model_ready_pk $M $M/unused_app_models $t
    step "extra_${t}_${fs}" python -I $S/extra_models.py data/model_ready_pk $M $t $fs
  done
  step "imbalance_${t}" python -I $S/imbalance_study.py data/model_ready_pk $M $t
done
echo "$(date +%T) pk finished"
