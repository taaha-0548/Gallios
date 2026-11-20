"""Anchor worker: turns the off-chain hash chain into on-chain Merkle anchors (batch mode).

Runs as a background task inside pipeline-crew, never in the request path, so a slow
or unavailable chain cannot slow scoring down (SPEC risk "ledger latency"). Each tick:

1. If an older batch is still open (pending/failed), resubmit it first. The contract
   only accepts forward-moving sequence ranges, so batches must land in order.
2. Otherwise, when the backlog reaches ``batch_size`` or the oldest un-batched event is
   older than ``max_wait_s``, create the next batch and submit it.

Submission is idempotent: if the chain already holds the batch (we crashed after
mining but before recording the receipt), it is marked confirmed without a new tx.
"""

from __future__ import annotations

import asyncio
import logging
import time
from datetime import datetime, timezone
from typing import Any, Optional

from opentelemetry.trace import Status, StatusCode

from app.ledger.client import LedgerClient, LedgerError
from app.ledger.store import LedgerStore
from app.observability import metrics
from app.observability.tracing import get_tracer

log = logging.getLogger(__name__)


class AnchorWorker:
    def __init__(
        self,
        store: LedgerStore,
        client: LedgerClient,
        batch_size: int = 50,
        max_wait_s: float = 30.0,
        poll_s: float = 2.0,
        max_backoff_s: float = 60.0,
    ) -> None:
        self.store = store
        self.client = client
        self.batch_size = batch_size
        self.max_wait_s = max_wait_s
        self.poll_s = poll_s
        self.max_backoff_s = max_backoff_s
        self._task: Optional[asyncio.Task] = None
        self._stop = asyncio.Event()
        self._backoff_until = 0.0
        self.last_error: Optional[str] = None
        self.last_run_at: Optional[float] = None

    # -- lifecycle -------------------------------------------------------------

    def start(self) -> None:
        if self._task is None:
            self._stop.clear()
            self._task = asyncio.create_task(self._loop(), name="ledger-anchor-worker")

    async def stop(self) -> None:
        self._stop.set()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None

    async def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                await self.tick()
            except Exception:  # noqa: BLE001 - the worker must never die
                log.exception("ledger_tick_crashed")
            try:
                await asyncio.wait_for(self._stop.wait(), timeout=self.poll_s)
            except asyncio.TimeoutError:
                pass

    # -- one pass --------------------------------------------------------------

    async def tick(self, force: bool = False) -> list[dict[str, Any]]:
        """Anchor whatever is due. Returns the batches handled (for tests / admin calls)."""
        self.last_run_at = time.time()
        handled: list[dict[str, Any]] = []
        backlog = await self.store.unbatched_count()
        open_batches = await self.store.open_batches()
        metrics.LEDGER_UNANCHORED.set(backlog + sum(b["size"] for b in open_batches))

        if time.time() < self._backoff_until and not force:
            return handled

        for batch in open_batches:
            ok = await self._submit(batch)
            handled.append(batch)
            if not ok:
                return handled  # keep order: never skip past a failed batch

        while True:
            backlog = await self.store.unbatched_count()
            if backlog == 0 or not (force or backlog >= self.batch_size or await self._oldest_is_due()):
                break
            batch = await self.store.create_next_batch(self.batch_size)
            if batch is None:
                break
            ok = await self._submit(batch)
            handled.append(batch)
            if not ok:
                break

        metrics.LEDGER_UNANCHORED.set(await self.store.unbatched_count() + sum(b["size"] for b in await self.store.open_batches()))
        return handled

    async def _oldest_is_due(self) -> bool:
        oldest = await self.store.oldest_unbatched_at()
        if oldest is None:
            return False
        return (datetime.now(timezone.utc) - oldest).total_seconds() >= self.max_wait_s

    async def _submit(self, batch: dict[str, Any]) -> bool:
        tracer = get_tracer()
        with tracer.start_as_current_span(
            "ledger.anchor_batch",
            attributes={
                "gallio.ledger.batch_id": batch["batch_id"],
                "gallio.ledger.size": batch["size"],
                "gallio.ledger.first_seq": batch["first_seq"],
                "gallio.ledger.last_seq": batch["last_seq"],
            },
        ) as span:
            started = time.perf_counter()
            try:
                on_chain = await self.client.get_batch(batch["batch_id"])
                if on_chain is not None:
                    if on_chain.merkle_root != batch["merkle_root"]:
                        raise LedgerError("ROOT_CONFLICT", "chain holds a different root for this batch id", retryable=False)
                    log.warning("ledger_batch_already_on_chain", extra={"batch_id": batch["batch_id"]})
                    await self.store.mark_confirmed(batch["batch_id"], batch.get("tx_hash") or "already-anchored", 0, 0)
                    metrics.LEDGER_BATCHES.labels(outcome="recovered").inc()
                    return True
                tx = await self.client.anchor_batch(
                    batch["batch_id"], batch["merkle_root"], batch["chain_head"], int(batch["first_seq"]), int(batch["last_seq"])
                )
            except LedgerError as exc:
                span.set_status(Status(StatusCode.ERROR, exc.code))
                span.set_attribute("gallio.ledger.error", exc.code)
                await self.store.mark_failed(batch["batch_id"], f"{exc.code}: {exc}")
                metrics.LEDGER_BATCHES.labels(outcome="failed").inc()
                self.last_error = exc.code
                attempts = int(batch.get("attempts") or 0) + 1
                self._backoff_until = time.time() + min(self.max_backoff_s, 2 ** min(attempts, 6))
                log.warning("ledger_anchor_failed", extra={"batch_id": batch["batch_id"], "error_code": exc.code, "attempts": attempts})
                return False

            await self.store.mark_confirmed(batch["batch_id"], tx.tx_hash, tx.block_number, tx.gas_used)
            elapsed = time.perf_counter() - started
            span.set_attribute("gallio.ledger.tx_hash", tx.tx_hash)
            span.set_attribute("gallio.ledger.block", tx.block_number)
            metrics.LEDGER_BATCHES.labels(outcome="confirmed").inc()
            metrics.LEDGER_TX_DURATION.labels(kind="batch").observe(elapsed)
            metrics.LEDGER_GAS.labels(kind="batch").observe(tx.gas_used)
            metrics.LEDGER_BATCH_SIZE.observe(batch["size"])
            oldest = batch.get("oldest_event_at")
            if isinstance(oldest, datetime):
                metrics.LEDGER_ANCHOR_LATENCY.observe((datetime.now(timezone.utc) - oldest).total_seconds())
            self.last_error = None
            self._backoff_until = 0.0
            log.info(
                "ledger_batch_anchored",
                extra={"batch_id": batch["batch_id"], "size": batch["size"], "tx_hash": tx.tx_hash, "block": tx.block_number, "gas_used": tx.gas_used, "latency_ms": round(elapsed * 1000, 1)},
            )
            return True

    def describe(self) -> dict[str, Any]:
        return {
            "running": self._task is not None and not self._task.done(),
            "batch_size": self.batch_size,
            "max_wait_s": self.max_wait_s,
            "last_error": self.last_error,
            "last_run_at": self.last_run_at,
        }
