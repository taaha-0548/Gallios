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
from app.schemas import ApplicationRequest, PipelineResult

log = logging.getLogger("pipeline_crew")


def create_app(cfg: Settings = settings, container: Optional[Container] = None) -> FastAPI:
    configure_logging(cfg.service_name, cfg.log_level, cfg.log_format)
    init_tracing(cfg.service_name, cfg.environment, enabled=cfg.otel_enabled)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        owned = container is None
        app.state.container = container or await build_container(cfg)
        log.info("pipeline_crew_started", extra={"audit_store": type(app.state.container.audit_store).__name__})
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
