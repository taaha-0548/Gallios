# Blockchain audit ledger

Implements [SPEC section 3](../SPEC.md): a tamper-evident record of consent, data access,
scoring decisions and model versions, anchored on an EVM chain. Postgres stays the source
of data; the chain proves it has not been altered. **No PII goes on-chain**: only hashes,
sequence numbers and timestamps.

```
pipeline-crew agents ──append──► pipeline_audit_events (Postgres, hash chain: row_hash = H(prev ‖ entry))
                                         │  every 50 events or 30 s
                                   AnchorWorker ── Merkle root of row_hashes + chain head ──► AuditLedger.sol (Anvil / Besu)
                                         │                                                        │
GET /v1/audit/verify/:eventId ◄── row integrity · chain link · Merkle proof · contract.verifyInBatch ◄┘
```

## What is anchored

| Audit event (SPEC 3.3) | When |
|---|---|
| `CONSENT_VERIFIED` / `CONSENT_REJECTED` | Consent agent |
| `DATA_FETCHED` (per-source payload hashes) | Aggregation agent |
| `DATA_VALIDATED`, `COMPLIANCE_SCREENED`, `FEATURES_BUILT` | each agent |
| `SCORE_ISSUED` (model version, score, PD, reason-codes hash, explanation hash) | Routing agent |
| `PIPELINE_HALTED` / `PIPELINE_FAILED` | Orchestrator |
| `MODEL_REGISTERED` (artefact SHA-256, training-data SHA-256) | model registrar, on startup / retrain |

Each row's `trace_id` links a ledger record to its full distributed trace.

## Contract: `contracts/src/AuditLedger.sol`

* OpenZeppelin `AccessControl` with roles `RECORDER` (anchor worker) and `AUDITOR` (`raiseTamperAlert`).
  The admin rotates keys with `grantRole` / `revokeRole`.
* `recordBatch(batchId, merkleRoot, chainHead, firstSeq, lastSeq)`: sequence ranges only move
  forward, so an earlier range can never be re-anchored or rewritten.
* `verifyInBatch(batchId, rowHash, proof)`: OpenZeppelin `MerkleProof` (sorted pairs,
  leaf = `keccak256(rowHash)`). The contract itself confirms membership.
* `record` / `verify`: one record per event, for the sync-vs-batch overhead experiment.
* Gas (`forge test --gas-report`): one batch is about 111k gas regardless of size (about
  2.2k gas per event at 50 events); one `record()` is about 37.5k gas.

## Modes (`LEDGER_MODE` on pipeline-crew)

| Mode | Behaviour | Use |
|---|---|---|
| `off` | hash chain only | no chain node |
| `batch` (Docker default) | async Merkle batches by `AnchorWorker`; scoring never waits for the chain | production path |
| `sync` | `record()` per event inside the request | SPEC 3.8 overhead experiment |

If the chain is down, scoring continues. Batches are marked `failed` and retried in order
with backoff, and the backlog drains when the node is back. A batch already on-chain but
not yet recorded in the DB (crash between mining and bookkeeping) is recovered without a
second transaction.

## Verification (`GET /v1/audit/verify/:eventId`)

| Check | Catches |
|---|---|
| `row_integrity`: fields still hash to `row_hash` | any field edit |
| `chain_link`: `prev_hash` = previous row's `row_hash` | deleted / reordered rows |
| `merkle_proof`: proof rebuilds the batch root | row swapped after anchoring |
| `onchain`: contract holds the batch and accepts the proof | **edit + recompute the whole off-chain chain**, even with the DB root rewritten |

`status`: `verified` (green), `pending_anchor` (amber, not yet in a mined batch),
`mismatch` (red, with `reason`), `chain_unavailable`. A tampered row is always red, even
before it is anchored. `GET /v1/audit/ledger/verify` re-checks every anchored batch.

## Automatic tamper alerts

When verification finds a mismatch, the service publishes it on-chain with
`AuditLedger.raiseTamperAlert(batchId, recordId, reason)`, signed by the **AUDITOR** key
(`LEDGER_AUDITOR_KEY`, separate from the RECORDER key that anchors batches). Once an
alert is on the chain, the operator cannot quietly hide it later.

* **Triggers:** a `verify` call that returns `mismatch`, and the `TamperMonitor`, which
  re-checks every anchored batch every `LEDGER_TAMPER_SCAN_INTERVAL_S` (300 s default)
  without anyone asking.
* **One alert per finding:** stored in `ledger_tamper_alerts`, keyed by batch, event and
  reason code. Repeated checks don't spam the chain, and a failed on-chain call is
  retried the next time the finding is detected.
