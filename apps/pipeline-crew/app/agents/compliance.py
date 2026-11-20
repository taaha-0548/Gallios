"""Compliance / Risk Screening Agent: rule-based sanctions, AML, velocity and
policy-limit checks (SPEC 4.2). Deterministic and fully explainable - every
outcome is a flag with a code.

* ``hard_stop`` (sanctions hit, policy breach) -> the Orchestrator halts and
  AI Core is never called (SPEC 4.4).
* ``review`` (velocity, AML signals, poor data quality) -> the application is
  still scored but routed to manual review.
"""

from __future__ import annotations

import hashlib
import json
import logging
from functools import cached_property
from pathlib import Path
from typing import Any

from app.agents.base import AuditSpec, PlatformAgent, StepContext
from app.hashing import hash_payload, pseudonymise
from app.observability import metrics
from app.schemas import AuditEventType, ComplianceFlag, ComplianceInput, ComplianceOutput, Step
from app.stores import VelocityTracker

log = logging.getLogger(__name__)


class CompliancePolicy:
    def __init__(self, raw: dict[str, Any]) -> None:
        self.raw = raw
        self.version: str = raw.get("version", "unversioned")
        self.sanctioned: frozenset[str] = frozenset(raw.get("sanctions", {}).get("sha256_customer_ids", []))
        self.limits: dict[str, dict[str, float]] = raw.get("policy_limits", {})
        self.velocity: dict[str, float] = raw.get("velocity", {"window_seconds": 86400, "max_applications": 5})
        self.aml: dict[str, float] = raw.get("aml", {})

    @classmethod
    def load(cls, path: Path) -> "CompliancePolicy":
        return cls(json.loads(path.read_text(encoding="utf-8")))

    @cached_property
    def hash(self) -> str:
        return hash_payload(self.raw)


