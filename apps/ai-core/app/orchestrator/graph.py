from typing import TypedDict, Optional, Dict, Any
from langgraph.graph import StateGraph, START, END
import asyncio
import re
from langfuse.langchain import CallbackHandler
from langfuse import propagate_attributes

from app.scoring.bnpl_agent import run_bnpl_scoring
from app.scoring.car_loan_agent import run_car_loan_scoring
from app.scoring.home_loan_agent import run_home_loan_scoring
from app.scoring.sme_lending_agent import run_sme_lending_scoring
from app.explainability.groq_agent import generate_explanation


class GraphState(TypedDict):
    correlation_id: str
    use_case: str
    aggregated_data: Dict[str, Any]
    hybrid_score: Optional[Dict[str, Any]]
    reason: Optional[str]
    explanation: Optional[str]


# ---------------------------------------------------------------------------
# Scoring nodes
# ---------------------------------------------------------------------------

async def bnpl_node(state: GraphState):
    result = run_bnpl_scoring(state["aggregated_data"])
    return {"hybrid_score": result["hybrid_score"], "reason": result["reason"]}


async def car_loan_node(state: GraphState):
    result = run_car_loan_scoring(state["aggregated_data"])
    return {"hybrid_score": result["hybrid_score"], "reason": result["reason"]}


async def home_loan_node(state: GraphState):
    result = run_home_loan_scoring(state["aggregated_data"])
    return {"hybrid_score": result["hybrid_score"], "reason": result["reason"]}


async def sme_lending_node(state: GraphState):
    result = run_sme_lending_scoring(state["aggregated_data"])
    return {"hybrid_score": result["hybrid_score"], "reason": result["reason"]}


# ---------------------------------------------------------------------------
# Explainability node — passes trace_id so the Groq call appears nested in
# the correct Langfuse trace as a GENERATION observation with token counts.
# ---------------------------------------------------------------------------

async def explainability_node(state: GraphState):
    score    = state.get("hybrid_score", {})
    flags    = score.get("flags", [])
    use_case = state.get("use_case")

    # Convert UUID correlation_id to 32-char lowercase hex (Langfuse v4 format).
    # Use re to validate it's actually hex before passing — avoids ValueError
    # inside the Langfuse client for non-UUID correlation IDs.
    raw_id   = state.get("correlation_id", "")
    trace_id = raw_id.replace("-", "").lower() if raw_id else None
    if trace_id and not re.fullmatch(r"[0-9a-f]{32}", trace_id):
        trace_id = None

    # generate_explanation calls the Groq SDK synchronously (blocking I/O).
    # Run it in a thread-pool executor so it does not block the event loop
    # while waiting on the network — other concurrent requests can proceed.
    explanation = await asyncio.get_event_loop().run_in_executor(
        None,
        lambda: generate_explanation(
            hybrid_score=score,
            flags=flags,
            trace_id=trace_id,
            use_case=use_case,
        ),
    )
    return {"explanation": explanation}


# ---------------------------------------------------------------------------
# Conditional router
# ---------------------------------------------------------------------------

def route_use_case(state: GraphState):
    return state["use_case"]


# ---------------------------------------------------------------------------
# Graph compilation (once at startup)
# ---------------------------------------------------------------------------

builder = StateGraph(GraphState)

builder.add_node("bnpl",        bnpl_node)
builder.add_node("car_loan",    car_loan_node)
builder.add_node("home_loan",   home_loan_node)
builder.add_node("sme_lending", sme_lending_node)
builder.add_node("explainability", explainability_node)

builder.add_conditional_edges(
    START,
    route_use_case,
    {
        "bnpl":        "bnpl",
        "car_loan":    "car_loan",
        "home_loan":   "home_loan",
        "sme_lending": "sme_lending",
    },
)

builder.add_edge("bnpl",        "explainability")
builder.add_edge("car_loan",    "explainability")
builder.add_edge("home_loan",   "explainability")
builder.add_edge("sme_lending", "explainability")
builder.add_edge("explainability", END)

graph = builder.compile()


# ---------------------------------------------------------------------------
# Entry point called by main.py
# ---------------------------------------------------------------------------

async def run_scoring_graph(
    correlation_id: str,
    use_case: str,
    aggregated_data: Dict[str, Any],
) -> GraphState:

    initial_state = {
        "correlation_id": correlation_id,
        "use_case":        use_case,
        "aggregated_data": aggregated_data,
        "hybrid_score":    None,
        "reason":          None,
        "explanation":     None,
    }

    # LangGraph callback handler — traces all node executions automatically.
    # correlation_id is used as session_id so all requests for a session group.
    langfuse_handler = CallbackHandler()

    # propagate_attributes sets trace_name, tags, and metadata visible in the
    # Langfuse Traces table without changing the graph code.
    with propagate_attributes(
        trace_name=f"credit-score-{use_case}",
        session_id=correlation_id,
        tags=["ai-core", use_case],
        metadata={"use_case": use_case, "correlation_id": correlation_id},
    ):
        # 8 s deadline per SRS §4.8
        return await asyncio.wait_for(
            graph.ainvoke(
                initial_state,
                config={
                    "callbacks": [langfuse_handler],
                    "run_name": f"score-{use_case}",
                },
            ),
            timeout=8.0,
        )
