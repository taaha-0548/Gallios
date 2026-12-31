#!/bin/bash
# federated experiments, one task at a time (low RAM); resumable via fl_<task>.json
cd "$(dirname "$0")/.."
for t in pk_credit_access home_loan sme_lending car_loan bnpl pk_cod_nonpayment pk_order_failure; do
  if [ -f models_fl/fl_$t.json ] && [ "$t" != pk_credit_access ]; then echo "skip $t"; continue; fi
  echo "$(date +%H:%M:%S) start $t"
  python -I scripts/federated/run_fl.py models_fl $t > models_fl/log_$t.txt 2>&1 && echo "$(date +%H:%M:%S) done $t" || echo "$(date +%H:%M:%S) FAILED $t"
done
echo "all fl finished"
