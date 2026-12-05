"""
ML Prediction & Scoring Inference Engine
===========================================
Loads trained model bundles (XGBoost / Random Forest / Logistic Regression) 
and executes runtime risk scoring:
1. Extract derived financial entities from runtime aggregated_data
2. Vectorize and scale features
3. Compute P(default)
4. Transform P(default) -> creditScore (300-900 range)
5. Generate model-driven risk-increasing and risk-reducing explainability factors
"""

import os
from pathlib import Path
from typing import Any, Dict

import joblib
import numpy as np

from app.ml.entity_engine import extract_runtime_entities
from app.ml.feature_mapper import label as feature_label
from app.ml.feature_mapper import payload_to_row
from app.ml.registry import verify_model_file

# Model Bundle Cache
_MODELS_CACHE: Dict[str, Any] = {}

MODEL_MAPPING = {
    "bnpl": "bnpl_model.joblib",
    "car_loan": "car_loan_model.joblib",
    "home_loan": "home_loan_model.joblib",
    "sme_lending": "sme_lending_model.joblib",
}

FEATURE_DISPLAY_NAMES = {
    "monthly_income": "Monthly Income",
    "dbr": "Debt Burden Ratio (DBR)",
    "dti": "Debt to Income Ratio (DTI)",
    "credit_utilization": "Credit Utilization",
    "payment_success_rate": "Payment Success Rate",
    "cash_flow_stability": "Cash Flow Stability",
    "car_ltv": "Vehicle Loan-to-Value Ratio (LTV)",
    "home_ltv": "Mortgage Loan-to-Value Ratio (LTV)",
    "asset_coverage": "Asset Coverage Ratio",
    "credit_history_length": "Credit History Length",
    "de_ratio": "Debt-to-Equity Ratio",
    "profit_margin": "Net Profit Margin",
}


def _get_models_dir() -> str:
    return os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "models"))


def load_model_bundle(use_case: str) -> Dict[str, Any]:
    if use_case in _MODELS_CACHE:
        return _MODELS_CACHE[use_case]

    filename = MODEL_MAPPING.get(use_case)
    if not filename:
        raise ValueError(f"Unknown use case: {use_case}")

    model_path = os.path.join(_get_models_dir(), filename)
    if not os.path.exists(model_path):
        raise FileNotFoundError(f"Model artifact not found at {model_path}. Run train_models.py first.")

    # Integrity gate (SPEC 7): never unpickle a file that is not the registered artefact.
    verify_model_file(use_case, Path(model_path))
    bundle = joblib.load(model_path)
    _MODELS_CACHE[use_case] = bundle
    return bundle


# Scorecard: PDO = 50 points. Each model's decision threshold (the PD at which it predicts default)
# is anchored at 560, the low end of medium_risk. high_risk therefore means the model predicts a
# default, and low_risk (>= 700) means default odds at least 2^(140/50) = 7x better than that threshold.
PDO = 50.0
ANCHOR_SCORE = 560.0
MAX_FACTORS = 5
FACTOR_MIN_LOGODDS = 0.05


def _score_from_pd(p_default: float, threshold: float) -> int:
    p = float(np.clip(p_default, 1e-4, 1 - 1e-4))
    t = float(np.clip(threshold, 1e-4, 1 - 1e-4))
    odds, odds_t = (1 - p) / p, (1 - t) / t
    raw = ANCHOR_SCORE + PDO / np.log(2.0) * np.log(odds / odds_t)
    return int(round(max(300.0, min(900.0, raw))))


def _segment(score: int) -> str:
    return "low_risk" if score >= 700 else "medium_risk" if score >= 560 else "high_risk"


def diagnostic_flags(ml_res: Dict[str, Any]) -> list:
    """Rule-layer flags from the model's input diagnostics. pipeline-crew turns them into manual review."""
    diag = ml_res.get("modelDiagnostics") or {}
    flags = []
    if diag.get("outOfDistribution"):
        flags.append("model_out_of_distribution")
    if diag.get("lowInputCoverage"):
        flags.append("model_low_input_coverage")
    return flags


