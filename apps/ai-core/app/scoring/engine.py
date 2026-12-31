"""
Scoring engine: ML first, deterministic rules as the fallback
=============================================================
Every use case has two implementations of the same contract (a dict with "hybrid_score" and "reason"):

  app.scoring.ml.*     a trained model scores the application (app.ml.inference)
  app.scoring.rules.*  the original deterministic scorecards

SCORING_ENGINE picks the policy (read on every call, so it can be flipped without a rebuild):

  ml      (default)  the model scores; the rules take over, and say so, in any case below
  rules              the rules score; the model is not consulted
  shadow             the rules score and decide; the model's score is attached for comparison and logged

In "ml" mode the rules stay in charge of three things, because a model that is wrong in a quiet way is worse than one that fails:

  1. Hard stops. If the rules decline (DBR over the limit, delinquency, default, LTV ...) that decision stands.
  2. Inputs outside what the model was trained on. It would be extrapolating; its number would be confident and meaningless.
  3. Gross disagreement. If the model and the rules land two risk segments apart (low vs high), neither is trusted
     silently and the rules decide.

A failure of the model itself (missing file, bad payload, library error) also falls back. Whichever engine produced
the answer is recorded in the result (scoringEngine, modelVersion), and a fallback adds a flag so the portal shows it.
"""

import logging
import os
import re
from typing import Any, Dict

from app.ml.inference import check_input_ranges, load_model_bundle
from app.scoring.ml.bnpl_agent import run_bnpl_scoring as ml_bnpl
from app.scoring.ml.car_loan_agent import run_car_loan_scoring as ml_car_loan
from app.scoring.ml.home_loan_agent import run_home_loan_scoring as ml_home_loan
from app.scoring.ml.sme_lending_agent import run_sme_lending_scoring as ml_sme_lending
from app.scoring.rules.bnpl_agent import run_bnpl_scoring as rules_bnpl
from app.scoring.rules.car_loan_agent import run_car_loan_scoring as rules_car_loan
from app.scoring.rules.home_loan_agent import run_home_loan_scoring as rules_home_loan
from app.scoring.rules.sme_lending_agent import run_sme_lending_scoring as rules_sme_lending

log = logging.getLogger("gallios.scoring")

RULES = {"bnpl": rules_bnpl, "car_loan": rules_car_loan, "home_loan": rules_home_loan, "sme_lending": rules_sme_lending}
ML = {"bnpl": ml_bnpl, "car_loan": ml_car_loan, "home_loan": ml_home_loan, "sme_lending": ml_sme_lending}

RULES_VERSION = "rules-1"
SEGMENT_RANK = {"declined": -1, "high_risk": 0, "medium_risk": 1, "low_risk": 2}
CONFLICT_GAP = 2                       # low vs high risk
FLAG_CODE = re.compile(r"^[a-z0-9_]+$")


def mode() -> str:
    value = os.getenv("SCORING_ENGINE", "ml").strip().lower()
    return value if value in ("ml", "rules", "shadow") else "ml"


def _score(hybrid: Dict[str, Any]):
    return hybrid.get("smeCreditScore", hybrid.get("creditScore"))


def _segment(hybrid: Dict[str, Any]) -> str:
    return str(hybrid.get("riskSegment"))


def _tidy_ml(result: Dict[str, Any]) -> Dict[str, Any]:
    """The portal maps flags by code. Sentences the model wrote belong in the explanation factors, not in the flags."""
    hybrid = result["hybrid_score"]
    flags = list(hybrid.get("flags", []))
    codes = [f for f in flags if isinstance(f, str) and FLAG_CODE.match(f)]
    sentences = [f for f in flags if f not in codes]
    factors = list(hybrid.get("explainableDecisionFactors", [])) + sentences
    drivers = hybrid.get("_ml_explainability") or {}
    for d in list(drivers.get("risk_increasing", [])) + list(drivers.get("risk_reducing", [])):
        if not any(d in f for f in factors):  # add each model driver the agent did not already list (both directions)
            factors.append(d)
    hybrid["flags"] = codes
    if factors:
        hybrid["explainableDecisionFactors"] = factors
    return result


