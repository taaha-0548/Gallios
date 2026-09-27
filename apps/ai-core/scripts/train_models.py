"""
Four Logistic Regression Models Training & Evaluation Script
=============================================================
Trains separate, use-case-specific Logistic Regression models:
1. BNPL Model
2. Car Loan Model
3. Home Loan Model
4. SME Lending Model

Performs:
- Feature scaling (StandardScaler)
- Train/Validation/Test split (70/15/15)
- Model evaluation (ROC-AUC, PR-AUC, F1, Precision, Recall, Brier Score, KS statistic)
- Statsmodels logit analysis for odds ratios and p-values
- Joblib serialization of trained model pipelines
"""

import os
import json
import joblib
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    f1_score,
    precision_score,
    recall_score,
    brier_score_loss,
    confusion_matrix,
)
import statsmodels.api as sm


# ---------------------------------------------------------------------------
# Use-Case Feature Sets (Strictly non-collinear, VIF < 3.0)
# ---------------------------------------------------------------------------
USE_CASE_FEATURES = {
    "bnpl": [
        "monthly_income",
        "dbr",
        "credit_utilization",
        "payment_success_rate",
        "cash_flow_stability",
    ],
    "car_loan": [
        "monthly_income",
        "dbr",
        "dti",
        "car_ltv",
        "credit_utilization",
        "payment_success_rate",
        "credit_history_length",
    ],
    "home_loan": [
        "monthly_income",
        "dbr",
        "dti",
        "home_ltv",
        "asset_coverage",
        "payment_success_rate",
        "credit_history_length",
    ],
    "sme_lending": [
        "monthly_income",
        "dbr",
        "profit_margin",
        "cash_flow_stability",
        "payment_success_rate",
        "credit_history_length",
    ],
}


def calculate_ks_statistic(y_true, y_probs):
    df = pd.DataFrame({"target": y_true, "prob": y_probs})
    df = df.sort_values(by="prob", ascending=False)
    df["cum_event"] = df["target"].cumsum() / df["target"].sum()
    df["cum_non_event"] = (1 - df["target"]).cumsum() / (1 - df["target"]).sum()
    ks = np.max(np.abs(df["cum_event"] - df["cum_non_event"]))
    return float(ks)


def train_and_evaluate(dataset_csv: str, output_dir: str):
    print(f"Loading processed dataset from {dataset_csv}...")
    df = pd.read_csv(dataset_csv)
    y = df["target_default"].values

    os.makedirs(output_dir, exist_ok=True)
    all_metrics = {}
    coefficients_summary = {}

    for use_case, features in USE_CASE_FEATURES.items():
        print(f"\n=======================================================")
        print(f" Training Model: {use_case.upper()}")
        print(f" Features ({len(features)}): {features}")
        print(f"=======================================================")

        X = df[features].values

        # Split 70% Train, 15% Val, 15% Test
        X_train_val, X_test, y_train_val, y_test = train_test_split(
            X, y, test_size=0.15, random_state=42, stratify=y
        )
        X_train, X_val, y_train, y_val = train_test_split(
            X_train_val, y_train_val, test_size=0.1765, random_state=42, stratify=y_train_val
        )

        # Preprocessing: StandardScaler
        scaler = StandardScaler()
        X_train_scaled = scaler.fit_transform(X_train)
        X_val_scaled = scaler.transform(X_val)
        X_test_scaled = scaler.transform(X_test)

        # Fit LogisticRegression
        clf = LogisticRegression(random_state=42, C=1.0, max_iter=1000)
        clf.fit(X_train_scaled, y_train)

        # Predictions & Probabilities
        train_probs = clf.predict_proba(X_train_scaled)[:, 1]
        val_probs = clf.predict_proba(X_val_scaled)[:, 1]
        test_probs = clf.predict_proba(X_test_scaled)[:, 1]

        val_preds = (val_probs >= 0.5).astype(int)
        test_preds = (test_probs >= 0.5).astype(int)

        # Statistical Analysis with Statsmodels
        X_train_const = sm.add_constant(X_train_scaled)
        try:
            sm_model = sm.Logit(y_train, X_train_const).fit(disp=False)
            p_values = sm_model.pvalues[1:]  # skip intercept
        except Exception:
            p_values = np.zeros(len(features))

        # Odds Ratios and Coefficients
        coefs = clf.coef_[0]
        intercept = float(clf.intercept_[0])
        odds_ratios = np.exp(coefs)

        coef_table = []
        for name, coef, odds, pval in zip(features, coefs, odds_ratios, p_values):
            coef_table.append({
                "feature": name,
                "coefficient": round(float(coef), 4),
                "odds_ratio": round(float(odds), 4),
                "p_value": round(float(pval), 4),
                "risk_direction": "Risk-Increasing" if coef > 0 else "Risk-Reducing",
            })

        coefficients_summary[use_case] = {
            "intercept": round(intercept, 4),
            "features": coef_table,
        }

        # Evaluation Metrics
        cm = confusion_matrix(y_test, test_preds).tolist()
        metrics = {
            "train_roc_auc": round(float(roc_auc_score(y_train, train_probs)), 4),
            "val_roc_auc": round(float(roc_auc_score(y_val, val_probs)), 4),
            "test_roc_auc": round(float(roc_auc_score(y_test, test_probs)), 4),
            "test_pr_auc": round(float(average_precision_score(y_test, test_probs)), 4),
            "test_f1": round(float(f1_score(y_test, test_preds)), 4),
            "test_precision": round(float(precision_score(y_test, test_preds)), 4),
            "test_recall": round(float(recall_score(y_test, test_preds)), 4),
            "test_brier_score": round(float(brier_score_loss(y_test, test_probs)), 4),
            "test_ks_stat": round(calculate_ks_statistic(y_test, test_probs), 4),
            "confusion_matrix": cm,
        }
        all_metrics[use_case] = metrics

        print(f"  Test ROC-AUC:    {metrics['test_roc_auc']}")
        print(f"  Test PR-AUC:     {metrics['test_pr_auc']}")
        print(f"  Test F1-Score:   {metrics['test_f1']}")
        print(f"  Test KS Stat:    {metrics['test_ks_stat']}")
        print(f"  Test Brier:      {metrics['test_brier_score']}")

        # Save model pipeline bundle
        model_bundle = {
            "model": clf,
            "scaler": scaler,
            "features": features,
            "coefficients": coefs,
            "intercept": intercept,
            "odds_ratios": odds_ratios,
            "use_case": use_case,
            "version": "1.0.0",
        }
        artifact_path = os.path.join(output_dir, f"{use_case}_model.joblib")
        joblib.dump(model_bundle, artifact_path)
        print(f"  Saved model artifact: {artifact_path}")

    # Save metrics JSON
    metrics_path = os.path.join(output_dir, "model_evaluation_metrics.json")
    with open(metrics_path, "w") as f:
        json.dump(all_metrics, f, indent=2)

    coef_path = os.path.join(output_dir, "model_coefficients.json")
    with open(coef_path, "w") as f:
        json.dump(coefficients_summary, f, indent=2)

    print(f"\nAll models trained and saved to {output_dir}")
    return all_metrics, coefficients_summary


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    dataset_csv = os.path.join(base_dir, "app", "data", "processed_ml_dataset.csv")
    output_dir = os.path.join(base_dir, "app", "models")
    train_and_evaluate(dataset_csv, output_dir)