def _predict_ensemble(use_case: str, bundle: Dict[str, Any], aggregated_data: Dict[str, Any]) -> Dict[str, Any]:
    """Stacked-ensemble path (model_type == 'stacked_ensemble', trained by scripts/train_real)."""
    model = bundle["model"]
    row = payload_to_row(aggregated_data, use_case)
    p_default = float(model.predict_proba(row)[0])
    credit_score = _score_from_pd(p_default, bundle["threshold"])

    # Signed TreeSHAP contributions (log-odds) from the XGBoost base learner
    increasing, reducing = [], []
    try:
        contrib = model.contributions(row).iloc[0]
        values = model.tree_frame(row).iloc[0]
        for feat in contrib.abs().sort_values(ascending=False).index:
            c = float(contrib[feat])
            if abs(c) < FACTOR_MIN_LOGODDS:
                break
            missing = values[feat] is None or (isinstance(values[feat], float) and np.isnan(values[feat]))
            name = feature_label(feat) + (" (not provided)" if missing else "")
            if c > 0 and len(increasing) < MAX_FACTORS:
                increasing.append(f"{name} (elevated risk contribution)")
            elif c < 0 and len(reducing) < MAX_FACTORS:
                reducing.append(f"{name} (favorable risk signal)")
    except Exception:  # explanations must never block a score
        pass

    # PCA out-of-distribution check and input coverage (drive manual review downstream)
    try:
        diag = model.assess_inputs(row)[0]
    except Exception:
        diag = {}
    diag = {**diag, "featuresUsed": len(bundle["features"])}
    if diag.get("featuresOutsideTrainingRange"):
        diag["featuresOutsideTrainingRange"] = [feature_label(f) for f in diag["featuresOutsideTrainingRange"]]

    return {
        "modelDiagnostics": diag,
        "creditScore": credit_score,
        "defaultProbability": round(p_default, 4),
        "riskSegment": _segment(credit_score),
        "riskIncreasingFactors": increasing,
        "riskReducingFactors": reducing,
        "entities": extract_runtime_entities(aggregated_data, use_case),
        "modelType": "stacked_ensemble",
        "modelVersion": bundle.get("version"),
        "decisionThreshold": round(float(bundle["threshold"]), 4),
    }


def predict_risk_and_score(
    use_case: str,
    aggregated_data: Dict[str, Any],
) -> Dict[str, Any]:
    """
    Main entry point for ML prediction. Returns:
    - creditScore (300-900)
    - defaultProbability (0.0 - 1.0)
    - riskSegment (low_risk | medium_risk | high_risk)
    - riskIncreasingFactors list
    - riskReducingFactors list
    - entities dict
    """
    bundle = load_model_bundle(use_case)
    if bundle.get("model_type") == "stacked_ensemble":
        return _predict_ensemble(use_case, bundle, aggregated_data)
    clf = bundle["model"]
    scaler = bundle["scaler"]
    feature_names = bundle["features"]
    feature_weights = bundle.get("feature_weights") or bundle.get("coefficients")

    # 1. Extract Financial Entities
    entities = extract_runtime_entities(aggregated_data, use_case)

    # 2. Vectorize Features
    feature_vector = np.array([[entities.get(f, 0.0) for f in feature_names]], dtype=float)

    # 3. Scale Features
    scaled_vector = scaler.transform(feature_vector)

    # 4. Predict P(default)
    p_default = float(clf.predict_proba(scaled_vector)[0, 1])

    # 5. Convert P(default) to Score (International Banking PDO Scorecard Alignment)
    # Formula: Score = Offset + Factor * ln((1 - P(default)) / P(default))
    # Parameters: PDO = 50 points, Base Score = 620 at 100:1 odds
    p_bounded = float(np.clip(p_default, 0.0001, 0.9999))
    good_bad_odds = (1.0 - p_bounded) / p_bounded
    pdo_factor = 50.0 / np.log(2.0)
    pdo_offset = 620.0 - pdo_factor * np.log(100.0)

    raw_score = pdo_offset + pdo_factor * np.log(good_bad_odds)
    credit_score = round(max(300, min(900, raw_score)))

    # 6. Risk Segment Determination
    if credit_score >= 700:
        risk_segment = "low_risk"
    elif credit_score >= 560:
        risk_segment = "medium_risk"
    else:
        risk_segment = "high_risk"

    # 7. Model-Based Signed Feature Contributions (TreeSHAP for Tree Models / Coefficients for Linear Models)
    try:
        if hasattr(clf, "feature_importances_"):
            import shap
            explainer = shap.TreeExplainer(clf)
            shap_values = explainer.shap_values(scaled_vector)
            if isinstance(shap_values, list) and len(shap_values) > 1:
                contributions = np.array(shap_values[1][0])
            elif isinstance(shap_values, list):
                contributions = np.array(shap_values[0][0])
            else:
                contributions = np.array(shap_values[0])
        elif feature_weights is not None:
            coefs = np.array(feature_weights)
            contributions = scaled_vector[0] * coefs
        else:
            contributions = scaled_vector[0]
    except Exception:
        contributions = scaled_vector[0]

    risk_increasing = []
    risk_reducing = []

    for feat, contrib, val in zip(feature_names, contributions, feature_vector[0]):
        display_name = FEATURE_DISPLAY_NAMES.get(feat, feat.replace("_", " ").title())
        if contrib > 0.05:
            risk_increasing.append(f"{display_name} (elevated risk contribution)")
        elif contrib < -0.05:
            risk_reducing.append(f"{display_name} (favorable risk signal)")

    return {
        "creditScore": credit_score,
        "defaultProbability": round(p_default, 4),
        "riskSegment": risk_segment,
        "riskIncreasingFactors": risk_increasing,
        "riskReducingFactors": risk_reducing,
        "entities": entities,
        "modelType": bundle.get("model_type", "logistic_regression"),
    }
