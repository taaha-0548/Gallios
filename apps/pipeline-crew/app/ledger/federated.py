"""Federated registrar: records each federated model AI Core publishes as an FL_MODEL_PUBLISHED audit event.

A federated training run produces one hashed record per round (global model digest, the masked client-update digests,
a link to the previous round). AI Core Merkle-aggregates those records; the root is what this registrar writes into the
audit hash chain, so it is anchored on-chain with the next batch like every other event. Any single round can later be
proven against the anchored root, and no round can be dropped, reordered or edited without changing it.

Idempotent per (task, artifact hash, rounds root), as with :class:`app.ledger.models.ModelRegistrar`.
"""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Optional

import httpx

from app.agents.audit import AuditAgent, AuditStore
from app.agents.base import StepContext
from app.hashing import hash_payload
from app.schemas import AuditEvent, AuditEventType

log = logging.getLogger(__name__)

FEDERATED_APPLICATION_ID = "federated-registry"
_SUBJECT = "0" * 64


class FederatedRegistrar:
    def __init__(self, ai_core: httpx.AsyncClient, audit_agent: AuditAgent, audit_store: AuditStore) -> None:
        self.ai_core = ai_core
        self.audit_agent = audit_agent
        self.audit_store = audit_store
        self._task: Optional[asyncio.Task] = None

    async def fetch(self) -> dict[str, Any]:
        res = await self.ai_core.get("/federated", timeout=5)
        res.raise_for_status()
        return res.json()

    @staticmethod
    def _key(m: dict[str, Any]) -> tuple:
        return (m.get("task"), m.get("artifact_sha256"), m.get("rounds_merkle_root"))

    async def _registered(self) -> dict[tuple, dict[str, Any]]:
        out = {}
        for row in await self.audit_store.trail(FEDERATED_APPLICATION_ID):
            md = row.get("metadata") or {}
            out[(md.get("task"), md.get("artifact_sha256"), md.get("rounds_merkle_root"))] = row
        return out

    async def sync(self) -> list[str]:
        registry = await self.fetch()
        known = await self._registered()
        ctx = StepContext(application_id=FEDERATED_APPLICATION_ID, use_case="bnpl", trace_id=None, subject_pseudonym=_SUBJECT)
        new_ids = []
        for m in registry.get("models", []):
            if self._key(m) in known:
                continue
            if not m.get("round_chain_verified"):
                log.warning("federated_round_chain_unverified", extra={"task": m.get("task")})
                continue
            hashed = {k: m.get(k) for k in ("task", "artifact_sha256", "rounds_merkle_root", "training_data_sha256")}
            receipt = await self.audit_agent.run(
                AuditEvent(
                    application_id=FEDERATED_APPLICATION_ID,
                    step="federated_registry",
                    event_type=AuditEventType.FL_MODEL_PUBLISHED,
                    subject_pseudonym=_SUBJECT,
                    payload_hash=hash_payload(hashed),
                    metadata={
                        "task": m.get("task"),
                        "use_case": m.get("use_case"),
                        "algorithm": m.get("algorithm"),
                        "secure_aggregation": bool(m.get("secure_aggregation")),
                        "clients": m.get("clients"),
                        "rounds": m.get("rounds"),
                        "rounds_merkle_root": m.get("rounds_merkle_root"),
                        "artifact_sha256": m.get("artifact_sha256"),
                        "training_data_sha256": m.get("training_data_sha256"),
                        "test_roc_auc": m.get("test_roc_auc"),
                    },
                ),
                ctx,
            )
            new_ids.append(receipt.event_id)
            log.info("federated_model_published", extra={"task": m.get("task"), "event_id": receipt.event_id})
        return new_ids

    async def view(self) -> dict[str, Any]:
        registry = await self.fetch()
        known = await self._registered()
        for m in registry.get("models", []):
            row = known.get(self._key(m))
            m["registration"] = {"event_id": str(row["event_id"]), "anchor_tx": row.get("anchor_tx"), "batch_id": row.get("batch_id")} if row else None
        return registry

    def start(self) -> None:
        async def _loop() -> None:
            for attempt in range(60):
                try:
                    await self.sync()
                    return
                except Exception as exc:  # noqa: BLE001
                    log.info("federated_registry_sync_retry", extra={"attempt": attempt, "error_type": type(exc).__name__})
                    await asyncio.sleep(min(30, 2 + attempt * 2))

        if self._task is None:
            self._task = asyncio.create_task(_loop(), name="federated-registrar")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
