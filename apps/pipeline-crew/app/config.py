"""Runtime settings, read once from the environment.

Every value has a local-dev default so the service starts with no .env, but
secrets (internal token, pseudonym key) must be overridden outside local dev.
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


def _bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, str(default)))
    except ValueError:
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except ValueError:
        return default


_APP_DIR = Path(__file__).resolve().parent


@dataclass(frozen=True)
class Settings:
    service_name: str = field(default_factory=lambda: os.getenv("OTEL_SERVICE_NAME", "pipeline-crew"))
    environment: str = field(default_factory=lambda: os.getenv("DEPLOYMENT_ENV", "local"))

    # Upstream services
    platform_core_url: str = field(default_factory=lambda: os.getenv("PLATFORM_CORE_URL", "http://localhost:3000"))
    connector_stub_url: str = field(default_factory=lambda: os.getenv("CONNECTOR_STUB_BASE_URL", "http://localhost:8080"))
    ai_core_url: str = field(default_factory=lambda: os.getenv("AI_CORE_URL", "http://localhost:8000"))

    # Service-to-service auth (platform-core <-> pipeline-crew)
    internal_token: str = field(default_factory=lambda: os.getenv("PIPELINE_INTERNAL_TOKEN", "change-me-pipeline-internal-local-only"))

    # Timeouts / retries (Orchestrator policy)
    source_timeout_s: float = field(default_factory=lambda: _float("PIPELINE_SOURCE_TIMEOUT_MS", 3000) / 1000)
    source_max_retries: int = field(default_factory=lambda: _int("PIPELINE_SOURCE_MAX_RETRIES", 1))
    ai_core_timeout_s: float = field(default_factory=lambda: _float("PIPELINE_AI_CORE_TIMEOUT_MS", 12000) / 1000)
    ai_core_max_retries: int = field(default_factory=lambda: _int("PIPELINE_AI_CORE_MAX_RETRIES", 1))
    platform_timeout_s: float = field(default_factory=lambda: _float("PIPELINE_PLATFORM_TIMEOUT_MS", 3000) / 1000)
    retry_backoff_s: float = field(default_factory=lambda: _float("PIPELINE_RETRY_BACKOFF_MS", 200) / 1000)

    # Data quality: below this score the Orchestrator routes to manual review
    dq_manual_review_threshold: float = field(default_factory=lambda: _float("PIPELINE_DQ_REVIEW_THRESHOLD", 0.6))

    # Compliance policy file (sanctions list, policy limits, velocity rules)
    compliance_policy_path: Path = field(
        default_factory=lambda: Path(os.getenv("COMPLIANCE_POLICY_PATH", str(_APP_DIR / "policy" / "compliance_policy.json")))
    )

    # Audit store. Empty DSN -> in-memory hash chain (tests / no-DB dev).
    audit_db_dsn: str = field(default_factory=lambda: os.getenv("AUDIT_DB_DSN", ""))
    # HMAC key used to pseudonymise customer ids before they are hashed into audit rows.
    audit_pseudonym_key: str = field(default_factory=lambda: os.getenv("AUDIT_PSEUDONYM_KEY", "change-me-audit-pseudonym-local-only"))
    # Fail closed: if an audit row cannot be written, the application fails
    # rather than producing a decision with no audit trail.
    audit_fail_closed: bool = field(default_factory=lambda: _bool("AUDIT_FAIL_CLOSED", True))

    # Blockchain ledger (SPEC section 3)
    #   off   - hash chain only (no chain node needed)
    #   batch - async Merkle anchoring by the anchor worker (default when enabled)
    #   sync  - one record() per event in the request path (overhead experiment only)
    ledger_mode: str = field(default_factory=lambda: os.getenv("LEDGER_MODE", "off").strip().lower())
    ledger_rpc_url: str = field(default_factory=lambda: os.getenv("LEDGER_RPC_URL", "http://localhost:8545"))
    ledger_contract_address: str = field(default_factory=lambda: os.getenv("LEDGER_CONTRACT_ADDRESS", ""))
    # JSON written by contracts/script/Deploy.s.sol ({"address": ...}); read lazily.
    ledger_deployment_file: str = field(default_factory=lambda: os.getenv("LEDGER_DEPLOYMENT_FILE", ""))
    ledger_recorder_key: str = field(default_factory=lambda: os.getenv("LEDGER_RECORDER_KEY", ""), repr=False)
    # AUDITOR identity: signs raiseTamperAlert (separate from the RECORDER key, SPEC 7).
    ledger_auditor_key: str = field(default_factory=lambda: os.getenv("LEDGER_AUDITOR_KEY", ""), repr=False)
    # Background re-check of every anchored batch; 0 disables (verify calls still alert).
    ledger_tamper_scan_interval_s: float = field(default_factory=lambda: _float("LEDGER_TAMPER_SCAN_INTERVAL_S", 300))
    ledger_batch_size: int = field(default_factory=lambda: _int("LEDGER_BATCH_SIZE", 50))
    ledger_max_wait_s: float = field(default_factory=lambda: _float("LEDGER_BATCH_INTERVAL_S", 30))
    ledger_poll_s: float = field(default_factory=lambda: _float("LEDGER_POLL_S", 2))
    ledger_tx_timeout_s: float = field(default_factory=lambda: _float("LEDGER_TX_TIMEOUT_S", 30))

    # Register AI Core model versions as MODEL_REGISTERED audit events on startup.
    model_registry_sync: bool = field(default_factory=lambda: _bool("MODEL_REGISTRY_SYNC", True))

    # Idempotency cache for (application_id, step) results
    idempotency_ttl_s: int = field(default_factory=lambda: _int("PIPELINE_IDEMPOTENCY_TTL_SECONDS", 3600))

    # Observability
    log_level: str = field(default_factory=lambda: os.getenv("LOG_LEVEL", "INFO"))
    log_format: str = field(default_factory=lambda: os.getenv("LOG_FORMAT", "json"))
    otel_enabled: bool = field(default_factory=lambda: not _bool("OTEL_SDK_DISABLED", False))

    # Use-case config shared with platform-core / ai-core
    use_case_config_path: Path = field(
        default_factory=lambda: Path(
            os.getenv(
                "USE_CASE_CONFIG_PATH",
                str(_APP_DIR.parent.parent.parent / "packages" / "use-case-config" / "use_case_config.json"),
            )
        )
    )


settings = Settings()
