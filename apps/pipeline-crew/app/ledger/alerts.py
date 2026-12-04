"""Automatic tamper alerts (SPEC 3.8 "tamper alerts"; AuditLedger.raiseTamperAlert).

Whenever verification finds that audit data no longer matches its hash chain or its
on-chain anchor, the service, acting with the AUDITOR key (separate from the RECORDER
key that anchors batches), publishes a ``TamperAlert`` event on-chain. Anyone watching
the contract sees the alert, and the service itself cannot quietly suppress it later.

Sources:
* ``verify`` - an event check (``GET /v1/audit/verify/:id``) returned ``mismatch``
* ``scan``   - the periodic ``TamperMonitor`` (every LEDGER_TAMPER_SCAN_INTERVAL_S)
               re-checked every anchored batch and found a problem

Each finding is raised once (``ledger_tamper_alerts``, keyed by batch + event + reason
code). A failed on-chain call is retried the next time the finding is detected. Only
ids, hashes and a short reason code go on-chain, never PII.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from app.ledger.client import LedgerClient, LedgerError
from app.ledger.store import LedgerStore
from app.observability import metrics

log = logging.getLogger(__name__)

ZERO32 = "0" * 64


def _record_id(event_id: Optional[str]) -> str:
    # same id scheme as record mode (app.ledger.verify.record_id_for)
    return hashlib.sha256(str(event_id).encode()).hexdigest() if event_id else ZERO32


def alert_id_for(batch_id: Optional[str], event_id: Optional[str], reason: str) -> str:
    code = reason.split(" ")[0]
    return hashlib.sha256(f"{batch_id or '-'}|{event_id or '-'}|{code}".encode()).hexdigest()


class TamperAlerter:
    def __init__(self, store: LedgerStore, client: Optional[LedgerClient]) -> None:
        self.store = store
        self.client = client

    async def report(
        self,
        *,
        reason: str,
        source: str,
        batch_id: Optional[str] = None,
        event_id: Optional[str] = None,
        sequence: Optional[int] = None,
    ) -> dict[str, Any]:
        alert_id = alert_id_for(batch_id, event_id, reason)
        existing = await self.store.get_alert(alert_id)
        # Already published on-chain, or recorded locally with no chain to publish to: done.
        # A "failed" alert (or a local-only one now that a chain exists) is retried.
        already_done = existing is not None and (
            existing["status"] == "raised" or (existing["status"] == "local_only" and self.client is None)
        )
        if already_done:
            metrics.LEDGER_TAMPER_ALERTS.labels(outcome="duplicate").inc()
            return existing

        alert: dict[str, Any] = {
            "alert_id": alert_id,
            "batch_id": batch_id,
            "event_id": event_id,
            "sequence": sequence,
            "reason": reason[:120],
            "source": source,
            "status": "local_only",
            "tx_hash": None,
            "block_number": None,
            "error": None,
            "detected_at": (existing or {}).get("detected_at") or datetime.now(timezone.utc),
            "raised_at": None,
        }
        if self.client is not None:
            try:
                tx = await self.client.raise_tamper_alert(batch_id or ZERO32, _record_id(event_id), reason)
                alert.update(status="raised", tx_hash=tx.tx_hash, block_number=tx.block_number, raised_at=datetime.now(timezone.utc))
            except LedgerError as exc:
                alert.update(status="failed", error=f"{exc.code}: {exc}"[:200])
        await self.store.save_alert(alert)
        metrics.LEDGER_TAMPER_ALERTS.labels(outcome=alert["status"]).inc()
        log.error(
            "tamper_alert",
            extra={"alert_id": alert_id, "batch_id": batch_id, "event_id": event_id, "sequence": sequence,
                   "reason": reason, "source": source, "status": alert["status"], "tx_hash": alert["tx_hash"]},
        )
        return alert


class TamperMonitor:
    """Background scan of every anchored batch; raises alerts for anything that changed."""

    def __init__(self, store: LedgerStore, client: Optional[LedgerClient], alerter: TamperAlerter, interval_s: float) -> None:
        self.store = store
        self.client = client
        self.alerter = alerter
        self.interval_s = interval_s
        self._task: Optional[asyncio.Task] = None
        self.last_scan: Optional[dict[str, Any]] = None

    async def scan(self) -> dict[str, Any]:
        from app.ledger.verify import verify_ledger  # local import: verify imports this module

        result = await verify_ledger(self.store, self.client, limit=5000, alerter=self.alerter, source="scan")
        self.last_scan = {**result, "scanned_at": datetime.now(timezone.utc).isoformat()}
        return result

    def start(self) -> None:
        if self._task is not None or self.interval_s <= 0:
            return

        async def _loop() -> None:
            while True:
                await asyncio.sleep(self.interval_s)
                try:
                    await self.scan()
                except Exception:  # noqa: BLE001 - keep scanning
                    log.exception("tamper_scan_failed")

        self._task = asyncio.create_task(_loop(), name="ledger-tamper-monitor")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None
