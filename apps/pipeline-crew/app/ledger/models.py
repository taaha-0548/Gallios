"""Model registrar: records every AI Core model version as a MODEL_REGISTERED audit event
(SPEC 3.3), so model hashes enter the hash chain and get anchored on-chain like any other
audit event. Idempotent: an event is written only for a (model_id, artifact hash) pair
that has not been registered yet, so a retrained model produces a new event.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

import httpx

from app.agents.audit import AuditAgent, AuditStore
from app.agents.base import StepContext
from app.hashing import hash_payload
from app.ledger.store import LedgerStore
from app.schemas import AuditEvent, AuditEventType

log = logging.getLogger(__name__)

REGISTRY_APPLICATION_ID = "model-registry"  # audit "application" grouping all registry events
_SUBJECT = "0" * 64  # registry events have no customer subject


class ModelRegistrar:
    def __init__(self, ai_core: httpx.AsyncClient, audit_agent: AuditAgent, audit_store: AuditStore, ledger_store: LedgerStore) -> None:
        self.ai_core = ai_core
        self.audit_agent = audit_agent
        self.audit_store = audit_store
        self.ledger_store = ledger_store
        self._task: Optional[asyncio.Task] = None

    async def fetch_registry(self) -> dict[str, Any]:
        res = await self.ai_core.get("/models", timeout=5)
        res.raise_for_status()
        return res.json()

    async def _registered(self) -> dict[tuple[str, str], dict[str, Any]]:
        out = {}
        for row in await self.audit_store.trail(REGISTRY_APPLICATION_ID):
            md = row.get("metadata") or {}
            out[(md.get("model_id"), md.get("artifact_sha256"))] = row
        return out

    async def sync(self) -> list[str]:
        """Register any model version not yet in the audit chain. Returns new event ids."""
        registry = await self.fetch_registry()
        known = await self._registered()
        ctx = StepContext(application_id=REGISTRY_APPLICATION_ID, use_case="bnpl", trace_id=None, subject_pseudonym=_SUBJECT)
        new_ids = []
        for m in registry.get("models", []):
            key = (m["model_id"], m["artifact_sha256"])
            if key in known:
                continue
            hashed = {k: m[k] for k in ("model_id", "model_variant", "artifact_sha256", "training_data_sha256")}
            receipt = await self.audit_agent.run(
                AuditEvent(
                    application_id=REGISTRY_APPLICATION_ID,
                    step="model_registry",
                    event_type=AuditEventType.MODEL_REGISTERED,
                    subject_pseudonym=_SUBJECT,
                    payload_hash=hash_payload(hashed),
                    metadata={
                        "use_case": m["use_case"],
                        "model_id": m["model_id"],
                        "model_version": m["model_variant"],
                        "algorithm": m.get("algorithm"),
                        "artifact_sha256": m["artifact_sha256"],
                        "training_data_sha256": m["training_data_sha256"],
                        "test_roc_auc": (m.get("metrics") or {}).get("test_roc_auc"),
                    },
                ),
                ctx,
            )
            new_ids.append(receipt.event_id)
            log.info("model_registered", extra={"model_id": m["model_id"], "event_id": receipt.event_id})
        return new_ids

    async def view(self) -> dict[str, Any]:
        """AI Core's registry joined with the audit event + anchor status of each version."""
        registry = await self.fetch_registry()
        known = await self._registered()
        for m in registry.get("models", []):
            row = known.get((m["model_id"], m["artifact_sha256"]))
            batch = await self.ledger_store.get_batch(row["batch_id"]) if row and row.get("batch_id") else None
            m["registration"] = (
                {
                    "event_id": str(row["event_id"]),
                    "registered_at": row["occurred_at"].isoformat() if hasattr(row["occurred_at"], "isoformat") else row["occurred_at"],
                    "anchored": bool(batch and batch["status"] == "confirmed") or bool(row.get("anchor_tx") and not row.get("batch_id")),
                    "tx_hash": (batch or {}).get("tx_hash") or row.get("anchor_tx"),
                }
                if row
                else None
            )
        return registry

    def start(self) -> None:
        """Register in the background, retrying until AI Core answers."""

        async def _loop() -> None:
            for attempt in range(60):
                try:
                    await self.sync()
                    return
                except Exception as exc:  # noqa: BLE001
                    log.info("model_registry_sync_retry", extra={"attempt": attempt, "error_type": type(exc).__name__})
                    await asyncio.sleep(min(30, 2 + attempt * 2))

        if self._task is None:
            self._task = asyncio.create_task(_loop(), name="model-registrar")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
