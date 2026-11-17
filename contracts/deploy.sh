#!/bin/sh
# One-shot AuditLedger deploy for docker-compose.ledger.yml (idempotent).
# Writes /deployments/<chainId>.json, which pipeline-crew reads (LEDGER_DEPLOYMENT_FILE).
set -eu

: "${RPC_URL:?RPC_URL required}"
until cast block-number --rpc-url "$RPC_URL" >/dev/null 2>&1; do
  echo "waiting for $RPC_URL ..."; sleep 1
done
CHAIN_ID=$(cast chain-id --rpc-url "$RPC_URL")
OUT="/deployments/${CHAIN_ID}.json"

if [ -f "$OUT" ]; then
  ADDR=$(sed -n 's/.*"address":"\(0x[0-9a-fA-F]*\)".*/\1/p' "$OUT")
  if [ -n "$ADDR" ] && [ "$(cast code "$ADDR" --rpc-url "$RPC_URL")" != "0x" ]; then
    echo "AuditLedger already deployed at $ADDR (chain $CHAIN_ID)"
    exit 0
  fi
  echo "stale deployment file (no code at $ADDR) - redeploying"
fi

# Build in a scratch copy: the source mount is read-only.
rm -rf /tmp/build && cp -r /contracts /tmp/build && cd /tmp/build
mkdir -p deployments
forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --broadcast --slow
cp "deployments/${CHAIN_ID}.json" "$OUT"
echo "wrote $OUT"; cat "$OUT"; echo
