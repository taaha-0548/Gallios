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
from app.observability import REGISTRY, configure_logging, init_tracing, instrument_app

configure_logging()
init_tracing()

from fastapi import FastAPI, HTTPException
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from pydantic import BaseModel, Field
from typing import Dict, Any

from app.orchestrator.graph import run_scoring_graph

app = FastAPI(title="Gallios AI Core")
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
        raise HTTPException(status_code=504, detail="AI Core scoring timed out")
    except Exception:
        raise HTTPException(status_code=500, detail="AI Core scoring failed")


@app.get("/health")
def health_check():
    return {"status": "ok"}


@app.get("/metrics", include_in_schema=False)
def metrics():
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)
