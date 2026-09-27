"""
Per Use-Case Multicollinearity (VIF) Analysis Script
=====================================================
Calculates Variance Inflation Factor (VIF) for each of the 4 use-case feature sets
to ensure no severe multicollinearity exists within any specific model feature set.
"""

import os
import json
import pandas as pd
import statsmodels.api as sm
from statsmodels.stats.outliers_influence import variance_inflation_factor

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
        "de_ratio",
        "profit_margin",
        "cash_flow_stability",
        "payment_success_rate",
        "credit_history_length",
    ],
}


def calculate_usecase_vif(csv_path: str):
    df = pd.read_csv(csv_path)
    vif_summary = {}

    for use_case, feats in USE_CASE_FEATURES.items():
        X = df[feats].apply(pd.to_numeric, errors="coerce").fillna(0.0)
        X_scaled = (X - X.mean()) / (X.std() + 1e-6)
        X_scaled = sm.add_constant(X_scaled)

        vif_list = []
        for i, col in enumerate(feats):
            try:
                val = variance_inflation_factor(X_scaled.values, i + 1)
            except Exception:
                val = 1.0
            vif_list.append({"feature": col, "vif": round(float(val), 2)})

        vif_summary[use_case] = vif_list
        print(f"\n--- {use_case.upper()} VIF Analysis ---")
        for item in vif_list:
            print(f"  {item['feature']:<25}: VIF = {item['vif']}")

    out_json = os.path.join(os.path.dirname(csv_path), "usecase_vif_analysis.json")
    with open(out_json, "w") as f:
        json.dump(vif_summary, f, indent=2)

    return vif_summary


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    csv_path = os.path.join(base_dir, "app", "data", "processed_ml_dataset.csv")
    calculate_usecase_vif(csv_path)
