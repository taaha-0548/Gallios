"""Typed contracts between pipeline agents (SPEC 4.4: no free-form dicts between agents).

Provider ``features`` stay a mapping because each domain has its own shape (they
are documented in docs/PAYLOADS_BY_USE_CASE.md and consumed verbatim by AI Core),
but every envelope that moves between agents is a model.
"""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

UseCase = Literal["bnpl", "car_loan", "home_loan", "sme_lending"]
Domain = Literal["ecommerce", "utility", "telco", "investment", "banking", "wallet", "bureau", "fbr"]


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------------------
# Pipeline steps / statuses
# ---------------------------------------------------------------------------


class Step(str, Enum):
    CONSENT = "consent"
    AGGREGATION = "aggregation"
    VALIDATION = "validation"
    COMPLIANCE = "compliance"
    FEATURES = "features"
    ROUTING = "routing"
    AUDIT = "audit"
    NOTIFY = "notify"


class StepStatus(str, Enum):
    STARTED = "started"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    SKIPPED = "skipped"
    RETRYING = "retrying"


class PipelineStatus(str, Enum):
    RUNNING = "running"
    COMPLETED = "completed"
    MANUAL_REVIEW = "manual_review"  # scored, but a human must confirm the decision
    HALTED = "halted"  # hard stop (no consent, sanctions hit, policy breach) - AI Core never called
    FAILED = "failed"  # infrastructure failure after retries


# ---------------------------------------------------------------------------
# Inbound application request (from platform-core gateway)
# ---------------------------------------------------------------------------


class DataHolderConnection(BaseModel):
    domain: Domain
    institutionId: str = Field(min_length=1, max_length=64)


class ConsentRef(BaseModel):
    consentId: str = Field(min_length=1, max_length=128)
    institutionId: str = Field(min_length=1, max_length=64)


class LoanContext(BaseModel):
    requestedAmountPKR: float = Field(ge=0)
    declaredMonthlyIncomePKR: float = Field(ge=0)
    requestedTenureMonths: int = Field(ge=1, le=480)


class _Passthrough(BaseModel):
    """Chapter-12 application-time data: forwarded to AI Core verbatim."""

    model_config = ConfigDict(extra="allow")


class VehicleDetails(_Passthrough):
    vehiclePrice: float = Field(ge=0)
    downPaymentAmount: float = Field(ge=0)


class PropertyDetails(_Passthrough):
    propertyValue: float = Field(ge=0)


class ApplicantFinancials(_Passthrough):
    totalRevenue: float
    netProfit: float


class ApplicationData(BaseModel):
    loanContext: Optional[LoanContext] = None
    applicantFinancials: Optional[ApplicantFinancials] = None
    vehicleDetails: Optional[VehicleDetails] = None
    propertyDetails: Optional[PropertyDetails] = None


class ApplicationRequest(BaseModel):
    """Payload of ``POST /internal/pipeline/run``.

    ``application_id`` is the platform correlation id (UUID). It keys idempotency,
    audit rows and - when no upstream trace exists - the OTel trace id.
    """

    application_id: str = Field(pattern=r"^[0-9a-fA-F-]{32,36}$")
    use_case: UseCase
    customer_id: str = Field(min_length=1, max_length=64)
    connections: list[DataHolderConnection] = Field(min_length=1)
    consents: list[ConsentRef] = Field(default_factory=list)
    application_data: ApplicationData = Field(default_factory=ApplicationData)


# ---------------------------------------------------------------------------
# Consent Agent
# ---------------------------------------------------------------------------


class ConsentInput(BaseModel):
    application_id: str
    customer_id: str
    connections: list[DataHolderConnection]
    consents: list[ConsentRef]


class ConsentOutput(BaseModel):
    granted: bool
    # institutionId -> short-lived AccessReceipt JWT. Secret: never logged,
    # never hashed raw into audit rows (repr=False keeps it out of tracebacks).
    receipts: dict[str, str] = Field(default_factory=dict, repr=False, exclude=True)
    receipt_hashes: dict[str, str] = Field(default_factory=dict)
    rejection_code: Optional[str] = None
    rejection_message: Optional[str] = None


# ---------------------------------------------------------------------------
# Aggregation Agent
# ---------------------------------------------------------------------------


class HolderStatus(BaseModel):
    accountMatch: bool
    sharingAllowed: bool
    denialReason: Optional[str] = None


class NormalizedFragment(BaseModel):
    model_config = ConfigDict(extra="allow")

    schemaVersion: int = 1
    domain: Domain
    institutionId: str
    fetchedAt: Optional[str] = None
    holderStatus: HolderStatus
    features: dict[str, Any] = Field(default_factory=dict)


