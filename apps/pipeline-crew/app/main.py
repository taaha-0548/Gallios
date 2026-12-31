"""pipeline-crew: platform-core's deterministic CrewAI agent pipeline (SPEC section 4).

Endpoints
---------
POST /internal/pipeline/run                     run one application (token-protected)
GET  /internal/pipeline/applications/{id}       last result + step events
GET  /internal/pipeline/applications/{id}/audit audit trail (hash chain rows)
GET  /internal/pipeline/agents                  agent registry (admin page)
GET  /internal/audit/verify-chain               recompute the off-chain hash chain
WS   /ws/applications/{id}                      live pipeline progress (Notification Agent)
GET  /metrics                                   Prometheus
GET  /health
"""

from __future__ import annotations

import os

# CrewAI's own telemetry/tracing is off: we export our own OTel spans, and no
# application data may leave the platform through a third-party collector.
os.environ.setdefault("CREWAI_DISABLE_TELEMETRY", "true")
os.environ.setdefault("CREWAI_TRACING_ENABLED", "false")

import hmac

import httpx
import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from app.config import Settings, settings
from app.container import Container, build_container
from app.observability.logging import configure_logging
from app.observability.metrics import REGISTRY
from app.observability.tracing import init_tracing, shutdown_tracing
from app.agents.notification import is_terminal
from app.ledger.verify import verify_event, verify_ledger
from fastapi.encoders import jsonable_encoder
from app.schemas import ApplicationRequest, PipelineResult

log = logging.getLogger("pipeline_crew")


