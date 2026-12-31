"""
ML prediction & scoring inference
=================================
Loads a trained bundle and scores one application. Legacy logistic bundles (scripts/train_models.py):
1. derive the unit-free entities from the runtime payload (app.ml.entity_engine)
2. vectorise and scale the model features (app.ml.features.MODEL_FEATURES)
3. P(default) from the logistic regression
4. P(default) -> score on the 300-900 scale, using the calibration stored IN the bundle
5. signed per-feature contributions (coefficient x scaled value) as plain-language drivers

Also exposes check_input_ranges(): whether this application's features lie inside the range the model was trained on.
A model that is asked to extrapolate returns a confident number that means nothing, so callers fall back to the rules.

Bundles with model_type "stacked_ensemble" (scripts/train_real) take a separate path: the payload is mapped to model
features by app.ml.feature_mapper, the PD comes from the XGBoost + HistGBM + logistic ensemble, each model's decision
threshold is anchored at score 560, drivers come from TreeSHAP, and the range check uses the ensemble's PCA input
monitor (reconstruction error, training range, input coverage).
"""

import os
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np

from app.federated.registry import federated_shadow
from app.ml.entity_engine import extract_runtime_entities
from app.ml.feature_mapper import label as feature_label
from app.ml.feature_mapper import payload_to_row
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
        raise FileNotFoundError(f"Model artifact not found at {path}. Run scripts/train_real/train_gallios_ensembles.py first.")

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
    if bundle.get("model_type") == "stacked_ensemble":
        diag = _ensemble_diagnostics(bundle, payload_to_row(aggregated_data, use_case))
        if not diag.get("outOfDistribution"):
            return True, []
        return False, list(diag.get("featuresOutsideTrainingRange") or []) or ["pca_reconstruction_error"]
    entities = extract_runtime_entities(aggregated_data, use_case)
    ranges = bundle.get("feature_ranges") or {}
    outside = []
    for name in bundle["features"]:
        lo, hi = ranges.get(name, (-np.inf, np.inf))
        if not (lo <= entities.get(name, 0.0) <= hi):
            outside.append(name)
    return (not outside, outside)


# Stacked-ensemble scorecard: 50 points to double the odds, with each model's decision threshold (the PD at which it
# predicts default) at 560, the low end of medium_risk. high_risk therefore means the model predicts a default.
ENSEMBLE_PDO = 50.0
ANCHOR_SCORE = 560.0
MAX_FACTORS = 5
FACTOR_MIN_LOGODDS = 0.05


def _score_from_pd(p_default: float, threshold: float) -> int:
    p = float(np.clip(p_default, 1e-4, 1 - 1e-4))
    t = float(np.clip(threshold, 1e-4, 1 - 1e-4))
    raw = ANCHOR_SCORE + ENSEMBLE_PDO / np.log(2.0) * np.log(((1 - p) / p) / ((1 - t) / t))
    return int(round(max(300.0, min(900.0, raw))))


def _pk_calibration() -> Dict[str, Any]:
    """packages/use-case-config/pk_calibration.json (SBP infection ratios), found by walking up from this file."""
    global _PK_CAL
    if _PK_CAL is None:
        import json
        from pathlib import Path
        _PK_CAL = {}
        for parent in Path(__file__).resolve().parents:
            f = parent / "packages" / "use-case-config" / "pk_calibration.json"
            if f.exists():
                _PK_CAL = json.loads(f.read_text(encoding="utf-8"))
                break
    return _PK_CAL


_PK_CAL: Dict[str, Any] | None = None

# FICO-style presentation: the platform score (300-900) mapped piecewise-linearly onto 300-850 so that the platform's
# cut-offs land on the commonly published FICO band edges (high risk < 560 -> poor < 580; medium 560-699 -> fair
# 580-669; low risk >= 700 -> good and above). Same ordering and same decision; a presentation scale only.
FICO_BANDS = [(800, "exceptional"), (740, "very_good"), (670, "good"), (580, "fair"), (300, "poor")]
_FICO_KNOTS = ([300, 560, 700, 900], [300, 580, 670, 850])


def fico_style(score: int) -> Dict[str, Any]:
    s = int(round(float(np.interp(score, *_FICO_KNOTS))))
    band = next(name for cut, name in FICO_BANDS if s >= cut)
    return {"score": s, "band": band, "scale": "300-850 (FICO-style presentation of the platform score)"}


