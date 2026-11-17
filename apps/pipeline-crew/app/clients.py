"""HTTP clients for the services the agents talk to.

One ``httpx.AsyncClient`` per upstream, created once in the app lifespan.
OTel's httpx instrumentation (enabled in ``main``) adds a client span and the
W3C ``traceparent`` header to every call, so connector-stubs, platform-core and
AI Core spans land in the same trace. Tests inject ``httpx.MockTransport``.
"""

from __future__ import annotations

from dataclasses import dataclass

import httpx

from app.config import Settings


@dataclass
class UpstreamClients:
    platform_core: httpx.AsyncClient
    connector: httpx.AsyncClient
    ai_core: httpx.AsyncClient

    async def aclose(self) -> None:
        for c in (self.platform_core, self.connector, self.ai_core):
            await c.aclose()


def build_clients(cfg: Settings, transport: httpx.AsyncBaseTransport | None = None) -> UpstreamClients:
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=20)
    internal_headers = {"x-internal-token": cfg.internal_token, "user-agent": "gallio-pipeline-crew"}

    def make(base_url: str, headers: dict[str, str] | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=base_url,
            headers=headers or {"user-agent": "gallio-pipeline-crew"},
            limits=limits,
            transport=transport,
            # Per-call timeouts are set by each agent; this is only a safety net.
            timeout=httpx.Timeout(30.0),
        )

    return UpstreamClients(
        platform_core=make(cfg.platform_core_url, internal_headers),
        connector=make(cfg.connector_stub_url),
        ai_core=make(cfg.ai_core_url),
    )