def _tag(result: Dict[str, Any], engine: str, version: str, note: str = "", extra_flag: str = "") -> Dict[str, Any]:
    hybrid = result["hybrid_score"]
    hybrid["scoringEngine"] = engine
    hybrid["modelVersion"] = version
    if note:
        hybrid["engineNote"] = note
    if extra_flag and extra_flag not in hybrid.setdefault("flags", []):
        hybrid["flags"].append(extra_flag)
    return result


def _fallback(use_case: str, rules_result: Dict[str, Any], why: str, flag: str = "scored_by_rules_fallback",
              ml_flags: list | None = None) -> Dict[str, Any]:
    """The rules decide. Flag codes the ML agent raised from the application data (Shariah, P2P velocity, collateral
    ...) are checks on the inputs, not on the model's score, so they stay valid and are kept in the result."""
    log.warning("scoring fallback to rules", extra={"use_case": use_case, "why": why})
    flags = rules_result["hybrid_score"].setdefault("flags", [])
    for f in ml_flags or []:
        if isinstance(f, str) and FLAG_CODE.match(f) and f not in flags:
            flags.append(f)
    result = _tag(rules_result, "rules_fallback", RULES_VERSION, note=why, extra_flag=flag)
    result["reason"] = "rules_fallback"
    return result


def run_scoring(use_case: str, aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    chosen = mode()
    rules_result = RULES[use_case](aggregated_data)
    if chosen == "rules":
        return _tag(rules_result, "rules", RULES_VERSION)

    # The rules decided to decline: a hard stop. That stands, whatever the model would say.
    if _segment(rules_result["hybrid_score"]) == "declined":
        return _tag(rules_result, "rules", RULES_VERSION, note="hard_stop")

    try:
        in_range, outside = check_input_ranges(use_case, aggregated_data)
        ml_result = _tidy_ml(ML[use_case](aggregated_data))
        version = load_model_bundle(use_case).get("version", "unknown")
    except Exception as exc:                                   # a model that cannot score must never block a decision
        log.exception("ML scoring failed for %s", use_case)
        return _fallback(use_case, rules_result, f"ml_error:{type(exc).__name__}")

    ml_hybrid, rules_hybrid = ml_result["hybrid_score"], rules_result["hybrid_score"]
    if chosen == "shadow":
        rules_hybrid["shadow"] = {
            "engine": "ml", "modelVersion": version, "creditScore": _score(ml_hybrid), "riskSegment": _segment(ml_hybrid),
            "defaultProbability": ml_hybrid.get("defaultProbability"), "inputsInRange": in_range,
        }
        log.info("shadow scoring", extra={"use_case": use_case, "rules": _score(rules_hybrid), "ml": _score(ml_hybrid)})
        return _tag(rules_result, "rules", RULES_VERSION)

    if _segment(ml_hybrid) == "declined":                      # the ML agent's own hard stops (same rules, so this is rare)
        return _tag(ml_result, "ml", version, note="hard_stop")
    if not in_range:
        return _fallback(use_case, rules_result, "input_outside_training_range:" + ",".join(outside), "model_input_out_of_range",
                         ml_hybrid.get("flags"))
    if abs(SEGMENT_RANK.get(_segment(ml_hybrid), 1) - SEGMENT_RANK.get(_segment(rules_hybrid), 1)) >= CONFLICT_GAP:
        return _fallback(use_case, rules_result, f"segments_conflict:ml={_segment(ml_hybrid)},rules={_segment(rules_hybrid)}",
                         "model_disagrees_with_rules", ml_hybrid.get("flags"))
    return _tag(ml_result, "ml", version)