def pakistan_pd(use_case: str, p_default: float, train_rate: float | None) -> Dict[str, Any] | None:
    """Prior-shift the model PD from the training book's default rate to the Pakistani portfolio level."""
    cal = _pk_calibration()
    target = (cal.get("targets") or {}).get(use_case)
    if not target or not train_rate or not 0 < train_rate < 1:
        return None
    lg = lambda q: np.log(q / (1 - q))  # noqa: E731
    p = float(np.clip(p_default, 1e-6, 1 - 1e-6))
    z = lg(p) + lg(target["rate"]) - lg(train_rate)
    return {"defaultProbability": round(float(1 / (1 + np.exp(-z))), 4), "targetRate": target["rate"],
            "trainingRate": round(float(train_rate), 4), "segment": target["segment"], "asOf": cal.get("as_of"),
            "source": cal.get("source")}


def diagnostic_flags(ml_res: Dict[str, Any]) -> List[str]:
    """Flags from the model's input diagnostics. pipeline-crew turns them into manual review."""
    diag = ml_res.get("modelDiagnostics") or {}
    flags = []
    if diag.get("outOfDistribution"):
        flags.append("model_out_of_distribution")
    if diag.get("lowInputCoverage"):
        flags.append("model_low_input_coverage")
    return flags


def _grossly_outside(model, row) -> List[str]:
    """Features more than one training range-width beyond the central 99% band, e.g. a utilisation of 350%. A single
    such value means the model would be extrapolating, whatever the other features say."""
    ood = getattr(model, "ood", None)
    if ood is None:
        return []
    out = []
    for feat, lo in ood.lo_.items():
        hi = ood.hi_.get(feat)
        if feat not in row.columns or hi is None or not np.isfinite(lo) or not np.isfinite(hi):
            continue
        try:
            value = float(row[feat].iloc[0])
        except (TypeError, ValueError):
            continue
        width = max(hi - lo, 1e-9)
        if np.isfinite(value) and (value < lo - width or value > hi + width):
            out.append(feat)
    return out


def _ensemble_diagnostics(bundle: Dict[str, Any], row) -> Dict[str, Any]:
    try:
        diag = bundle["model"].assess_inputs(row)[0]
    except Exception:  # diagnostics must never block a score
        diag = {}
    gross = _grossly_outside(bundle["model"], row)
    if gross:
        outside = list(diag.get("featuresOutsideTrainingRange") or [])
        diag["featuresOutsideTrainingRange"] = outside + [f for f in gross if f not in outside]
        diag["outOfDistribution"] = True
    diag = {**diag, "featuresUsed": len(bundle["features"])}
    if diag.get("featuresOutsideTrainingRange"):
        diag["featuresOutsideTrainingRange"] = [feature_label(f) for f in diag["featuresOutsideTrainingRange"]]
    return diag


def _ensemble_drivers(model, row) -> Tuple[List[str], List[str]]:
    """Signed TreeSHAP contributions (log-odds) from the XGBoost base learner, largest first."""
    increasing, reducing = [], []
    try:
        contrib = model.contributions(row).iloc[0]
        values = model.tree_frame(row).iloc[0]
    except Exception:  # explanations must never block a score
        return increasing, reducing
    for feat in contrib.abs().sort_values(ascending=False).index:
        c = float(contrib[feat])
        if abs(c) < FACTOR_MIN_LOGODDS:
            break
        value = values[feat]
        missing = value is None or (isinstance(value, float) and np.isnan(value))
        name = feature_label(feat) + (" (not provided)" if missing else "")
        if c > 0 and len(increasing) < MAX_FACTORS:
            increasing.append(f"{name} raises the estimated default risk")
        elif c < 0 and len(reducing) < MAX_FACTORS:
            reducing.append(f"{name} lowers the estimated default risk")
    return increasing, reducing


def _predict_ensemble(use_case: str, bundle: Dict[str, Any], aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    model = bundle["model"]
    row = payload_to_row(aggregated_data, use_case)
    p_default = float(model.predict_proba(row)[0])
    credit_score = _score_from_pd(p_default, bundle["threshold"])
    increasing, reducing = _ensemble_drivers(model, row)
    return {
        "creditScore": credit_score,
        "defaultProbability": round(p_default, 4),
        "riskSegment": segment_for(credit_score),
        "riskIncreasingFactors": increasing,
        "riskReducingFactors": reducing,
        "entities": extract_runtime_entities(aggregated_data, use_case),
        "modelType": "stacked_ensemble",
        "modelVersion": bundle.get("version", "unknown"),
        "decisionThreshold": round(float(bundle["threshold"]), 4),
        "modelDiagnostics": _ensemble_diagnostics(bundle, row),
        # additive presentation fields (do not change the score, segment or decision)
        "pakistanCalibration": pakistan_pd(use_case, p_default, (getattr(model, "info", None) or {}).get("default_rate_train")),
        "ficoStyleScore": fico_style(credit_score),
        "federatedShadow": federated_shadow(use_case, row),
    }


def predict_risk_and_score(use_case: str, aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    bundle = load_model_bundle(use_case)
    if bundle.get("model_type") == "stacked_ensemble":
        return _predict_ensemble(use_case, bundle, aggregated_data)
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
