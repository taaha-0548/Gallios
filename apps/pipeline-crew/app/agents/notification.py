"""Notification Agent: pushes pipeline progress to the frontend (SPEC 4.2, 6.1
"Application status" page) over ``WS /ws/applications/{id}``.

In-process pub/sub with a short per-application history so a client that
connects after submitting still sees every step. Single replica only; swap
:class:`EventBus` for Redis pub/sub when pipeline-crew is scaled out.
"""

from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict

from app.agents.base import PlatformAgent, StepContext
from app.schemas import PipelineEvent, Step

log = logging.getLogger(__name__)

TERMINAL_STEP = "pipeline"
TERMINAL_STATUSES = {"completed", "manual_review", "halted", "failed"}


class EventBus:
    def __init__(self, max_applications: int = 2000, max_events: int = 100) -> None:
        self._history: OrderedDict[str, list[PipelineEvent]] = OrderedDict()
        self._subscribers: dict[str, set[asyncio.Queue[PipelineEvent]]] = {}
        self.max_applications = max_applications
        self.max_events = max_events

    def publish(self, event: PipelineEvent) -> None:
        hist = self._history.setdefault(event.application_id, [])
        hist.append(event)
        del hist[: -self.max_events]
        self._history.move_to_end(event.application_id)
        while len(self._history) > self.max_applications:
            old, _ = self._history.popitem(last=False)
            self._subscribers.pop(old, None)
        for q in list(self._subscribers.get(event.application_id, ())):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                log.warning("notification_queue_full")

    def history(self, application_id: str) -> list[PipelineEvent]:
        return list(self._history.get(application_id, []))

    def subscribe(self, application_id: str) -> asyncio.Queue[PipelineEvent]:
        q: asyncio.Queue[PipelineEvent] = asyncio.Queue(maxsize=256)
        self._subscribers.setdefault(application_id, set()).add(q)
        return q

    def unsubscribe(self, application_id: str, q: asyncio.Queue[PipelineEvent]) -> None:
        subs = self._subscribers.get(application_id)
        if subs:
            subs.discard(q)


def is_terminal(event: PipelineEvent) -> bool:
    return event.step == TERMINAL_STEP and event.status in TERMINAL_STATUSES


class NotificationAgent(PlatformAgent[PipelineEvent, PipelineEvent]):
    step = Step.NOTIFY
    role = "Customer Notifier"
    goal = "Keep the applicant and officer UI in sync with the pipeline in real time."
    backstory = "Turns pipeline events into UI status updates; never sends raw data."

    def __init__(self, bus: EventBus) -> None:
        super().__init__()
        self.bus = bus

    async def run(self, data: PipelineEvent, ctx: StepContext) -> PipelineEvent:
        self.bus.publish(data)
        return data
