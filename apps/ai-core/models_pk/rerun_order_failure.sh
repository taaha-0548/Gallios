#!/usr/bin/env bash
# Rerun every pk_order_failure job after the AUC int32-overflow fix in metrics_v3.delong.
cd "$(dirname "$0")/../../.." || exit 1
bash apps/ai-core/models_pk/run_pk.sh
cd apps/ai-core
echo "$(date +%T) start fl pk_order_failure"
python -I scripts/federated/run_fl.py models_fl pk_order_failure > models_fl/log_pk_order_failure.txt 2>&1 && echo "$(date +%T) done fl pk_order_failure" || echo "$(date +%T) FAILED fl pk_order_failure"
echo "rerun finished"
