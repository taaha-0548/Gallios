"""Agent contract shared by every platform-core agent (SPEC 4.1 / 4.4).

Agents are deterministic, responsibility-scoped classes with typed input and
output. They know nothing about spans, retries, audit or notifications - the
Orchestrator's :class:`~app.flow.runner.StepRunner` wraps every call with those
concerns, so each agent stays a small, unit-testable unit.

LLM switch-over: each agent carries the CrewAI ``role/goal/backstory`` triple.
:meth:`PlatformAgent.as_crewai_agent` builds a real ``crewai.Agent`` from it
(lazily, only when an LLM is supplied), so LLM-backed reasoning can later be
layered on top of an agent without restructuring the Flow.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any, ClassVar, Generic, Optional, TypeVar

from pydantic import BaseModel

from app.schemas import AuditEventType, Step, UseCase

I = TypeVar("I", bound=BaseModel)
O = TypeVar("O", bound=BaseModel)


class AgentError(Exception):
    """Raised by an agent when it cannot produce its output.

    ``retryable`` tells the Orchestrator whether trying again could help
    (timeouts, 5xx) or not (bad input, explicit rejection).
    """

    def __init__(self, code: str, message: str, *, retryable: bool = False) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class RetryPolicy:
    max_retries: int = 0
    backoff_s: float = 0.2


@dataclass(frozen=True)
class StepContext:
    application_id: str
    use_case: UseCase
    trace_id: Optional[str]
    # HMAC pseudonym of the customer id - the only subject reference audit rows carry.
    subject_pseudonym: str = ""


@dataclass(frozen=True)
class AuditSpec:
    """What the Audit Agent records for a finished step: event type, the object
    that is hashed into ``payload_hash``, and non-PII metadata."""

    event_type: AuditEventType
    hashed: Any
    metadata: dict[str, Any]


class PlatformAgent(ABC, Generic[I, O]):
    step: ClassVar[Step]
    role: ClassVar[str]
    goal: ClassVar[str]
    backstory: ClassVar[str]

    def __init__(self, retry: RetryPolicy | None = None) -> None:
        self.retry = retry or RetryPolicy()

    @property
    def name(self) -> str:
        return type(self).__name__

    @abstractmethod
    async def run(self, data: I, ctx: StepContext) -> O:
        """Do the work. Must be idempotent for a given (application_id, step)."""

    def audit(self, data: I, output: O) -> Optional[AuditSpec]:
        """Describe the audit event for a successful run (None = no event)."""
        return None

    def span_attributes(self, output: O) -> dict[str, Any]:
        """Low-cardinality, non-PII attributes added to the step span."""
        return {}

    def describe(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "step": self.step.value,
            "role": self.role,
            "goal": self.goal,
            "max_retries": self.retry.max_retries,
            "llm_backed": False,
        }

    def as_crewai_agent(self, llm: Any, tools: list[Any] | None = None) -> Any:
        """Build an LLM-backed ``crewai.Agent`` with this agent's persona.

        Not used by the deterministic Flow; this is the seam for SPEC phase 8
        (LLM-backed agents). Imported lazily so the default path never needs
        an LLM provider configured.
        """
        from crewai import Agent

        return Agent(
            role=self.role,
            goal=self.goal,
            backstory=self.backstory,
            llm=llm,
            tools=tools or [],
            allow_delegation=False,
            verbose=False,
        )
