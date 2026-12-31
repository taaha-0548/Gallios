"""Wires agents, stores and clients together (one place, easy to swap in tests)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional

import httpx

from app.agents.aggregation import AggregationAgent
from app.agents.audit import AuditAgent, AuditStore, InMemoryAuditStore, PostgresAuditStore
from app.agents.base import RetryPolicy
from app.agents.compliance import ComplianceAgent, CompliancePolicy
from app.agents.consent import ConsentAgent
from app.agents.feature import FeatureAgent
from app.agents.notification import EventBus, NotificationAgent
from app.agents.routing import RoutingAgent
from app.agents.validation import ValidationAgent
from app.clients import UpstreamClients, build_clients
from app.config import Settings
from app.flow.orchestrator import Orchestrator
from app.flow.pipeline_flow import PipelineAgents
from app.flow.runner import StepRunner
from app.ledger.alerts import TamperAlerter, TamperMonitor
from app.ledger.anchor import EvmLedgerAnchor
from app.ledger.client import EvmLedgerClient, LedgerClient
from app.ledger.store import InMemoryLedgerStore, LedgerStore, PostgresLedgerStore
from app.ledger.federated import FederatedRegistrar
from app.ledger.models import ModelRegistrar
from app.ledger.worker import AnchorWorker
from app.schemas import PipelineResult
from app.stores import TTLCache, VelocityTracker


@dataclass
class Container:
    settings: Settings
    clients: UpstreamClients
    audit_store: AuditStore
    bus: EventBus
    agents: PipelineAgents
    audit_agent: AuditAgent
    notifier: NotificationAgent
    orchestrator: Orchestrator
    ledger_store: LedgerStore
    ledger_client: Optional[LedgerClient] = None
    anchor_worker: Optional[AnchorWorker] = None
    model_registrar: Optional[ModelRegistrar] = None
    tamper_alerter: Optional[TamperAlerter] = None
    tamper_monitor: Optional[TamperMonitor] = None
    federated_registrar: Optional[FederatedRegistrar] = None

    def agent_registry(self) -> list[dict]:
        a = self.agents
        listed = [a.consent, a.aggregation, a.validation, a.compliance, a.features, a.routing, self.audit_agent, self.notifier]
        return [
            {"name": "Orchestrator", "step": "orchestrator", "role": self.orchestrator.role, "goal": self.orchestrator.goal, "max_retries": None, "llm_backed": False},
            *(agent.describe() for agent in listed),
        ]

    async def aclose(self) -> None:
        if self.anchor_worker is not None:
            await self.anchor_worker.stop()
        if self.model_registrar is not None:
            await self.model_registrar.stop()
        if self.federated_registrar is not None:
            await self.federated_registrar.stop()
        if self.tamper_monitor is not None:
            await self.tamper_monitor.stop()
        await self.clients.aclose()
        close = getattr(self.audit_store, "close", None)
        if close:
            await close()


async def build_container(
    cfg: Settings,
    transport: Optional[httpx.AsyncBaseTransport] = None,
    audit_store: Optional[AuditStore] = None,
    ledger_client: Optional[LedgerClient] = None,
) -> Container:
    clients = build_clients(cfg, transport)

    if audit_store is None:
        if cfg.audit_db_dsn:
            pg = PostgresAuditStore(cfg.audit_db_dsn)
            await pg.open()
            audit_store = pg
        else:
            audit_store = InMemoryAuditStore()

    ledger_store: LedgerStore = (
        PostgresLedgerStore(audit_store) if isinstance(audit_store, PostgresAuditStore) else InMemoryLedgerStore(audit_store)  # type: ignore[arg-type]
    )
    if cfg.ledger_mode not in ("off", "batch", "sync"):
        raise ValueError(f"LEDGER_MODE must be off|batch|sync, got {cfg.ledger_mode!r}")
    if cfg.ledger_mode != "off" and ledger_client is None:
        ledger_client = EvmLedgerClient(
            rpc_url=cfg.ledger_rpc_url,
            recorder_key=cfg.ledger_recorder_key,
            contract_address=cfg.ledger_contract_address,
            deployment_file=cfg.ledger_deployment_file,
            auditor_key=cfg.ledger_auditor_key,
            tx_timeout_s=cfg.ledger_tx_timeout_s,
        )
    anchor_worker = (
        AnchorWorker(ledger_store, ledger_client, cfg.ledger_batch_size, cfg.ledger_max_wait_s, cfg.ledger_poll_s)
        if cfg.ledger_mode == "batch" and ledger_client is not None
        else None
    )

    bus = EventBus()
    audit_agent = AuditAgent(
        audit_store,
        anchor=EvmLedgerAnchor(ledger_client) if cfg.ledger_mode == "sync" and ledger_client is not None else None,
    )
    notifier = NotificationAgent(bus)
    agents = PipelineAgents(
        consent=ConsentAgent(clients.platform_core, cfg.platform_timeout_s, RetryPolicy(max_retries=2, backoff_s=cfg.retry_backoff_s)),
        aggregation=AggregationAgent(
            connector=clients.connector,
            platform_core=clients.platform_core,
            source_timeout_s=cfg.source_timeout_s,
            source_max_retries=cfg.source_max_retries,
            backoff_s=cfg.retry_backoff_s,
            platform_timeout_s=cfg.platform_timeout_s,
        ),
        validation=ValidationAgent(),
        compliance=ComplianceAgent(
            policy=CompliancePolicy.load(cfg.compliance_policy_path),
            velocity=VelocityTracker(),
            pseudonym_key=cfg.audit_pseudonym_key,
            dq_review_threshold=cfg.dq_manual_review_threshold,
        ),
        features=FeatureAgent(),
        routing=RoutingAgent(clients.ai_core, cfg.ai_core_timeout_s, cfg.ai_core_max_retries, cfg.retry_backoff_s),
    )
    runner = StepRunner(audit_agent, notifier, TTLCache(ttl_s=cfg.idempotency_ttl_s), audit_fail_closed=cfg.audit_fail_closed)
    orchestrator = Orchestrator(agents, runner, TTLCache[PipelineResult](ttl_s=cfg.idempotency_ttl_s), cfg.audit_pseudonym_key)
    registrar = ModelRegistrar(clients.ai_core, audit_agent, audit_store, ledger_store)
    alerter = TamperAlerter(ledger_store, ledger_client)
    monitor = (
        TamperMonitor(ledger_store, ledger_client, alerter, cfg.ledger_tamper_scan_interval_s)
        if cfg.ledger_mode != "off" and cfg.ledger_tamper_scan_interval_s > 0
        else None
    )
    return Container(
        cfg, clients, audit_store, bus, agents, audit_agent, notifier, orchestrator,
        ledger_store, ledger_client, anchor_worker, registrar, alerter, monitor,
        FederatedRegistrar(clients.ai_core, audit_agent, audit_store),
    )