def create_app(cfg: Settings = settings, container: Optional[Container] = None) -> FastAPI:
    configure_logging(cfg.service_name, cfg.log_level, cfg.log_format)
    init_tracing(cfg.service_name, cfg.environment, enabled=cfg.otel_enabled)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        owned = container is None
        app.state.container = container or await build_container(cfg)
        c0: Container = app.state.container
        if c0.anchor_worker is not None:
            c0.anchor_worker.start()
        if cfg.model_registry_sync and c0.model_registrar is not None:
            c0.model_registrar.start()
        if cfg.model_registry_sync and c0.federated_registrar is not None:
            c0.federated_registrar.start()
        if c0.tamper_monitor is not None:
            c0.tamper_monitor.start()
        log.info(
            "pipeline_crew_started",
            extra={"audit_store": type(c0.audit_store).__name__, "ledger_mode": cfg.ledger_mode},
        )
        try:
            yield
        finally:
            if owned:
                await app.state.container.aclose()
            shutdown_tracing()

    app = FastAPI(
        title="Gallios pipeline-crew",
        version="1.0.0",
        description="Deterministic CrewAI Flow agents: consent, aggregation, validation, compliance, features, routing, audit, notification.",
        lifespan=lifespan,
    )

    if cfg.otel_enabled:
        try:
            from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
            from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor

            FastAPIInstrumentor.instrument_app(app, excluded_urls="health,metrics")
            HTTPXClientInstrumentor().instrument()
        except Exception:  # pragma: no cover
            log.warning("otel_instrumentation_unavailable", exc_info=True)

    def get_container(request: Request) -> Container:
        return request.app.state.container

    def require_internal_token(x_internal_token: Optional[str] = Header(default=None)) -> None:
        if not x_internal_token or not hmac.compare_digest(x_internal_token, cfg.internal_token):
            raise HTTPException(status_code=401, detail="invalid internal token")

    @app.post("/internal/pipeline/run", response_model=PipelineResult, dependencies=[Depends(require_internal_token)])
    async def run_pipeline(body: ApplicationRequest, c: Container = Depends(get_container)) -> PipelineResult:
        return await c.orchestrator.run(body)

    @app.get("/internal/pipeline/applications/{application_id}", dependencies=[Depends(require_internal_token)])
    async def get_application(application_id: str, c: Container = Depends(get_container)) -> dict[str, Any]:
        result = c.orchestrator.result(application_id)
        events = c.bus.history(application_id)
        if result is None and not events:
            raise HTTPException(status_code=404, detail="unknown application")
        return {
            "result": result.model_dump(mode="json") if result else None,
            "events": [e.model_dump(mode="json") for e in events],
        }

    @app.get("/internal/pipeline/applications/{application_id}/audit", dependencies=[Depends(require_internal_token)])
    async def get_audit_trail(application_id: str, c: Container = Depends(get_container)) -> dict[str, Any]:
        return {"application_id": application_id, "events": await c.audit_store.trail(application_id)}

    @app.get("/internal/audit/verify-chain", dependencies=[Depends(require_internal_token)])
    async def verify_chain(limit: Optional[int] = None, c: Container = Depends(get_container)) -> dict[str, Any]:
        return await c.audit_store.verify_chain(limit)

    # -- Audit ledger (SPEC 3.7) ----------------------------------------------

    @app.get("/internal/audit/records/{event_id}", dependencies=[Depends(require_internal_token)])
    async def audit_record(event_id: str, c: Container = Depends(get_container)) -> dict[str, Any]:
        row = await c.ledger_store.get_row(event_id)
        if row is None:
            raise HTTPException(status_code=404, detail="unknown audit event")
        batch = await c.ledger_store.get_batch(row["batch_id"]) if row.get("batch_id") else None
        return jsonable_encoder({"record": row, "batch": batch})

    @app.get("/internal/audit/verify/{event_id}", dependencies=[Depends(require_internal_token)])
    async def audit_verify_event(event_id: str, c: Container = Depends(get_container)) -> dict[str, Any]:
        result = await verify_event(event_id, c.ledger_store, c.ledger_client, alerter=c.tamper_alerter)
        if result is None:
            raise HTTPException(status_code=404, detail="unknown audit event")
        return result

    @app.get("/internal/audit/ledger", dependencies=[Depends(require_internal_token)])
    async def ledger_status(c: Container = Depends(get_container)) -> dict[str, Any]:
        open_batches = await c.ledger_store.open_batches()
        return jsonable_encoder(
            {
                "mode": cfg.ledger_mode,
                "chain": await c.ledger_client.status() if c.ledger_client else None,
                "worker": c.anchor_worker.describe() if c.anchor_worker else None,
                "tamper_monitor": (
                    {"interval_s": c.tamper_monitor.interval_s, "last_scan": c.tamper_monitor.last_scan} if c.tamper_monitor else None
                ),
                "tamper_alerts": len(await c.ledger_store.list_alerts(500)),
                "unbatched_rows": await c.ledger_store.unbatched_count(),
                "open_batches": len(open_batches),
                "audit_head": await c.audit_store.head(),
            }
        )

    @app.get("/internal/audit/ledger/batches", dependencies=[Depends(require_internal_token)])
    async def ledger_batches(limit: int = 50, c: Container = Depends(get_container)) -> list[dict[str, Any]]:
        return jsonable_encoder(await c.ledger_store.list_batches(min(max(limit, 1), 500)))

    @app.get("/internal/audit/ledger/verify", dependencies=[Depends(require_internal_token)])
    async def ledger_verify(limit: int = 200, c: Container = Depends(get_container)) -> dict[str, Any]:
        return jsonable_encoder(
            await verify_ledger(c.ledger_store, c.ledger_client, min(max(limit, 1), 5000), alerter=c.tamper_alerter, source="verify")
        )

    @app.get("/internal/audit/ledger/alerts", dependencies=[Depends(require_internal_token)])
    async def ledger_alerts(limit: int = 50, c: Container = Depends(get_container)) -> list[dict[str, Any]]:
        return jsonable_encoder(await c.ledger_store.list_alerts(min(max(limit, 1), 500)))

    @app.post("/internal/audit/ledger/scan", dependencies=[Depends(require_internal_token)])
    async def ledger_scan(c: Container = Depends(get_container)) -> dict[str, Any]:
        """Run the tamper scan now (same as the periodic monitor)."""
        if c.tamper_monitor is None:
            return jsonable_encoder(await verify_ledger(c.ledger_store, c.ledger_client, 5000, alerter=c.tamper_alerter, source="scan"))
        return jsonable_encoder(await c.tamper_monitor.scan())

    @app.post("/internal/audit/ledger/anchor-now", dependencies=[Depends(require_internal_token)])
    async def ledger_anchor_now(c: Container = Depends(get_container)) -> dict[str, Any]:
        """Anchor the whole backlog immediately (demos, tests, before an audit export)."""
        if c.anchor_worker is None:
            raise HTTPException(status_code=409, detail="ledger batch mode is not enabled (LEDGER_MODE=batch)")
        handled = await c.anchor_worker.tick(force=True)
        return jsonable_encoder({"batches": [b["batch_id"] for b in handled], "worker": c.anchor_worker.describe()})

    @app.get("/internal/models", dependencies=[Depends(require_internal_token)])
    async def models(c: Container = Depends(get_container)) -> dict[str, Any]:
        try:
            return jsonable_encoder(await c.model_registrar.view())
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail=f"AI Core unavailable: {type(exc).__name__}") from exc

    @app.post("/internal/models/sync", dependencies=[Depends(require_internal_token)])
    async def models_sync(c: Container = Depends(get_container)) -> dict[str, Any]:
        try:
            return {"registered": await c.model_registrar.sync()}
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail=f"AI Core unavailable: {type(exc).__name__}") from exc

    @app.get("/internal/federated", dependencies=[Depends(require_internal_token)])
    async def federated(c: Container = Depends(get_container)) -> dict[str, Any]:
        try:
            return jsonable_encoder(await c.federated_registrar.view())
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail=f"AI Core unavailable: {type(exc).__name__}") from exc

    @app.post("/internal/federated/sync", dependencies=[Depends(require_internal_token)])
    async def federated_sync(c: Container = Depends(get_container)) -> dict[str, Any]:
        try:
            return {"published": await c.federated_registrar.sync()}
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=503, detail=f"AI Core unavailable: {type(exc).__name__}") from exc

    @app.get("/internal/pipeline/agents", dependencies=[Depends(require_internal_token)])
    async def agents(c: Container = Depends(get_container)) -> list[dict[str, Any]]:
        return c.agent_registry()

    @app.websocket("/ws/applications/{application_id}")
    async def application_events(ws: WebSocket, application_id: str) -> None:
        # Browsers cannot set headers on a WebSocket; the token may come as a query param.
        token = ws.query_params.get("token") or ws.headers.get("x-internal-token")
        if not token or not hmac.compare_digest(token, cfg.internal_token):
            await ws.close(code=4401)
            return
        await ws.accept()
        c: Container = ws.app.state.container
        queue = c.bus.subscribe(application_id)
        try:
            for event in c.bus.history(application_id):
                await ws.send_json(event.model_dump(mode="json"))
                if is_terminal(event):
                    return
            while True:
                event = await queue.get()
                await ws.send_json(event.model_dump(mode="json"))
                if is_terminal(event):
                    return
        except WebSocketDisconnect:
            pass
        finally:
            c.bus.unsubscribe(application_id, queue)
            try:
                await ws.close()
            except RuntimeError:
                pass

    @app.get("/metrics", include_in_schema=False)
    async def metrics_endpoint() -> Response:
        return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)

    @app.get("/health")
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    return app


app = create_app()
