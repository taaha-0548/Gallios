"""Record-mode anchor (LEDGER_MODE=sync): one on-chain ``record()`` per audit event,
inside the request path. Exists for the SPEC 3.8 overhead experiment (sync vs async vs
batched); batch mode is the production default."""

from __future__ import annotations

import logging
import time
from typing import Optional

from app.ledger.client import LedgerClient, LedgerError
from app.ledger.verify import EVENT_TYPE_CODES, record_id_for
from app.observability import metrics
from app.schemas import AuditEvent, AuditReceipt

log = logging.getLogger(__name__)


class EvmLedgerAnchor:
    def __init__(self, client: LedgerClient, fail_closed: bool = False) -> None:
        self.client = client
        self.fail_closed = fail_closed

    async def anchor(self, event: AuditEvent, receipt: AuditReceipt) -> Optional[str]:
        started = time.perf_counter()
        try:
            tx = await self.client.record(record_id_for(receipt.event_id), EVENT_TYPE_CODES[event.event_type.value], receipt.row_hash)
        except LedgerError as exc:
            metrics.LEDGER_BATCHES.labels(outcome="record_failed").inc()
            log.warning("ledger_record_failed", extra={"error_code": exc.code})
            if self.fail_closed:
                raise
            return None
        metrics.LEDGER_TX_DURATION.labels(kind="record").observe(time.perf_counter() - started)
        metrics.LEDGER_GAS.labels(kind="record").observe(tx.gas_used)
        return tx.tx_hash
