"""
ML prediction & scoring inference
=================================
Loads a trained bundle (scripts/train_models.py) and scores one application:
1. derive the unit-free entities from the runtime payload (app.ml.entity_engine)
2. vectorise and scale the model features (app.ml.features.MODEL_FEATURES)
3. P(default) from the logistic regression
4. P(default) -> score on the 300-900 scale, using the calibration stored IN the bundle
5. signed per-feature contributions (coefficient x scaled value) as plain-language drivers

Also exposes check_input_ranges(): whether this application's features lie inside the range the model was trained on.
A model that is asked to extrapolate returns a confident number that means nothing, so callers fall back to the rules.
"""

import os
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np

from app.ml.entity_engine import extract_runtime_entities
from pathlib import Path
from app.ml.registry import verify_model_file

_MODELS_CACHE: Dict[str, Any] = {}

MODEL_MAPPING = {
    "bnpl": "bnpl_model.joblib",
    "car_loan": "car_loan_model.joblib",
    "home_loan": "home_loan_model.joblib",
    "sme_lending": "sme_lending_model.joblib",
}

# Risk segments on the 300-900 scale: the same cutoffs as the platform's policy and the rule-based agents.
LOW_RISK_MIN = 700
MEDIUM_RISK_MIN = 560

FEATURE_DISPLAY_NAMES = {
    "dbr": "Debt burden ratio",
    "credit_utilization": "Credit utilisation",
}

# Used only if a bundle predates the stored calibration.
_DEFAULT_PDO = {"base_score": 600.0, "base_odds": 7.89, "pdo": 50.0}


def _models_dir() -> str:
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))


def load_model_bundle(use_case: str) -> Dict[str, Any]:
    if use_case in _MODELS_CACHE:
        return _MODELS_CACHE[use_case]
    filename = MODEL_MAPPING.get(use_case)
    if not filename:
        raise ValueError(f"Unknown use case: {use_case}")
    path = os.path.join(_models_dir(), filename)
    if not os.path.exists(path):
        raise FileNotFoundError(f"Model artifact not found at {path}. Run scripts/train_models.py first.")

    # Integrity gate (SPEC 7): never unpickle a file that is not the registered artefact.
    verify_model_file(use_case, Path(path))
    bundle = joblib.load(path)
    _MODELS_CACHE[use_case] = bundle
    return bundle


def segment_for(score: int) -> str:
    if score >= LOW_RISK_MIN:
        return "low_risk"
    if score >= MEDIUM_RISK_MIN:
        return "medium_risk"
    return "high_risk"


def probability_to_score(p_default: float, pdo: Dict[str, float]) -> int:
    """Points-to-double-the-odds scorecard: score = offset + factor * ln(good:bad odds), clamped to 300-900."""
    p = float(np.clip(p_default, 0.0001, 0.9999))
    odds = (1.0 - p) / p
    factor = pdo["pdo"] / np.log(2.0)
    offset = pdo["base_score"] - factor * np.log(pdo["base_odds"])
    return int(round(max(300.0, min(900.0, offset + factor * np.log(odds)))))


def check_input_ranges(use_case: str, aggregated_data: Dict[str, Any]) -> Tuple[bool, List[str]]:
    """(all inside the training range, names of the features that are outside it)."""
    bundle = load_model_bundle(use_case)
    entities = extract_runtime_entities(aggregated_data, use_case)
    ranges = bundle.get("feature_ranges") or {}
    outside = []
    for name in bundle["features"]:
        lo, hi = ranges.get(name, (-np.inf, np.inf))
        if not (lo <= entities.get(name, 0.0) <= hi):
            outside.append(name)
    return (not outside, outside)


def predict_risk_and_score(use_case: str, aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    bundle = load_model_bundle(use_case)
    clf, scaler, names = bundle["model"], bundle["scaler"], bundle["features"]

    entities = extract_runtime_entities(aggregated_data, use_case)
    vector = np.array([[entities.get(f, 0.0) for f in names]], dtype=float)
    scaled = scaler.transform(vector)

    p_default = float(clf.predict_proba(scaled)[0, 1])
    credit_score = probability_to_score(p_default, bundle.get("pdo") or _DEFAULT_PDO)

    # For a linear model the contribution of each feature to the log-odds of default is exactly coefficient x scaled value.
    contributions = scaled[0] * np.asarray(clf.coef_[0])
    increasing, reducing = [], []
    for name, contrib, value in zip(names, contributions, vector[0]):
        label = FEATURE_DISPLAY_NAMES.get(name, name.replace("_", " ").capitalize())
        shown = f"{value:.0%}"
        if contrib > 0.05:
            increasing.append(f"{label} {shown} raises the estimated default risk")
        elif contrib < -0.05:
            reducing.append(f"{label} {shown} lowers the estimated default risk")

    return {
        "creditScore": credit_score,
        "defaultProbability": round(p_default, 4),
        "riskSegment": segment_for(credit_score),
        "riskIncreasingFactors": increasing,
        "riskReducingFactors": reducing,
        "entities": entities,
        "modelType": bundle.get("model_type", "logistic_regression"),
        "modelVersion": bundle.get("version", "unknown"),
    }