SourceStatus = Literal["ok", "degraded", "timeout", "error"]


class SourceFetchResult(BaseModel):
    domain: Domain
    institution_id: str
    status: SourceStatus
    http_status: Optional[int] = None
    attempts: int = 1
    latency_ms: float = 0.0
    payload_hash: Optional[str] = None
    fragment: Optional[NormalizedFragment] = None


class AggregationInput(BaseModel):
    application_id: str
    use_case: UseCase
    customer_id: str
    connections: list[DataHolderConnection]
    receipts: dict[str, str] = Field(default_factory=dict, repr=False, exclude=True)


class AggregationOutput(BaseModel):
    sources: list[SourceFetchResult]

    @property
    def failed_sources(self) -> list[SourceFetchResult]:
        return [s for s in self.sources if s.status != "ok"]


# ---------------------------------------------------------------------------
# Validation Agent
# ---------------------------------------------------------------------------


class DataQualityIssue(BaseModel):
    code: str
    domain: Optional[str] = None
    institution_id: Optional[str] = None
    detail: str
    severity: Literal["info", "warning", "error"] = "warning"


class DataQualityReport(BaseModel):
    score: float = Field(ge=0.0, le=1.0)
    required_domains: list[str]
    present_domains: list[str]
    missing_domains: list[str]
    duplicate_sources: list[str] = Field(default_factory=list)
    normalized_values: int = 0
    issues: list[DataQualityIssue] = Field(default_factory=list)


class DomainInstitutionEntry(BaseModel):
    institutionId: str
    holderStatus: HolderStatus
    features: dict[str, Any]


class DomainAggregate(BaseModel):
    institutions: list[DomainInstitutionEntry]
    rollup: Optional[dict[str, Any]] = None


class SubjectContext(BaseModel):
    customerId: str
    subjectType: Literal["individual", "business"]


class AggregatedData(BaseModel):
    """Payload D: same envelope platform-core's AggregationService produces and AI Core consumes."""

    model_config = ConfigDict(extra="allow")

    schemaVersion: int = 1
    correlationId: str
    useCase: UseCase
    fetchedAt: str
    subjectContext: SubjectContext
    degraded_domains: list[str] = Field(default_factory=list)
    loanContext: Optional[LoanContext] = None
    applicantFinancials: Optional[ApplicantFinancials] = None
    vehicleDetails: Optional[VehicleDetails] = None
    propertyDetails: Optional[PropertyDetails] = None

    def domain(self, name: str) -> Optional[DomainAggregate]:
        raw = (self.model_extra or {}).get(name)
        if raw is None:
            return None
        return raw if isinstance(raw, DomainAggregate) else DomainAggregate.model_validate(raw)

    def to_ai_core_payload(self) -> dict[str, Any]:
        # Drop absent Chapter-12 blocks at the top level only; nested nulls such
        # as holderStatus.denialReason are part of the contract and stay.
        return {k: v for k, v in self.model_dump(mode="json").items() if v is not None}


class ValidationInput(BaseModel):
    application_id: str
    use_case: UseCase
    customer_id: str
    application_data: ApplicationData
    sources: list[SourceFetchResult]


class ValidationOutput(BaseModel):
    aggregated_data: AggregatedData
    dq_report: DataQualityReport
    aggregated_hash: str


# ---------------------------------------------------------------------------
# Compliance / Risk Screening Agent
# ---------------------------------------------------------------------------


class ComplianceFlag(BaseModel):
    code: str
    category: Literal["sanctions", "aml", "velocity", "policy", "data_quality"]
    severity: Literal["info", "review", "hard_stop"]
    detail: str


class ComplianceInput(BaseModel):
    application_id: str
    use_case: UseCase
    customer_id: str
    application_data: ApplicationData
    aggregated_data: AggregatedData
    dq_report: DataQualityReport


class ComplianceOutput(BaseModel):
    decision: Literal["clear", "review", "hard_stop"]
    flags: list[ComplianceFlag] = Field(default_factory=list)
    hard_stop_code: Optional[str] = None
    policy_version: str


# ---------------------------------------------------------------------------
# Feature Agent
# ---------------------------------------------------------------------------