class ComplianceAgent(PlatformAgent[ComplianceInput, ComplianceOutput]):
    step = Step.COMPLIANCE
    role = "Compliance & Risk Screening Officer"
    goal = "Stop sanctioned or out-of-policy applications before any model sees them; flag suspicious ones for review."
    backstory = "Applies sanctions, AML, velocity and product-policy rules exactly as written - no judgement calls."

    def __init__(self, policy: CompliancePolicy, velocity: VelocityTracker, pseudonym_key: str, dq_review_threshold: float) -> None:
        super().__init__()
        self.policy = policy
        self.velocity = velocity
        self.pseudonym_key = pseudonym_key
        self.dq_review_threshold = dq_review_threshold

    async def run(self, data: ComplianceInput, ctx: StepContext) -> ComplianceOutput:
        flags: list[ComplianceFlag] = []
        flags += self._sanctions(data)
        flags += self._policy_limits(data)
        flags += self._velocity(data)
        flags += self._aml(data)
        if data.dq_report.score < self.dq_review_threshold:
            flags.append(ComplianceFlag(code="LOW_DATA_QUALITY", category="data_quality", severity="review", detail=f"Data-quality score {data.dq_report.score:.2f} < {self.dq_review_threshold:.2f}"))

        hard = [f for f in flags if f.severity == "hard_stop"]
        decision = "hard_stop" if hard else "review" if any(f.severity == "review" for f in flags) else "clear"
        for f in flags:
            metrics.COMPLIANCE_FLAGS.labels(use_case=data.use_case, category=f.category, severity=f.severity, code=f.code).inc()
        return ComplianceOutput(
            decision=decision,  # type: ignore[arg-type]
            flags=flags,
            hard_stop_code=hard[0].code if hard else None,
            policy_version=self.policy.version,
        )

    # -- rules -------------------------------------------------------------

    def _sanctions(self, data: ComplianceInput) -> list[ComplianceFlag]:
        digest = hashlib.sha256(data.customer_id.strip().encode("utf-8")).hexdigest()
        if digest in self.policy.sanctioned:
            return [ComplianceFlag(code="SANCTIONS_HIT", category="sanctions", severity="hard_stop", detail="Applicant matches the sanctions watch-list")]
        return []

    def _policy_limits(self, data: ComplianceInput) -> list[ComplianceFlag]:
        limits = self.policy.limits.get(data.use_case)
        loan = data.application_data.loanContext
        if not limits or loan is None:
            return []
        out: list[ComplianceFlag] = []
        if loan.requestedAmountPKR > limits.get("max_amount_pkr", float("inf")):
            out.append(ComplianceFlag(code="POLICY_LIMIT_EXCEEDED", category="policy", severity="hard_stop", detail=f"Requested amount exceeds the {data.use_case} product maximum"))
        if 0 < loan.requestedAmountPKR < limits.get("min_amount_pkr", 0):
            out.append(ComplianceFlag(code="POLICY_BELOW_MINIMUM", category="policy", severity="hard_stop", detail=f"Requested amount is below the {data.use_case} product minimum"))
        if loan.requestedTenureMonths > limits.get("max_tenure_months", 10_000):
            out.append(ComplianceFlag(code="POLICY_TENURE_EXCEEDED", category="policy", severity="hard_stop", detail=f"Requested tenure exceeds the {data.use_case} product maximum"))
        return out

    def _velocity(self, data: ComplianceInput) -> list[ComplianceFlag]:
        subject = pseudonymise(data.customer_id, self.pseudonym_key)
        window = float(self.policy.velocity.get("window_seconds", 86400))
        limit = int(self.policy.velocity.get("max_applications", 5))
        count = self.velocity.record_and_count(subject, data.application_id, window)
        if count > limit:
            return [ComplianceFlag(code="APPLICATION_VELOCITY", category="velocity", severity="review", detail=f"{count} applications within {int(window)}s (limit {limit})")]
        return []

    def _aml(self, data: ComplianceInput) -> list[ComplianceFlag]:
        out: list[ComplianceFlag] = []
        agg = data.aggregated_data
        max_p2p = float(self.policy.aml.get("max_wallet_p2p_share", 1.0))
        wallet = agg.domain("wallet")
        if wallet:
            for inst in wallet.institutions:
                for w in inst.features.get("wallets", []) or []:
                    if float(w.get("p2pShare", 0) or 0) > max_p2p:
                        out.append(ComplianceFlag(code="HIGH_P2P_VELOCITY", category="aml", severity="review", detail=f"Wallet P2P share above {max_p2p:.0%} at {inst.institutionId}"))
                        break

        loan = data.application_data.loanContext
        banking = agg.domain("banking")
        ratio_limit = float(self.policy.aml.get("max_inflow_to_declared_income", 0) or 0)
        # Individuals only: an SME's business turnover legitimately dwarfs any declared monthly income.
        is_individual = data.use_case != "sme_lending" and agg.subjectContext.subjectType == "individual"
        if is_individual and loan and banking and ratio_limit and loan.declaredMonthlyIncomePKR > 0:
            inflow = sum(float(a.get("avgMonthlyInflow", 0) or 0) for i in banking.institutions for a in i.features.get("accounts", []) or [])
            if inflow > ratio_limit * loan.declaredMonthlyIncomePKR:
                out.append(ComplianceFlag(code="INFLOW_INCOME_MISMATCH", category="aml", severity="review", detail=f"Bank inflows exceed {ratio_limit:g}x declared income"))

        max_inq = int(self.policy.aml.get("max_bureau_inquiries_90d", 0) or 0)
        bureau = agg.domain("bureau")
        if bureau and max_inq:
            inquiries = max(int(i.features.get("inquiriesLast90d", 0) or 0) for i in bureau.institutions)
            if inquiries > max_inq:
                out.append(ComplianceFlag(code="CREDIT_SHOPPING", category="velocity", severity="review", detail=f"{inquiries} bureau inquiries in 90 days (limit {max_inq})"))
        return out

    def audit(self, data: ComplianceInput, output: ComplianceOutput) -> AuditSpec:
        return AuditSpec(
            event_type=AuditEventType.COMPLIANCE_SCREENED,
            hashed={"policy_hash": self.policy.hash, "result": output},
            metadata={
                "decision": output.decision,
                "hard_stop_code": output.hard_stop_code,
                "flags": ",".join(sorted({f.code for f in output.flags})) or None,
                "policy_version": output.policy_version,
                "policy_hash": self.policy.hash,
            },
        )

    def span_attributes(self, output: ComplianceOutput) -> dict:
        return {"gallio.compliance.decision": output.decision, "gallio.compliance.flags": len(output.flags)}