* **What goes on-chain:** ids, hashes and a short reason code (e.g. `row_fields_modified`). No PII.
* **Where to see them:** `GET /v1/audit/ledger/alerts` and `POST /v1/audit/ledger/scan`,
  the metric `gallio_ledger_tamper_alerts_total{outcome}`, and the contract's
  `TamperAlert` event log. Without a chain (`LEDGER_MODE=off`), alerts are recorded with
  status `local_only`.

## Frontend (apps/gallio-web)

* **Score result:** a manual-review banner with readable reasons (the score pill says
  "Manual review" instead of "approved"), the trace ID with a copy button, data quality,
  compliance flags, and a link to the audit trail.
* **`/audit/[applicationId]` (audit trail):** a timeline of every pipeline event with
  row hash, payload hash, anchor tx, and a **Verify** button per event (plus Verify all).
  The badge is green "Verified on-chain", amber "Pending anchor" or red "Mismatch", with
  the four individual checks and the tamper alert it raised.
* **`/audit` (ledger explorer):** chain status (block, batches, head on-chain vs in the
  database, backlog), tamper alerts published on-chain, recent anchored batches with
  gas, **Run tamper scan**, and lookup of any application's trail.

## Model registry

`apps/ai-core/scripts/register_models.py` writes `app/models/model_registry.json` (SHA-256
of every `.joblib` and of the training dataset). Re-run it after `train_real/train_gallios_ensembles.py` and
commit both. AI Core re-hashes a model before unpickling and **refuses to serve a product
whose file does not match** (`MODEL_INTEGRITY_ENFORCE=false` only logs, for retraining
sessions). pipeline-crew records each version as `MODEL_REGISTERED`, which is anchored with
the rest of the trail. `GET /v1/models` shows hashes, the live on-disk check and the anchor tx.

## API (platform-core, JWT)

`GET /v1/audit/records/:eventId` · `GET /v1/audit/verify/:eventId` ·
`GET /v1/audit/applications/:id/trail` · `GET /v1/audit/ledger` ·
`GET /v1/audit/ledger/batches` · `GET /v1/audit/ledger/verify` · `GET /v1/audit/ledger/alerts` ·
`POST /v1/audit/ledger/scan` · `GET /v1/models`

## Run it

```bash
pnpm stack:ledger                 # platform + observability + Anvil + contract deploy, LEDGER_MODE=batch
pnpm e2e:smoke:ledger             # 36 checks, incl. anchoring, tamper detection, model registry
pnpm contracts:test               # forge tests + gas report (Foundry in Docker, no local install)
```

* Anvil: `http://localhost:8545`, chain id 31337, 2 s blocks, state persisted in the `anvil-data` volume.
* The deploy job is idempotent and writes `deployments/31337.json`, which pipeline-crew reads.
* The default keys are Anvil's **public** dev accounts and are valid on the local chain only.
  For Besu or any shared network, set `LEDGER_ADMIN_KEY`, `LEDGER_RECORDER_KEY`,
  `LEDGER_RECORDER_ADDRESS` and `LEDGER_AUDITOR_ADDRESS` in `.env`.
* Real-chain integration tests: `LEDGER_TEST_RPC=http://localhost:8545 pytest tests/test_ledger_anvil.py`
  (after `forge build` in `contracts/`).

## Observability

Metrics: `gallio_ledger_batches_total{outcome}`, `gallio_ledger_unanchored_rows`,
`gallio_ledger_anchor_latency_seconds`, `gallio_ledger_tx_duration_seconds{kind}`,
`gallio_ledger_gas_used{kind}`, `gallio_ledger_batch_size`, `gallio_ledger_verify_total{result}`.
The Grafana **Audit** dashboard has ledger panels. Alerts: `LedgerVerificationMismatch`
(critical, any mismatch) and `LedgerAnchorBacklog`. Each anchor is an OTel span `ledger.anchor_batch`.

## Limits and next steps

* Anvil is a single-node dev chain without real finality. Use Besu (QBFT) for the
  "bank-realistic" comparison: same contract, only `LEDGER_RPC_URL` and keys change.
* Erasure vs immutability: only hashes and HMAC pseudonyms are anchored. Deleting the
  off-chain row and rotating `AUDIT_PSEUDONYM_KEY` leaves an unlinkable hash.
* Research experiments (SPEC 3.8: overhead sync vs batch, throughput, Besu vs Anvil) are the next step; see `../plan.md` section 10.
