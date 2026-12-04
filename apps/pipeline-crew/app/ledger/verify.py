"""Verification of audit events against the off-chain chain and the on-chain anchors.

Per event (``verify_event``), four independent checks:

1. **row_integrity**: the stored fields still hash to the stored ``row_hash``.
2. **chain_link**: ``prev_hash`` equals the previous row's ``row_hash``.
3. **merkle_proof**: ``row_hash`` + stored proof rebuild the batch's Merkle root.
4. **onchain**: the contract holds that batch and *itself* accepts the proof
   (``AuditLedger.verifyInBatch``).

Checks 1-2 catch a naive edit. An attacker with DB access can also recompute every
later ``row_hash`` and make 1-2 pass again; only 3-4 catch that, because the anchored
root on the chain cannot be rewritten. That is the point of the ledger (SPEC 3.8).
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone
from typing import Any, Optional

from app.agents.audit import GENESIS_HASH, chain_hash, row_entry_hash
from app.ledger import merkle
from app.ledger.alerts import TamperAlerter
from app.ledger.client import LedgerClient, LedgerError
from app.ledger.store import LedgerStore
from app.observability import metrics
from app.schemas import AuditEventType

EVENT_TYPE_CODES = {t.value: i for i, t in enumerate(AuditEventType)}


def record_id_for(event_id: str) -> str:
    """bytes32 id used by record mode (sha256 of the event UUID string)."""
    return hashlib.sha256(str(event_id).encode()).hexdigest()


def _iso(v: Any) -> Any:
    return v.isoformat() if isinstance(v, datetime) else v


async def verify_event(
    event_id: str,
    store: LedgerStore,
    client: Optional[LedgerClient],
    alerter: Optional[TamperAlerter] = None,
) -> Optional[dict[str, Any]]:
    result = await _verify_event(event_id, store, client)
    if result is not None and result["status"] == "mismatch" and alerter is not None:
        alert = await alerter.report(
            reason=result["reason"] or "mismatch",
            source="verify",
            batch_id=result.get("batch_id"),
            event_id=result["event_id"],
            sequence=result["sequence"],
        )
        result["alert"] = {k: alert.get(k) for k in ("alert_id", "status", "tx_hash", "block_number")}
    return result


async def _verify_event(event_id: str, store: LedgerStore, client: Optional[LedgerClient]) -> Optional[dict[str, Any]]:
    row = await store.get_row(event_id)
    if row is None:
        return None

    prev = await store.prev_row(int(row["sequence"]))
    checks: dict[str, Optional[bool]] = {
        "row_integrity": chain_hash(row["prev_hash"], row_entry_hash(row)) == row["row_hash"],
        "chain_link": row["prev_hash"] == (prev["row_hash"] if prev else GENESIS_HASH),
        "merkle_proof": None,
        "onchain": None,
    }
    out: dict[str, Any] = {
        "event_id": str(row["event_id"]),
        "sequence": int(row["sequence"]),
        "application_id": row["application_id"],
        "trace_id": row.get("trace_id"),
        "event_type": row["event_type"],
        "step": row["step"],
        "occurred_at": _iso(row["occurred_at"]),
        "row_hash": row["row_hash"],
        "checks": checks,
        "anchored": False,
        "mode": None,
        "batch_id": row.get("batch_id"),
        "tx_hash": row.get("anchor_tx"),
        "block_number": None,
        "anchored_at": None,
    }
    offchain_ok = bool(checks["row_integrity"] and checks["chain_link"])

    batch = await store.get_batch(row["batch_id"]) if row.get("batch_id") else None

    try:
        if batch is None and row.get("anchor_tx") and client is not None:
            # record mode: one on-chain record per event
            out["mode"] = "record"
            checks["onchain"] = await client.verify_record(record_id_for(out["event_id"]), row["row_hash"])
            out["anchored"] = True
        elif batch is None or batch["status"] != "confirmed":
            out["mode"] = "batch"
            if not offchain_ok:  # tampering is red whether or not the row is anchored yet
                return _finish(out, False, "mismatch", _offchain_reason(checks))
            return _finish(out, True, "pending_anchor", None)
        else:
            out["mode"] = "batch"
            out["anchored"] = True
            out.update(tx_hash=batch["tx_hash"], block_number=batch["block_number"], anchored_at=_iso(batch["confirmed_at"]))
            proof = row.get("merkle_proof") or []
            checks["merkle_proof"] = merkle.verify(row["row_hash"], proof, batch["merkle_root"])
            if client is not None:
                on_chain = await client.get_batch(batch["batch_id"])
                if on_chain is None:
                    checks["onchain"] = False
                    return _finish(out, False, "mismatch", "anchor_missing_on_chain")
                checks["onchain"] = on_chain.merkle_root == batch["merkle_root"] and await client.verify_in_batch(
                    batch["batch_id"], row["row_hash"], proof
                )
    except LedgerError as exc:
        return _finish(out, offchain_ok, "chain_unavailable", exc.code)

    if not offchain_ok:
        return _finish(out, False, "mismatch", _offchain_reason(checks))
    if checks["merkle_proof"] is False:
        return _finish(out, False, "mismatch", "row_not_in_anchored_batch")
    if checks["onchain"] is False:
        return _finish(out, False, "mismatch", "row_differs_from_onchain_anchor")
    return _finish(out, True, "verified", None)


def _offchain_reason(checks: dict[str, Optional[bool]]) -> str:
    return "row_fields_modified" if not checks["row_integrity"] else "hash_chain_broken"


def _finish(out: dict[str, Any], valid: bool, status: str, reason: Optional[str]) -> dict[str, Any]:
    out.update(valid=valid, status=status, reason=reason, verified_at=datetime.now(timezone.utc).isoformat())
    metrics.LEDGER_VERIFY.labels(result=status).inc()
    return out


async def verify_ledger(
    store: LedgerStore,
    client: Optional[LedgerClient],
    limit: int = 200,
    alerter: Optional[TamperAlerter] = None,
    source: str = "scan",
) -> dict[str, Any]:
    """Recompute every confirmed batch's root from the rows *currently* in the DB and compare
    with the chain. Any difference means anchored audit data was altered (tamper alert)."""
    batches = [b for b in await store.list_batches(limit) if b["status"] == "confirmed"]
    tampered: list[dict[str, Any]] = []
    for b in batches:
        rows = await store.batch_rows(b["batch_id"])
        current_root = merkle.build([r["row_hash"] for r in rows]).root_hex if rows else None
        problem = None
        bad_row: Optional[dict[str, Any]] = None
        # Field-level edits leave the stored row_hash untouched, so recompute it from the
        # fields (and check the links) before comparing roots.
        for i, r in enumerate(rows):
            if chain_hash(r["prev_hash"], row_entry_hash(r)) != r["row_hash"]:
                problem, bad_row = f"row_fields_modified (sequence {r['sequence']})", r
                break
            if i and r["prev_hash"] != rows[i - 1]["row_hash"]:
                problem, bad_row = f"hash_chain_broken (sequence {r['sequence']})", r
                break
        if problem:
            pass
        elif len(rows) != b["size"]:
            problem = f"row_count_changed ({len(rows)} != {b['size']})"
        elif current_root != b["merkle_root"]:
            problem = "rows_changed_since_anchoring"
        elif client is not None:
            on_chain = await client.get_batch(b["batch_id"])
            if on_chain is None:
                problem = "anchor_missing_on_chain"
            elif on_chain.merkle_root != b["merkle_root"]:
                problem = "db_root_differs_from_chain"
        if problem:
            finding: dict[str, Any] = {
                "batch_id": b["batch_id"],
                "first_seq": b["first_seq"],
                "last_seq": b["last_seq"],
                "tx_hash": b["tx_hash"],
                "problem": problem,
                "event_id": str(bad_row["event_id"]) if bad_row else None,
            }
            if alerter is not None:
                alert = await alerter.report(
                    reason=problem,
                    source=source,
                    batch_id=b["batch_id"],
                    event_id=finding["event_id"],
                    sequence=int(bad_row["sequence"]) if bad_row else None,
                )
                finding["alert"] = {k: alert.get(k) for k in ("alert_id", "status", "tx_hash", "block_number")}
            tampered.append(finding)
    result = "verified" if not tampered else "mismatch"
    metrics.LEDGER_VERIFY.labels(result=f"ledger_{result}").inc()
    return {"valid": not tampered, "batches_checked": len(batches), "tampered": tampered}
