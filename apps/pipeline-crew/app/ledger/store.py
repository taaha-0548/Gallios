"""Batch bookkeeping for the anchor worker, on top of the audit hash-chain tables.

A batch is created atomically: pick the oldest un-batched rows, build the Merkle tree,
write ``ledger_batches(status=pending)`` and stamp every row with ``batch_id`` and its
proof, all in one transaction. Submitting to the chain happens afterwards, so a crash
between the two only leaves a ``pending`` batch that the worker resubmits.

Status flow: pending -> confirmed | failed (retried) ; never deleted.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Optional, Protocol

from app.agents.audit import InMemoryAuditStore, PostgresAuditStore
from app.ledger import merkle

_BATCH_LOCK_KEY = 0x6A11BA7C  # serialises batch creation across replicas


def batch_id_for(first_seq: int, last_seq: int, root_hex: str) -> str:
    return hashlib.sha256(f"{first_seq}:{last_seq}:{root_hex}".encode()).hexdigest()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_dt(v: Any) -> datetime:
    return v if isinstance(v, datetime) else datetime.fromisoformat(str(v).replace("Z", "+00:00"))


class LedgerStore(Protocol):
    async def unbatched_count(self) -> int: ...
    async def oldest_unbatched_at(self) -> Optional[datetime]: ...
    async def create_next_batch(self, max_size: int) -> Optional[dict[str, Any]]: ...
    async def open_batches(self) -> list[dict[str, Any]]: ...
    async def mark_confirmed(self, batch_id: str, tx_hash: str, block_number: int, gas_used: int) -> None: ...
    async def mark_failed(self, batch_id: str, error: str) -> None: ...
    async def get_batch(self, batch_id: str) -> Optional[dict[str, Any]]: ...
    async def list_batches(self, limit: int = 50) -> list[dict[str, Any]]: ...
    async def batch_rows(self, batch_id: str) -> list[dict[str, Any]]: ...
    async def get_row(self, event_id: str) -> Optional[dict[str, Any]]: ...
    async def prev_row(self, sequence: int) -> Optional[dict[str, Any]]: ...
    async def get_alert(self, alert_id: str) -> Optional[dict[str, Any]]: ...
    async def save_alert(self, alert: dict[str, Any]) -> None: ...
    async def list_alerts(self, limit: int = 50) -> list[dict[str, Any]]: ...


def _plan(rows: list[dict[str, Any]]) -> tuple[dict[str, Any], dict[str, list[str]]]:
    tree = merkle.build([r["row_hash"] for r in rows])
    first, last = int(rows[0]["sequence"]), int(rows[-1]["sequence"])
    batch = {
        "batch_id": batch_id_for(first, last, tree.root_hex),
        "first_seq": first,
        "last_seq": last,
        "size": len(rows),
        "merkle_root": tree.root_hex,
        "chain_head": rows[-1]["row_hash"],
        "status": "pending",
        "attempts": 0,
        "last_error": None,
        "tx_hash": None,
        "block_number": None,
        "gas_used": None,
        "oldest_event_at": min(_as_dt(r["occurred_at"]) for r in rows),
        "created_at": _now(),
        "confirmed_at": None,
    }
    proofs = {str(r["event_id"]): tree.proof_hex(i) for i, r in enumerate(rows)}
    return batch, proofs


# ---------------------------------------------------------------------------


class InMemoryLedgerStore:
    def __init__(self, audit: InMemoryAuditStore) -> None:
        self.audit = audit
        self.batches: dict[str, dict[str, Any]] = {}
        self.alerts: dict[str, dict[str, Any]] = {}

    def _unbatched(self) -> list[dict[str, Any]]:
        return [r for r in self.audit.rows if r.get("batch_id") is None]

    async def unbatched_count(self) -> int:
        return len(self._unbatched())

    async def oldest_unbatched_at(self) -> Optional[datetime]:
        rows = self._unbatched()
        return _as_dt(rows[0]["occurred_at"]) if rows else None

    async def create_next_batch(self, max_size: int) -> Optional[dict[str, Any]]:
        rows = self._unbatched()[:max_size]
        if not rows:
            return None
        batch, proofs = _plan(rows)
        self.batches[batch["batch_id"]] = batch
        for r in rows:
            r["batch_id"] = batch["batch_id"]
            r["merkle_proof"] = proofs[r["event_id"]]
        return dict(batch)

    async def open_batches(self) -> list[dict[str, Any]]:
        return sorted((dict(b) for b in self.batches.values() if b["status"] != "confirmed"), key=lambda b: b["first_seq"])

    async def mark_confirmed(self, batch_id: str, tx_hash: str, block_number: int, gas_used: int) -> None:
        b = self.batches[batch_id]
        b.update(status="confirmed", tx_hash=tx_hash, block_number=block_number, gas_used=gas_used, confirmed_at=_now(), last_error=None)
        for r in self.audit.rows:
            if r.get("batch_id") == batch_id:
                r["anchor_tx"] = tx_hash

    async def mark_failed(self, batch_id: str, error: str) -> None:
        b = self.batches[batch_id]
        b.update(status="failed", last_error=error[:200], attempts=b["attempts"] + 1)

    async def get_batch(self, batch_id: str) -> Optional[dict[str, Any]]:
        b = self.batches.get(batch_id)
        return dict(b) if b else None

    async def list_batches(self, limit: int = 50) -> list[dict[str, Any]]:
        return [dict(b) for b in sorted(self.batches.values(), key=lambda b: -b["first_seq"])[:limit]]

    async def batch_rows(self, batch_id: str) -> list[dict[str, Any]]:
        return [r for r in self.audit.rows if r.get("batch_id") == batch_id]

    async def get_row(self, event_id: str) -> Optional[dict[str, Any]]:
        return next((r for r in self.audit.rows if r["event_id"] == event_id), None)

    async def prev_row(self, sequence: int) -> Optional[dict[str, Any]]:
        earlier = [r for r in self.audit.rows if r["sequence"] < sequence]
        return earlier[-1] if earlier else None

    async def get_alert(self, alert_id: str) -> Optional[dict[str, Any]]:
        a = self.alerts.get(alert_id)
        return dict(a) if a else None

    async def save_alert(self, alert: dict[str, Any]) -> None:
        self.alerts[alert["alert_id"]] = {**self.alerts.get(alert["alert_id"], {}), **alert}

    async def list_alerts(self, limit: int = 50) -> list[dict[str, Any]]:
        return [dict(a) for a in sorted(self.alerts.values(), key=lambda a: a["detected_at"], reverse=True)[:limit]]


# ---------------------------------------------------------------------------

_ROW_COLS = (
    "sequence, event_id::text AS event_id, application_id, trace_id, step, event_type, subject_pseudonym, "
    "payload_hash, metadata, occurred_at, prev_hash, row_hash, anchor_tx, batch_id, merkle_proof"
)
_BATCH_COLS = (
    "batch_id, first_seq, last_seq, size, merkle_root, chain_head, status, attempts, last_error, "
    "tx_hash, block_number, gas_used, oldest_event_at, created_at, confirmed_at"
)


class PostgresLedgerStore:
    def __init__(self, audit: PostgresAuditStore) -> None:
        self.audit = audit

    @property
    def _pool(self):
        return self.audit._pool

    async def _fetch(self, sql: str, params: tuple = ()) -> list[dict[str, Any]]:
        async with self._pool.connection() as conn:
            cur = await conn.execute(sql, params)
            cols = [d.name for d in cur.description]
            rows = [dict(zip(cols, r)) for r in await cur.fetchall()]
            await conn.rollback()
            return rows

    async def unbatched_count(self) -> int:
        return int((await self._fetch("SELECT count(*) AS n FROM pipeline_audit_events WHERE batch_id IS NULL"))[0]["n"])

    async def oldest_unbatched_at(self) -> Optional[datetime]:
        rows = await self._fetch("SELECT occurred_at FROM pipeline_audit_events WHERE batch_id IS NULL ORDER BY sequence LIMIT 1")
        return rows[0]["occurred_at"] if rows else None

    async def create_next_batch(self, max_size: int) -> Optional[dict[str, Any]]:
        async with self._pool.connection() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(%s)", (_BATCH_LOCK_KEY,))
                cur = await conn.execute(
                    f"SELECT {_ROW_COLS} FROM pipeline_audit_events WHERE batch_id IS NULL ORDER BY sequence LIMIT %s",
                    (max_size,),
                )
                cols = [d.name for d in cur.description]
                rows = [dict(zip(cols, r)) for r in await cur.fetchall()]
                if not rows:
                    return None
                batch, proofs = _plan(rows)
                await conn.execute(
                    f"INSERT INTO ledger_batches ({_BATCH_COLS}) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    tuple(batch[c.strip()] for c in _BATCH_COLS.split(",")),
                )
                async with conn.cursor() as c2:
                    await c2.executemany(
                        "UPDATE pipeline_audit_events SET batch_id = %s, merkle_proof = %s::jsonb WHERE event_id = %s",
                        [(batch["batch_id"], json.dumps(proofs[str(r["event_id"])]), r["event_id"]) for r in rows],
                    )
                return batch

    async def open_batches(self) -> list[dict[str, Any]]:
        return await self._fetch(f"SELECT {_BATCH_COLS} FROM ledger_batches WHERE status <> 'confirmed' ORDER BY first_seq")

    async def mark_confirmed(self, batch_id: str, tx_hash: str, block_number: int, gas_used: int) -> None:
        async with self._pool.connection() as conn:
            async with conn.transaction():
                await conn.execute(
                    "UPDATE ledger_batches SET status='confirmed', tx_hash=%s, block_number=%s, gas_used=%s, "
                    "confirmed_at=now(), last_error=NULL WHERE batch_id=%s",
                    (tx_hash, block_number, gas_used, batch_id),
                )
                await conn.execute("UPDATE pipeline_audit_events SET anchor_tx=%s WHERE batch_id=%s", (tx_hash, batch_id))

    async def mark_failed(self, batch_id: str, error: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                "UPDATE ledger_batches SET status='failed', attempts=attempts+1, last_error=%s WHERE batch_id=%s",
                (error[:200], batch_id),
            )
            await conn.commit()

    async def get_batch(self, batch_id: str) -> Optional[dict[str, Any]]:
        rows = await self._fetch(f"SELECT {_BATCH_COLS} FROM ledger_batches WHERE batch_id=%s", (batch_id,))
        return rows[0] if rows else None

    async def list_batches(self, limit: int = 50) -> list[dict[str, Any]]:
        return await self._fetch(f"SELECT {_BATCH_COLS} FROM ledger_batches ORDER BY first_seq DESC LIMIT %s", (int(limit),))

    async def batch_rows(self, batch_id: str) -> list[dict[str, Any]]:
        return await self._fetch(f"SELECT {_ROW_COLS} FROM pipeline_audit_events WHERE batch_id=%s ORDER BY sequence", (batch_id,))

    async def get_row(self, event_id: str) -> Optional[dict[str, Any]]:
        try:
            rows = await self._fetch(f"SELECT {_ROW_COLS} FROM pipeline_audit_events WHERE event_id=%s::uuid", (event_id,))
        except Exception:  # noqa: BLE001 - malformed uuid
            return None
        return rows[0] if rows else None

    _ALERT_COLS = "alert_id, batch_id, event_id::text AS event_id, sequence, reason, source, status, tx_hash, block_number, error, detected_at, raised_at"

    async def get_alert(self, alert_id: str) -> Optional[dict[str, Any]]:
        rows = await self._fetch(f"SELECT {self._ALERT_COLS} FROM ledger_tamper_alerts WHERE alert_id=%s", (alert_id,))
        return rows[0] if rows else None

    async def save_alert(self, alert: dict[str, Any]) -> None:
        async with self._pool.connection() as conn:
            await conn.execute(
                """
                INSERT INTO ledger_tamper_alerts
                  (alert_id, batch_id, event_id, sequence, reason, source, status, tx_hash, block_number, error, detected_at, raised_at)
                VALUES (%(alert_id)s, %(batch_id)s, %(event_id)s, %(sequence)s, %(reason)s, %(source)s, %(status)s,
                        %(tx_hash)s, %(block_number)s, %(error)s, %(detected_at)s, %(raised_at)s)
                ON CONFLICT (alert_id) DO UPDATE SET status=EXCLUDED.status, tx_hash=EXCLUDED.tx_hash,
                  block_number=EXCLUDED.block_number, error=EXCLUDED.error, raised_at=EXCLUDED.raised_at
                """,
                alert,
            )
            await conn.commit()

    async def list_alerts(self, limit: int = 50) -> list[dict[str, Any]]:
        return await self._fetch(f"SELECT {self._ALERT_COLS} FROM ledger_tamper_alerts ORDER BY detected_at DESC LIMIT %s", (int(limit),))

    async def prev_row(self, sequence: int) -> Optional[dict[str, Any]]:
        rows = await self._fetch(
            f"SELECT {_ROW_COLS} FROM pipeline_audit_events WHERE sequence < %s ORDER BY sequence DESC LIMIT 1", (sequence,)
        )
        return rows[0] if rows else None
