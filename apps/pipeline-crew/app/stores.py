"""Small in-process stores used by the Orchestrator.

They are deliberately simple (single replica, in-memory). The interfaces are
narrow so a Redis-backed version can replace them when pipeline-crew scales
out; nothing else in the code depends on where the data lives.
"""

from __future__ import annotations

import time
from collections import OrderedDict, deque
from threading import Lock
from typing import Any, Generic, Optional, TypeVar

V = TypeVar("V")


class TTLCache(Generic[V]):
    """Bounded LRU with per-entry TTL. Backs step idempotency and result lookup."""

    def __init__(self, ttl_s: float, max_entries: int = 10_000) -> None:
        self.ttl_s = ttl_s
        self.max_entries = max_entries
        self._data: OrderedDict[Any, tuple[float, V]] = OrderedDict()
        self._lock = Lock()

    def get(self, key: Any) -> Optional[V]:
        with self._lock:
            item = self._data.get(key)
            if item is None:
                return None
            expires, value = item
            if expires < time.monotonic():
                del self._data[key]
                return None
            self._data.move_to_end(key)
            return value

    def put(self, key: Any, value: V) -> None:
        with self._lock:
            self._data[key] = (time.monotonic() + self.ttl_s, value)
            self._data.move_to_end(key)
            while len(self._data) > self.max_entries:
                self._data.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._data.clear()


class VelocityTracker:
    """Sliding-window application counter keyed by a customer pseudonym.

    Counting is per *application id*, so re-running the same application
    (idempotent retry) never inflates the count.
    """

    def __init__(self) -> None:
        self._events: dict[str, deque[tuple[float, str]]] = {}
        self._lock = Lock()

    def record_and_count(self, subject: str, application_id: str, window_s: float) -> int:
        now = time.time()
        with self._lock:
            q = self._events.setdefault(subject, deque())
            while q and q[0][0] < now - window_s:
                q.popleft()
            if all(app_id != application_id for _, app_id in q):
                q.append((now, application_id))
            return len(q)

    def clear(self) -> None:
        with self._lock:
            self._events.clear()
