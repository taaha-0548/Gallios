#!/bin/sh
# Retry flaky registry downloads during docker build (Corepack / pnpm).
set -e
attempt=1
max="${MAX_ATTEMPTS:-5}"
while [ "$attempt" -le "$max" ]; do
  if "$@"; then
    exit 0
  fi
  echo "[docker-retry] attempt $attempt/$max failed: $*"
  attempt=$((attempt + 1))
  sleep $((attempt * 5))
done
echo "[docker-retry] giving up after $max attempts"
exit 1