class FeatureVector(BaseModel):
    """Platform-side affordability features (schema ``FEATURE_SCHEMA_VERSION``).

    These do not replace AI Core's own model features; they are the platform's
    auditable view of the applicant used for screening, monitoring and drift.
    """

    monthly_income: float
    declared_income: float
    bank_income_estimate: float
    monthly_debt_service: float
    requested_emi: float
    dti: float
    dbr_with_new_emi: float
    credit_utilization: Optional[float] = None
    # (inflow - outflow) / inflow across bank + wallet accounts
    net_cash_flow_ratio: Optional[float] = None
    # Coefficient of variation of monthly inflows; only when holders send a series
    cash_flow_volatility: Optional[float] = None
    income_stability: Optional[float] = None
    savings_buffer_months: Optional[float] = None
    loan_to_value: Optional[float] = None
    wallet_p2p_share: Optional[float] = None
    bureau_delinquencies_30d: Optional[int] = None
    bureau_delinquencies_90d: Optional[int] = None
    telco_tenure_months: Optional[int] = None
    available_domains: int = 0


class FeatureInput(BaseModel):
    application_id: str
    use_case: UseCase
    aggregated_data: AggregatedData


class FeatureOutput(BaseModel):
    schema_version: str
    features: FeatureVector
    feature_hash: str


# ---------------------------------------------------------------------------
# Routing Agent (-> AI Core LangGraph)
# ---------------------------------------------------------------------------


class RoutingInput(BaseModel):
    application_id: str
    use_case: UseCase
    aggregated_data: AggregatedData


class ScoreResult(BaseModel):
    """AI Core ``/internal/score`` response (unchanged boundary)."""

    riskAssessment: dict[str, Any]
    explanation: str
    reason: str


class RoutingOutput(BaseModel):
    product: UseCase
    model_variant: str
    ai_core_endpoint: str
    attempts: int
    latency_ms: float
    score: ScoreResult
    score_hash: str
    explanation_hash: str


# ---------------------------------------------------------------------------
# Audit Agent
# ---------------------------------------------------------------------------


class AuditEventType(str, Enum):
    APPLICATION_RECEIVED = "APPLICATION_RECEIVED"
    CONSENT_VERIFIED = "CONSENT_VERIFIED"
    CONSENT_REJECTED = "CONSENT_REJECTED"
    DATA_FETCHED = "DATA_FETCHED"
    DATA_VALIDATED = "DATA_VALIDATED"
    COMPLIANCE_SCREENED = "COMPLIANCE_SCREENED"
    FEATURES_BUILT = "FEATURES_BUILT"
    SCORE_ISSUED = "SCORE_ISSUED"
    PIPELINE_HALTED = "PIPELINE_HALTED"
    PIPELINE_FAILED = "PIPELINE_FAILED"
    # appended last: on-chain event type codes are enum indices and must stay stable
    MODEL_REGISTERED = "MODEL_REGISTERED"
    FL_MODEL_PUBLISHED = "FL_MODEL_PUBLISHED"


class AuditEvent(BaseModel):
    """One audit row. Only ids, hashes, enums and non-PII metadata - never raw payloads."""

    application_id: str
    trace_id: Optional[str] = None
    step: str
    event_type: AuditEventType
    subject_pseudonym: str
    payload_hash: str
    metadata: dict[str, str | int | float | bool | None] = Field(default_factory=dict)
    occurred_at: datetime = Field(default_factory=utcnow)


class AuditReceipt(BaseModel):
    event_id: str
    sequence: int
    prev_hash: str
    row_hash: str
    # Filled when the ledger anchoring phase (SPEC section 3) is enabled.
    anchor_tx: Optional[str] = None


# ---------------------------------------------------------------------------
# Notification Agent
# ---------------------------------------------------------------------------


class PipelineEvent(BaseModel):
    application_id: str
    trace_id: Optional[str] = None
    step: str
    status: str
    at: datetime = Field(default_factory=utcnow)
    latency_ms: Optional[float] = None
    detail: Optional[str] = None


# ---------------------------------------------------------------------------
# Pipeline result (returned to platform-core)
# ---------------------------------------------------------------------------


class StepRecord(BaseModel):
    step: Step
    status: StepStatus
    attempts: int = 1
    latency_ms: float = 0.0
    error: Optional[str] = None
    audit_row_hash: Optional[str] = None


class PipelineResult(BaseModel):
    application_id: str
    trace_id: Optional[str]
    status: PipelineStatus
    use_case: UseCase
    riskAssessment: Optional[dict[str, Any]] = None
    explanation: Optional[str] = None
    reason: Optional[str] = None
    halt_code: Optional[str] = None
    halt_message: Optional[str] = None
    manual_review_reasons: list[str] = Field(default_factory=list)
    data_quality_score: Optional[float] = None
    compliance_flags: list[ComplianceFlag] = Field(default_factory=list)
    feature_schema_version: Optional[str] = None
    steps: list[StepRecord] = Field(default_factory=list)
    audit_head_hash: Optional[str] = None
    duration_ms: float = 0.0
