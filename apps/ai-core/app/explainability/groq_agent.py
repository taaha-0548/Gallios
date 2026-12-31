import os
from typing import Dict, Any, Optional
from groq import Groq
from langfuse import get_client

# llama-3.3-70b-versatile was retired from Groq's catalog; openai/gpt-oss-120b is its
# closest current replacement (general-purpose flagship chat model). It's a reasoning
# model — it spends some of max_tokens on a hidden reasoning pass before the visible
# answer, so max_tokens below is sized with headroom for that, not just the answer text.
MODEL = "openai/gpt-oss-120b"


def generate_explanation(
    hybrid_score: Dict[str, Any],
    flags: list,
    trace_id: Optional[str] = None,
    use_case: Optional[str] = None,
) -> str:
    """
    Call Groq to produce a natural-language explanation of the credit decision.

    Creates a Langfuse GENERATION observation so the Groq call appears in the
    trace tree with model name, token counts, input/output, and cost — nested
    under the LangGraph explainability node.

    trace_id must be a 32-char lowercase hex string (UUID with hyphens stripped).
    If None or invalid the observation is still created on a standalone trace.
    """
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        return "Explanation skipped: GROQ_API_KEY not configured."

    system_prompt = (
        "You are an AI explainability agent for a credit risk scoring platform. "
        "Your job is to provide a concise, natural language explanation of the credit decision "
        "based strictly on the provided score metrics and flags. "
        "Do not invent any PII or transaction details. "
        "Keep the explanation under 3 sentences."
    )
    user_message = (
        f"Risk assessment: {hybrid_score}\n"
        f"Flags raised: {flags}\n"
        f"Debt burden ratio: {hybrid_score.get('debtBurdenRatio')}\n"
        "Provide a clear explanation for this assessment."
    )
    messages = [
        {"role": "system", "content": system_prompt},
        {"role": "user",   "content": user_message},
    ]

    langfuse       = get_client()
    trace_context  = {"trace_id": trace_id} if trace_id else None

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
            "use_case":     use_case,
            "risk_segment": hybrid_score.get("riskSegment"),
            "flags":        flags,
        },
        model_parameters={"temperature": 0.3, "max_tokens": 400},
    ) as generation:
        try:
            client   = Groq(api_key=api_key)
            response = client.chat.completions.create(
                model=MODEL,
                messages=messages,
                temperature=0.3,
                max_tokens=400,
            )
            explanation = response.choices[0].message.content or "Explanation unavailable: the model returned no text."
            usage       = response.usage

            # update() records output + token counts while still inside the span
            generation.update(
                output=explanation,
                usage_details={
                    "input":  usage.prompt_tokens,
                    "output": usage.completion_tokens,
                    "total":  usage.total_tokens,
                },
            )
            return explanation

        except Exception as e:
            generation.update(
                level="ERROR",
                status_message=str(e),
            )
            return f"Failed to generate explanation: {str(e)}"
