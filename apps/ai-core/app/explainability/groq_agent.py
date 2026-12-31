import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Optional

from groq import Groq
from langfuse import get_client

# llama-3.3-70b-versatile was retired from Groq's catalog; openai/gpt-oss-120b is its
# closest current replacement (general-purpose flagship chat model). It's a reasoning
# model — it spends part of max_tokens on a hidden reasoning pass before the visible
# answer, so max_tokens below is sized with headroom for that, not just the answer text.
MODEL = "openai/gpt-oss-120b"
MAX_TOKENS = 1200
TEMPERATURE = 0.2

# Returned instead of the provider's error text: the API response and the portal must never show a provider error.
# observability.classify_explanation counts outcomes by these prefixes.
SKIPPED = "Explanation skipped: GROQ_API_KEY not configured."
FAILED = "Failed to generate explanation. The decision, score and reasons shown are unaffected."

PRODUCTS = {"bnpl": "buy-now-pay-later (BNPL) purchase", "car_loan": "car loan", "home_loan": "home loan",
            "sme_lending": "small-business (SME) loan"}

# Why the rules scorecard, not the model, produced the result (engine.py engineNote prefixes), in plain words.
ENGINE_NOTES = {
    "hard_stop": "a lending rule was breached, so the application was declined by policy",
    "segments_conflict": "the model and the rules scorecard disagreed strongly, so the rules scorecard decided",
    "input_outside_training_range": "some of the applicant's figures were outside the range the model was trained on, so the rules scorecard decided",
    "ml_error": "the model could not score this application, so the rules scorecard decided",
}

SYSTEM_PROMPT = """You write the explanation of a credit decision for Gallios, a credit-scoring platform used by Pakistani lenders. A loan officer reads it, and it may be shown to the applicant.

The decision has already been made. You only explain it. You receive a JSON object with the decision, the score, the main factors and the flags, each flag already in plain words.

Rules:
1. Use only the facts in the JSON. Never invent a reason, number, amount, account, transaction or personal detail.
2. Never contradict the outcome, score, probability or limit, and never suggest the decision could be different. Do not promise approval or give financial advice.
3. Name who decided, from "decided_by": the credit model, the rules scorecard, or a lending rule (policy). Do not say "the AI decided" when the rules decided.
4. Give the two or three most important reasons, taken from "main_factors" and from flags whose severity is "hard_stop" or "warning". Mention "info" flags only as supporting points.
5. If the outcome is a decline or a referral, end with one sentence on what the applicant could change, but only for factors within the applicant's control (for example debt burden, late payments, use of credit lines, or a missing document). If nothing in the JSON is within their control, leave this out.
6. Never mention or infer gender, religion, ethnicity, caste, marital status, disability, or the applicant's home province or city as a reason.
7. Write for a non-specialist: plain English, no jargon, no internal field names, no code names such as "high_dti". Say "probability of default" or "risk", not "PD". Amounts are in PKR.
8. Format: plain text only, no markdown, no bullet points, no headings. At most 4 short sentences (under 90 words)."""


@lru_cache(maxsize=1)
def flag_labels() -> Dict[str, Any]:
    """Plain-language meanings of flag, reason and segment codes, mirrored from the portal (labels.ts)."""
    here = Path(__file__).resolve()
    candidates = [Path("/packages/use-case-config/flag_labels.json")] + \
                 [p / "packages" / "use-case-config" / "flag_labels.json" for p in here.parents]
    for path in candidates:
        if path.exists():
            return json.loads(path.read_text(encoding="utf8"))
    return {"flags": {}, "reasons": {}, "segments": {}}


def _humanize(code: str) -> str:
    return code.replace("_", " ").strip().capitalize()


