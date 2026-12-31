#!/bin/bash
# start the federated runs once the main v3 queue (second pass + extra learners) has finished (RAM is tight;
# the Pakistani queue may still be running, so the small FL tasks go first in run_fl.sh)
cd "$(dirname "$0")/.."
until grep -q "queue finished" models_v3/run_queue.log 2>/dev/null; do sleep 60; done
bash models_fl/run_fl.sh
