"""
MVP model training
==================
Trains the credit-risk model from the processed dataset (app/data/processed_ml_dataset.csv, a public US dataset in
dollars) and writes one deployable bundle per use case.

What this model is, honestly
----------------------------
* Two unit-free features (debt burden ratio, credit utilisation), the same for all four use cases. Use-case specifics
  (loan-to-value, tenure, business checks) stay in the rule-based hard stops. Per-use-case models would be the same
  model four times.
* Logistic regression only. XGBoost and random forest scored the same on these features and added xgboost/shap to the
  runtime for nothing.
* The label is a synthetic rule over the dataset's own columns (a bureau score under 600, a dark-web card, or heavy card
  stress), not repayment outcomes. Test ROC-AUC is about 0.65-0.7. Treat it as a demo model, not a validated credit model.
* The 300-900 score is calibrated to the training population: 600 points at the population's own good:bad odds, 50 points
  to double the odds. (The usual bank-portfolio calibration, 620 at 100:1, scores every applicant of this population as
  high risk.)

Selection of the regularisation strength uses the validation split only; the test split is reported, never used to choose.
Run:  python scripts/train_models.py [--out DIR]   (needs pandas and scikit-learn: pip install -r requirements-train.txt)

Superseded: the service now serves the v2 stacked-ensemble models (scripts/train_real/train_gallios_ensembles.py).
This script refuses to write into app/models while those are registered, so it cannot overwrite them by accident;
pass --out DIR to train this legacy model somewhere else.
"""

import json
import os
import sys

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
from app.ml.features import MODEL_FEATURES, training_features  # noqa: E402

USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]
PDO = 50.0
BASE_SCORE = 600.0
MODEL_VERSION = "3.0.0-mvp"


def ks_statistic(y_true, probs) -> float:
    df = pd.DataFrame({"y": y_true, "p": probs}).sort_values("p", ascending=False)
    ev = df["y"].cumsum() / max(1, df["y"].sum())
    non = (1 - df["y"]).cumsum() / max(1, (1 - df["y"]).sum())
    return float(np.max(np.abs(ev - non)))


def vif(X: np.ndarray) -> list:
    """Variance inflation factors from the inverse correlation matrix (no statsmodels needed)."""
    corr = np.corrcoef(X, rowvar=False)
    return [round(float(v), 3) for v in np.diag(np.linalg.inv(np.atleast_2d(corr)))]


def _serves_v2_models(models_dir: str) -> bool:
    """True if the registry in models_dir lists stacked-ensemble models (read from JSON; nothing is unpickled)."""
    path = os.path.join(models_dir, "model_registry.json")
    if not os.path.exists(path):
        return False
    with open(path, encoding="utf-8") as fh:
        models = json.load(fh).get("models", {})
    return any(str(m.get("algorithm", "")).startswith("stacked_ensemble") for m in models.values())


def main() -> None:
    base = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    csv = os.path.join(base, "app", "data", "processed_ml_dataset.csv")
    service_dir = os.path.join(base, "app", "models")
    args = sys.argv[1:]
    out_dir = os.path.abspath(args[args.index("--out") + 1]) if "--out" in args else service_dir
    if os.path.normcase(out_dir) == os.path.normcase(service_dir) and _serves_v2_models(service_dir):
        sys.exit("app/models holds the v2 stacked-ensemble models; this legacy script would overwrite them.\n"
                 "Retrain the service models with:\n"
                 "  python apps/ai-core/scripts/train_real/train_gallios_ensembles.py serving data/final apps/ai-core/app/models\n"
                 "  python apps/ai-core/scripts/register_models.py\n"
                 "or train this legacy model elsewhere with --out DIR.")
    os.makedirs(out_dir, exist_ok=True)

    raw = pd.read_csv(csv)
    X = training_features(raw)[MODEL_FEATURES].values
    y = raw["target_default"].values
    print(f"{len(raw)} rows, default rate {y.mean():.3f}, features {MODEL_FEATURES}")

    Xtv, Xte, ytv, yte = train_test_split(X, y, test_size=0.15, random_state=42, stratify=y)
    Xtr, Xva, ytr, yva = train_test_split(Xtv, ytv, test_size=0.1765, random_state=42, stratify=ytv)
    scaler = StandardScaler().fit(Xtr)
    Ztr, Zva, Zte = scaler.transform(Xtr), scaler.transform(Xva), scaler.transform(Xte)

    # Regularisation strength is chosen on the validation split only. On weak-signal data the strongest shrinkage can win by a
    # hair and flatten every score into a narrow band, so take the weakest shrinkage within 0.01 AUC of the best.
    fits = []
    for c in (0.01, 0.1, 1.0, 10.0):
        clf = LogisticRegression(C=c, max_iter=1000, random_state=42).fit(Ztr, ytr)
        fits.append((c, clf, roc_auc_score(yva, clf.predict_proba(Zva)[:, 1])))
    top = max(v for _, _, v in fits)
    c, clf, best_val = max((f for f in fits if f[2] >= top - 0.01), key=lambda f: f[0])
    p_te = clf.predict_proba(Zte)[:, 1]
    metrics = {
        "C": c, "val_roc_auc": round(float(best_val), 4),
        "test_roc_auc": round(float(roc_auc_score(yte, p_te)), 4), "test_pr_auc": round(float(average_precision_score(yte, p_te)), 4),
        "test_brier_score": round(float(brier_score_loss(yte, p_te)), 4), "test_ks_stat": round(ks_statistic(yte, p_te), 4),
        "default_rate": round(float(y.mean()), 4), "rows": int(len(raw)),
    }
    print("metrics", metrics)

    base_odds = float((1 - y.mean()) / y.mean())          # the population's own good:bad odds anchor the score
    ranges = {f: [round(float(np.percentile(Xtr[:, i], 1)), 4), round(float(np.percentile(Xtr[:, i], 99)), 4)] for i, f in enumerate(MODEL_FEATURES)}
    coefs = {f: round(float(w), 4) for f, w in zip(MODEL_FEATURES, clf.coef_[0])}
    bundle = {
        "model": clf, "scaler": scaler, "features": MODEL_FEATURES, "model_type": "logistic_regression",
        "feature_weights": clf.coef_[0].tolist(), "feature_ranges": ranges,
        "pdo": {"base_score": BASE_SCORE, "base_odds": base_odds, "pdo": PDO},
        "version": MODEL_VERSION, "metrics": metrics, "trained_with_sklearn": sklearn.__version__,
    }
    for uc in USE_CASES:
        joblib.dump({**bundle, "use_case": uc}, os.path.join(out_dir, f"{uc}_model.joblib"))
    print("saved bundles for", USE_CASES)

    json.dump({"version": MODEL_VERSION, "features": MODEL_FEATURES, "metrics": metrics, "coefficients_scaled": coefs,
               "intercept": round(float(clf.intercept_[0]), 4), "feature_ranges_p1_p99": ranges,
               "scaler_mean": [round(float(m), 4) for m in scaler.mean_], "scaler_scale": [round(float(s), 4) for s in scaler.scale_],
               "pdo": bundle["pdo"], "vif": dict(zip(MODEL_FEATURES, vif(Xtr))),
               "note": "Demo model: synthetic label, US-dollar dataset, two unit-free features. See docs/ML_CREDIT_SCORING_ENGINE.md."},
              open(os.path.join(out_dir, "model_summary.json"), "w"), indent=2)


if __name__ == "__main__":
    main()
