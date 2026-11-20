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
import joblib
import numpy as np
from typing import Dict, Any, Tuple
from app.ml.entity_engine import extract_runtime_entities
from pathlib import Path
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
