#!/usr/bin/env bash
# Wait for the current main run, then: second main pass (steps reset after the data changes), then extra learners.
cd "$(dirname "$0")" || exit 1
until grep -q "all steps finished" run_all.log 2>/dev/null; do sleep 60; done
bash run_all.sh > run_all_pass2.log 2>&1
bash run_extra.sh > run_extra.log 2>&1
echo "queue finished"
