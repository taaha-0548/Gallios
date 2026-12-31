from pathlib import Path
from dotenv import load_dotenv

# Load .env.local from repo root first — must happen before any other import
# that reads os.getenv() (groq agent, langfuse handler, etc.)
_repo_root = Path(__file__).resolve().parent.parent.parent.parent
for _env_file in [_repo_root / ".env.local", _repo_root / ".env"]:
    if _env_file.exists():
        load_dotenv(_env_file, override=False)
        break

# Observability before the graph import: Langfuse (OTel-based) must find our
# TracerProvider so its LLM spans share the application's trace id.
import logging
import os

# No Langfuse keys -> turn Langfuse tracing off instead of exporting (and failing with 401) on every request.
if not (os.getenv("LANGFUSE_PUBLIC_KEY") and os.getenv("LANGFUSE_SECRET_KEY")):
    os.environ.setdefault("LANGFUSE_TRACING_ENABLED", "false")

from app.observability import REGISTRY, configure_logging, init_tracing, instrument_app

configure_logging()
init_tracing()

import asyncio
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel, Field
from typing import Dict, Any

from app.orchestrator.graph import run_scoring_graph

log = logging.getLogger("ai_core.api")



def _warm_up() -> None:
    """Pay the cold-start cost before taking traffic: heavy imports (shap pulls in numba/xgboost)
    and unpickling + integrity-checking every model. Without this the first scoring request
    after a deploy took ~14 s and blew platform-core's 15 s gateway deadline."""
    import time

    started = time.perf_counter()
    try:
        import shap  # noqa: F401  (imported lazily in inference otherwise)
    except Exception:  # pragma: no cover - optional at runtime
        log.warning("warmup_shap_unavailable")
    from app.ml.inference import MODEL_MAPPING, load_model_bundle

    for use_case in MODEL_MAPPING:
        try:
            load_model_bundle(use_case)
        except Exception as exc:  # integrity failure or missing file: logged, product stays unavailable
            log.error("warmup_model_failed", extra={"use_case": use_case, "error_type": type(exc).__name__})
    log.info("warmup_complete", extra={"latency_ms": round((time.perf_counter() - started) * 1000, 1)})


@asynccontextmanager
async def _lifespan(_: FastAPI):
    if os.getenv("AI_CORE_WARMUP", "true").lower() != "false":
        await asyncio.get_running_loop().run_in_executor(None, _warm_up)
    yield


app = FastAPI(title="Gallios AI Core", lifespan=_lifespan)
instrument_app(app)


class ScoreRequest(BaseModel):
    correlationId: str = Field(description="Distributed tracing ID — matches platform-core correlationId")
    use_case: str = Field(description="One of: bnpl, car_loan, home_loan, sme_lending")
    aggregatedData: Dict[str, Any] = Field(
        description=(
            "AggregatedData envelope (Payload D) forwarded verbatim from platform-core — "
            "includes subjectContext, degraded_domains, per-domain aggregates, and optional "
            "loanContext / applicantFinancials / vehicleDetails / propertyDetails."
        )
    )


class ScoreResponse(BaseModel):
    riskAssessment: Dict[str, Any] = Field(
        description=(
            "Hybrid score output — varies by use case (creditScore / smeCreditScore, "
            "riskSegment, debtBurdenRatio, recommendedCreditLimit, flags, _components)."
        )
    )
    explanation: str = Field(description="Natural-language explanation of the credit decision")
    reason: str = Field(description="Reason category — e.g. model_assessment or a hard-stop code")


@app.post("/internal/score", response_model=ScoreResponse)
async def score_endpoint(request: ScoreRequest):
    try:
        result = await run_scoring_graph(
            correlation_id=request.correlationId,
            use_case=request.use_case,
            aggregated_data=request.aggregatedData,
        )
        return ScoreResponse(
            riskAssessment=result.get("hybrid_score", {}),
            explanation=result.get("explanation", ""),
            reason=result.get("reason", "model_assessment"),
        )
    except TimeoutError:
        log.warning("score_timeout", extra={"use_case": request.use_case, "application_id": request.correlationId})
        raise HTTPException(status_code=504, detail="AI Core scoring timed out")
    except Exception:
        # Type + location only; never the payload. The span also records the exception.
        log.exception("score_failed", extra={"use_case": request.use_case, "application_id": request.correlationId})
        raise HTTPException(status_code=500, detail="AI Core scoring failed")


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/models")
def models():
    """Model registry (SPEC 6.1 "Model registry view"): registered hashes + live on-disk check."""
    from app.ml.registry import registry_view

    return registry_view()


@app.get("/federated")
def federated():
    """Federated models (docs/FEDERATED_LEARNING_IMPLEMENTATION.md): round-log Merkle roots + live on-disk check."""
    from app.federated.registry import federated_view

    return federated_view()


@app.get("/metrics", include_in_schema=False)
def metrics():
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)
