"""
Multi-Model Training, Evaluation & Benchmarking Script
=========================================================
Trains, compares, and evaluates multiple candidate model families:
1. Logistic Regression (Baseline)
2. Random Forest Classifier
3. XGBoost Classifier (Gradient Boosted Trees)

Selects and serializes the best performing model pipeline for each use-case:
- BNPL Model
- Car Loan Model
- Home Loan Model
- SME Lending Model

Saves comprehensive comparison benchmarks to model_comparison_benchmark.json.
"""

import os
import json
import joblib
import pandas as pd
import numpy as np
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier
from xgboost import XGBClassifier
from sklearn.metrics import (
    roc_auc_score,
    average_precision_score,
    f1_score,
    precision_score,
    recall_score,
    brier_score_loss,
    accuracy_score,
    confusion_matrix,
)
import statsmodels.api as sm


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
        "car_ltv",
        "credit_utilization",
        "payment_success_rate",
        "credit_history_length",
    ],
    "home_loan": [
        "monthly_income",
        "dbr",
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
    cum_event = df["target"].cumsum() / max(1, df["target"].sum())
    cum_non_event = (1 - df["target"]).cumsum() / max(1, (1 - df["target"]).sum())
    ks = np.max(np.abs(cum_event - cum_non_event))
    return float(ks)


def train_and_benchmark(dataset_csv: str, output_dir: str):
    print(f"Loading processed dataset from {dataset_csv}...")
    df = pd.read_csv(dataset_csv)
    y = df["target_default"].values

    os.makedirs(output_dir, exist_ok=True)
    all_benchmark_results = {}
    selected_models_summary = {}

    for use_case, features in USE_CASE_FEATURES.items():
        print(f"\n=======================================================")
        print(f" BENCHMARKING & TRAINING: {use_case.upper()}")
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

        scaler = StandardScaler()
        X_train_scaled = scaler.fit_transform(X_train)
        X_val_scaled = scaler.transform(X_val)
        X_test_scaled = scaler.transform(X_test)

        candidate_models = {
            "logistic_regression": LogisticRegression(random_state=42, C=1.0, max_iter=1000),
            "random_forest": RandomForestClassifier(n_estimators=100, max_depth=5, random_state=42),
            "xgboost": XGBClassifier(n_estimators=100, max_depth=3, learning_rate=0.05, eval_metric="logloss", random_state=42),
        }

        usecase_metrics = {}
        best_model_name = None
        best_score = -1.0
        best_clf = None

        for m_name, clf in candidate_models.items():
            clf.fit(X_train_scaled, y_train)

            train_probs = clf.predict_proba(X_train_scaled)[:, 1]
            val_probs = clf.predict_proba(X_val_scaled)[:, 1]
            test_probs = clf.predict_proba(X_test_scaled)[:, 1]

            val_preds = (val_probs >= 0.5).astype(int)
            test_preds = (test_probs >= 0.5).astype(int)

            roc_auc = float(roc_auc_score(y_test, test_probs))
            pr_auc = float(average_precision_score(y_test, test_probs))
            acc = float(accuracy_score(y_test, test_preds))
            f1 = float(f1_score(y_test, test_preds, zero_division=0))
            brier = float(brier_score_loss(y_test, test_probs))
            ks = calculate_ks_statistic(y_test, test_probs)

            usecase_metrics[m_name] = {
                "train_roc_auc": round(float(roc_auc_score(y_train, train_probs)), 4),
                "val_roc_auc": round(float(roc_auc_score(y_val, val_probs)), 4),
                "test_roc_auc": round(roc_auc, 4),
                "test_pr_auc": round(pr_auc, 4),
                "test_accuracy": round(acc, 4),
                "test_f1": round(f1, 4),
                "test_brier_score": round(brier, 4),
                "test_ks_stat": round(ks, 4),
            }

            print(f"  [{m_name:<20}] ROC-AUC: {roc_auc:.4f} | PR-AUC: {pr_auc:.4f} | Acc: {acc:.4f} | Brier: {brier:.4f} | KS: {ks:.4f}")

            # Combined selection metric: ROC-AUC + KS - Brier
            selection_score = roc_auc + (ks * 0.2) - brier
            if selection_score > best_score:
                best_score = selection_score
                best_model_name = m_name
                best_clf = clf

        print(f"  ===> SELECTED MODEL FOR DEPLOYMENT ({use_case.upper()}): {best_model_name.upper()}")

        all_benchmark_results[use_case] = usecase_metrics
        selected_models_summary[use_case] = {
            "selected_model": best_model_name,
            "metrics": usecase_metrics[best_model_name],
        }

        # Extract model coefficients or feature importances for explainability
        if hasattr(best_clf, "feature_importances_"):
            importances = best_clf.feature_importances_.tolist()
            feature_weights = importances
        else:
            feature_weights = best_clf.coef_[0].tolist()

        # Save selected model artifact bundle
        model_bundle = {
            "model": best_clf,
            "scaler": scaler,
            "features": features,
            "model_type": best_model_name,
            "feature_weights": feature_weights,
            "use_case": use_case,
            "version": "2.0.0",
        }
        artifact_path = os.path.join(output_dir, f"{use_case}_model.joblib")
        joblib.dump(model_bundle, artifact_path)
        print(f"  Saved deployment artifact: {artifact_path}")

    # Save benchmark JSON report
    benchmark_path = os.path.join(output_dir, "model_comparison_benchmark.json")
    with open(benchmark_path, "w") as f:
        json.dump(all_benchmark_results, f, indent=2)

    selected_path = os.path.join(output_dir, "selected_models_summary.json")
    with open(selected_path, "w") as f:
        json.dump(selected_models_summary, f, indent=2)

    print(f"\nAll models benchmarked and deployment artifacts saved to {output_dir}")
    return all_benchmark_results


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    dataset_csv = os.path.join(base_dir, "app", "data", "processed_ml_dataset.csv")
    output_dir = os.path.join(base_dir, "app", "models")
    train_and_benchmark(dataset_csv, output_dir)
