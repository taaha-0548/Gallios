"""Audit Agent: hashes every step's artefacts and appends an event to the
off-chain, tamper-evident hash chain (SPEC 3.6, 4.2).

    entry_hash = H(canonical(event row without hashes))
    row_hash   = H(prev_hash || entry_hash)

Changing any stored field of any row breaks every later ``row_hash``;
``verify_chain`` finds the first broken sequence number. No PII is stored:
customer ids are HMAC pseudonyms and payloads are reduced to SHA-256 hashes.

On-chain anchoring (AuditLedger.sol, SPEC section 3) lives in ``app/ledger``:
batch mode (default) anchors Merkle roots asynchronously from the anchor worker;
sync mode plugs an ``EvmLedgerAnchor`` into :class:`LedgerAnchor` below.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from datetime import datetime, timezone
from typing import Any, Optional, Protocol

from app.agents.base import PlatformAgent, StepContext
from app.hashing import hash_payload, sha256_hex
from app.observability import metrics
from app.schemas import AuditEvent, AuditReceipt, Step

log = logging.getLogger(__name__)

GENESIS_HASH = "0" * 64


def entry_hash(event: AuditEvent, event_id: str) -> str:
    return hash_payload(
        {
            "event_id": event_id,
            "application_id": event.application_id,
            "trace_id": event.trace_id,
            "step": event.step,
            "event_type": event.event_type.value,
            "subject_pseudonym": event.subject_pseudonym,
            "payload_hash": event.payload_hash,
            "metadata": event.metadata,
            # Always UTC: Postgres hands timestamptz back in the session zone.
            "occurred_at": event.occurred_at.astimezone(timezone.utc).isoformat(),
        }
    )


def chain_hash(prev_hash: str, entry: str) -> str:
    return sha256_hex(prev_hash + entry)


# ---------------------------------------------------------------------------
# Stores
# ---------------------------------------------------------------------------


class AuditStore(Protocol):
    async def append(self, event: AuditEvent) -> AuditReceipt: ...
    async def trail(self, application_id: str) -> list[dict[str, Any]]: ...
    async def verify_chain(self, limit: Optional[int] = None) -> dict[str, Any]: ...
    async def head(self) -> Optional[str]: ...
    async def set_anchor_tx(self, event_id: str, tx_hash: str) -> None: ...


class InMemoryAuditStore:
    """Used in tests and when AUDIT_DB_DSN is unset. Same hashing as Postgres."""

    def __init__(self) -> None:
        self.rows: list[dict[str, Any]] = []
        self._lock = asyncio.Lock()

    async def append(self, event: AuditEvent) -> AuditReceipt:
        async with self._lock:
            event_id = str(uuid.uuid4())
            prev = self.rows[-1]["row_hash"] if self.rows else GENESIS_HASH
            row_hash = chain_hash(prev, entry_hash(event, event_id))
            seq = len(self.rows) + 1
            self.rows.append({"sequence": seq, "event_id": event_id, **event.model_dump(mode="json"), "prev_hash": prev, "row_hash": row_hash, "anchor_tx": None, "batch_id": None, "merkle_proof": None})
            return AuditReceipt(event_id=event_id, sequence=seq, prev_hash=prev, row_hash=row_hash)

    async def trail(self, application_id: str) -> list[dict[str, Any]]:
        return [r for r in self.rows if r["application_id"] == application_id]

    async def verify_chain(self, limit: Optional[int] = None) -> dict[str, Any]:
        return _verify_rows(self.rows[: limit or None])

    async def head(self) -> Optional[str]:
        return self.rows[-1]["row_hash"] if self.rows else None

    async def set_anchor_tx(self, event_id: str, tx_hash: str) -> None:
        for r in self.rows:
            if r["event_id"] == event_id:
                r["anchor_tx"] = tx_hash


_DDL = """
CREATE TABLE IF NOT EXISTS pipeline_audit_events (
    sequence          BIGSERIAL PRIMARY KEY,
    event_id          UUID         NOT NULL UNIQUE,
    application_id    VARCHAR(64)  NOT NULL,
    trace_id          VARCHAR(32),
    step              VARCHAR(32)  NOT NULL,
    event_type        VARCHAR(40)  NOT NULL,
    subject_pseudonym CHAR(64)     NOT NULL,
    payload_hash      CHAR(64)     NOT NULL,
    metadata          JSONB        NOT NULL DEFAULT '{}'::jsonb,
    occurred_at       TIMESTAMPTZ  NOT NULL,
    prev_hash         CHAR(64)     NOT NULL,
    row_hash          CHAR(64)     NOT NULL,
    anchor_tx         VARCHAR(80)
);
CREATE INDEX IF NOT EXISTS idx_pipeline_audit_app ON pipeline_audit_events (application_id, sequence);
CREATE INDEX IF NOT EXISTS idx_pipeline_audit_trace ON pipeline_audit_events (trace_id);
-- Ledger (SPEC section 3): Merkle batch membership + proof per row
ALTER TABLE pipeline_audit_events ADD COLUMN IF NOT EXISTS batch_id CHAR(64);
ALTER TABLE pipeline_audit_events ADD COLUMN IF NOT EXISTS merkle_proof JSONB;
CREATE INDEX IF NOT EXISTS idx_pipeline_audit_unbatched ON pipeline_audit_events (sequence) WHERE batch_id IS NULL;
CREATE TABLE IF NOT EXISTS ledger_batches (
    batch_id      CHAR(64)    PRIMARY KEY,
    first_seq     BIGINT      NOT NULL,
    last_seq      BIGINT      NOT NULL,
    size          INTEGER     NOT NULL,
    merkle_root   CHAR(64)    NOT NULL,
    chain_head    CHAR(64)    NOT NULL,
    status        VARCHAR(16) NOT NULL,
    attempts      INTEGER     NOT NULL DEFAULT 0,
    last_error    VARCHAR(200),
    tx_hash       VARCHAR(80),
    block_number  BIGINT,
    gas_used      BIGINT,
    oldest_event_at TIMESTAMPTZ NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_ledger_batches_open ON ledger_batches (first_seq) WHERE status <> 'confirmed';
-- Tamper alerts raised on-chain by the AUDITOR (AuditLedger.raiseTamperAlert); one row per finding
CREATE TABLE IF NOT EXISTS ledger_tamper_alerts (
    alert_id      CHAR(64)     PRIMARY KEY,
    batch_id      CHAR(64),
    event_id      UUID,
    sequence      BIGINT,
    reason        VARCHAR(120) NOT NULL,
    source        VARCHAR(16)  NOT NULL,
    status        VARCHAR(16)  NOT NULL,
    tx_hash       VARCHAR(80),
    block_number  BIGINT,
    error         VARCHAR(200),
    detected_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    raised_at     TIMESTAMPTZ
);
"""

# Arbitrary constant: serialises appends so prev_hash is always the true head.
_CHAIN_LOCK_KEY = 0x6A11105A


class PostgresAuditStore:
    def __init__(self, dsn: str) -> None:
        self.dsn = dsn
        self._pool: Any = None

    async def open(self) -> None:
        from psycopg_pool import AsyncConnectionPool

        self._pool = AsyncConnectionPool(self.dsn, min_size=1, max_size=5, open=False, kwargs={"autocommit": False})
        await self._pool.open(wait=True, timeout=15)
        async with self._pool.connection() as conn:
            await conn.execute(_DDL)
            await conn.commit()

    async def close(self) -> None:
        if self._pool is not None:
            await self._pool.close()

    async def append(self, event: AuditEvent) -> AuditReceipt:
        event_id = str(uuid.uuid4())
        async with self._pool.connection() as conn:
            async with conn.transaction():
                await conn.execute("SELECT pg_advisory_xact_lock(%s)", (_CHAIN_LOCK_KEY,))
                cur = await conn.execute("SELECT row_hash FROM pipeline_audit_events ORDER BY sequence DESC LIMIT 1")
                row = await cur.fetchone()
                prev = row[0] if row else GENESIS_HASH
                row_hash = chain_hash(prev, entry_hash(event, event_id))
                cur = await conn.execute(
                    """
                    INSERT INTO pipeline_audit_events
                      (event_id, application_id, trace_id, step, event_type, subject_pseudonym,
                       payload_hash, metadata, occurred_at, prev_hash, row_hash)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s::jsonb,%s,%s,%s)
                    RETURNING sequence
                    """,
                    (
                        event_id, event.application_id, event.trace_id, event.step, event.event_type.value,
                        event.subject_pseudonym, event.payload_hash, json.dumps(event.metadata),
                        event.occurred_at, prev, row_hash,
                    ),
                )
                seq = (await cur.fetchone())[0]
        return AuditReceipt(event_id=event_id, sequence=seq, prev_hash=prev, row_hash=row_hash)

    async def _rows(self, where: str = "", params: tuple = (), limit: Optional[int] = None) -> list[dict[str, Any]]:
        sql = (
            "SELECT sequence, event_id::text, application_id, trace_id, step, event_type, subject_pseudonym, "
            "payload_hash, metadata, occurred_at, prev_hash, row_hash, anchor_tx, batch_id, merkle_proof FROM pipeline_audit_events "
            f"{where} ORDER BY sequence"
        )
        if limit:
            sql += f" LIMIT {int(limit)}"
        async with self._pool.connection() as conn:
            cur = await conn.execute(sql, params)
            cols = [d.name for d in cur.description]
            out = []
            for r in await cur.fetchall():
                d = dict(zip(cols, r))
                d["occurred_at"] = d["occurred_at"].isoformat() if isinstance(d["occurred_at"], datetime) else d["occurred_at"]
                out.append(d)
            await conn.rollback()
            return out

    async def trail(self, application_id: str) -> list[dict[str, Any]]:
        return await self._rows("WHERE application_id = %s", (application_id,))

    async def verify_chain(self, limit: Optional[int] = None) -> dict[str, Any]:
        return _verify_rows(await self._rows(limit=limit))

    async def set_anchor_tx(self, event_id: str, tx_hash: str) -> None:
        async with self._pool.connection() as conn:
            await conn.execute("UPDATE pipeline_audit_events SET anchor_tx = %s WHERE event_id = %s", (tx_hash, event_id))
            await conn.commit()

    async def head(self) -> Optional[str]:
        async with self._pool.connection() as conn:
            cur = await conn.execute("SELECT row_hash FROM pipeline_audit_events ORDER BY sequence DESC LIMIT 1")
            row = await cur.fetchone()
            await conn.rollback()
            return row[0] if row else None


def row_entry_hash(r: dict[str, Any]) -> str:
    """entry_hash recomputed from a stored row (in-memory dict or Postgres row)."""
    event = AuditEvent(
        application_id=r["application_id"],
        trace_id=r["trace_id"],
        step=r["step"],
        event_type=r["event_type"],
        subject_pseudonym=r["subject_pseudonym"],
        payload_hash=r["payload_hash"],
        metadata=r["metadata"],
        occurred_at=r["occurred_at"],
    )
    return entry_hash(event, str(r["event_id"]))


def _verify_rows(rows: list[dict[str, Any]]) -> dict[str, Any]:
    prev = GENESIS_HASH
    for r in rows:
        expected = chain_hash(prev, row_entry_hash(r))
        if r["prev_hash"] != prev or r["row_hash"] != expected:
            return {"valid": False, "checked": len(rows), "first_invalid_sequence": r["sequence"]}
        prev = r["row_hash"]
    return {"valid": True, "checked": len(rows), "first_invalid_sequence": None, "head": prev if rows else None}


# ---------------------------------------------------------------------------
# Ledger seam (SPEC section 3 - not implemented yet)
# ---------------------------------------------------------------------------


class LedgerAnchor(Protocol):
    """Called after every audit append. Returns a tx hash when the event was anchored
    synchronously (LEDGER_MODE=sync); batch mode anchors asynchronously instead."""

    async def anchor(self, event: AuditEvent, receipt: AuditReceipt) -> Optional[str]: ...


class NoopLedgerAnchor:
    async def anchor(self, event: AuditEvent, receipt: AuditReceipt) -> Optional[str]:
        return None


# ---------------------------------------------------------------------------
# Agent
# ---------------------------------------------------------------------------


class AuditAgent(PlatformAgent[AuditEvent, AuditReceipt]):
    step = Step.AUDIT
    role = "Audit Recorder"
    goal = "Leave a tamper-evident, PII-free record of every pipeline decision."
    backstory = "Hashes every artefact and chains each record to the one before it."

    def __init__(self, store: AuditStore, anchor: Optional[LedgerAnchor] = None) -> None:
        super().__init__()
        self.store = store
        self.anchor = anchor or NoopLedgerAnchor()

    async def run(self, data: AuditEvent, ctx: StepContext) -> AuditReceipt:
        started = time.perf_counter()
        try:
            receipt = await self.store.append(data)
        except Exception:
            metrics.AUDIT_EVENTS.labels(event_type=data.event_type.value, outcome="error").inc()
            raise
        metrics.AUDIT_WRITE_LATENCY.observe(time.perf_counter() - started)
        metrics.AUDIT_EVENTS.labels(event_type=data.event_type.value, outcome="ok").inc()
        tx = await self.anchor.anchor(data, receipt)
        if tx:
            await self.store.set_anchor_tx(receipt.event_id, tx)
            return receipt.model_copy(update={"anchor_tx": tx})
        return receipt