def build_context(hybrid_score: Dict[str, Any], flags: list, use_case: Optional[str] = None) -> Dict[str, Any]:
    """The facts the language model may use, in plain words. Internal diagnostics are left out on purpose."""
    labels = flag_labels()
    segment = str(hybrid_score.get("riskSegment", ""))
    engine = str(hybrid_score.get("scoringEngine", ""))
    note = str(hybrid_score.get("engineNote", ""))
    if note.startswith("hard_stop") or segment == "declined":
        decided_by = "a lending rule (policy decline)"
    elif engine.startswith("rules"):
        decided_by = "the rules scorecard"
    else:
        decided_by = "the credit model"
    why_rules = next((text for key, text in ENGINE_NOTES.items() if note.startswith(key)), None)

    score = hybrid_score.get("smeCreditScore", hybrid_score.get("creditScore"))
    pd_ = hybrid_score.get("defaultProbability")
    dbr = hybrid_score.get("debtBurdenRatio")
    limit = hybrid_score.get("recommendedCreditLimit")
    flag_items = []
    for code in flags or []:
        if not isinstance(code, str):
            continue
        meta = labels.get("flags", {}).get(code)
        flag_items.append({"meaning": meta["label"] + ". " + meta["explanation"], "severity": meta["severity"]} if meta
                          else {"meaning": _humanize(code), "severity": "info"})

    ctx = {
        "product": PRODUCTS.get(use_case or "", use_case or "credit"),
        "outcome": labels.get("segments", {}).get(segment, _humanize(segment)),
        "risk_level": {"low_risk": "low", "medium_risk": "medium", "high_risk": "high", "declined": "declined"}.get(segment, segment),
        "decided_by": decided_by,
        "credit_score_300_to_900": score,
        "probability_of_default_percent": round(100 * float(pd_), 1) if isinstance(pd_, (int, float)) else None,
        "debt_burden_percent_of_income": round(100 * float(dbr), 1) if isinstance(dbr, (int, float)) else None,
        "recommended_limit_pkr": limit,
        "main_factors": [f for f in hybrid_score.get("explainableDecisionFactors", []) if isinstance(f, str)][:6],
        "flags": flag_items,
    }
    if why_rules:
        ctx["why_rules_decided"] = why_rules
    return {k: v for k, v in ctx.items() if v not in (None, [], "")}


def generate_explanation(
    hybrid_score: Dict[str, Any],
    flags: list,
    trace_id: Optional[str] = None,
    use_case: Optional[str] = None,
) -> str:
    """
    Call Groq to produce a natural-language explanation of the credit decision.

    The model sees only build_context(): the decision, score, main factors and flags in plain words (no internal
    diagnostics, no raw payload). Creates a Langfuse GENERATION observation so the call appears in the trace tree
    with model name, token counts, input/output and cost, nested under the LangGraph explainability node.

    trace_id must be a 32-char lowercase hex string (UUID with hyphens stripped).
    If None or invalid the observation is still created on a standalone trace.
    """
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return SKIPPED

    context = build_context(hybrid_score, flags, use_case)
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": "Explain this credit decision.\n" + json.dumps(context, ensure_ascii=False, indent=1)},
    ]

    langfuse = get_client()
    trace_context = {"trace_id": trace_id} if trace_id else None

    # start_as_current_observation is the correct v4 context-manager API.
    # as_type="generation" marks it as an LLM call in the Langfuse UI so
    # model name, tokens, and cost are tracked automatically.
    with langfuse.start_as_current_observation(
        name="groq-credit-explanation",
        as_type="generation",
        model=MODEL,
        input=messages,
        trace_context=trace_context,
        metadata={
            "use_case": use_case,
            "risk_segment": hybrid_score.get("riskSegment"),
            "scoring_engine": hybrid_score.get("scoringEngine"),
            "flags": flags,
        },
        model_parameters={"temperature": TEMPERATURE, "max_tokens": MAX_TOKENS},
    ) as generation:
        try:
            client = Groq(api_key=api_key)
            response = client.chat.completions.create(
                model=MODEL,
                messages=messages,
                temperature=TEMPERATURE,
                max_tokens=MAX_TOKENS,
            )
            explanation = (response.choices[0].message.content or "").strip()
            usage = response.usage
            generation.update(
                output=explanation,
                usage_details={"input": usage.prompt_tokens, "output": usage.completion_tokens, "total": usage.total_tokens},
            )
            if not explanation:            # the reasoning pass used up the budget: count it as a failure, show no blank
                generation.update(level="WARNING", status_message="empty completion")
                return FAILED
            return explanation

        except Exception as e:
            # The provider's message stays in the trace only; the response carries the fixed FAILED text.
            generation.update(level="ERROR", status_message=f"{type(e).__name__}: {e}")
            return FAILED
