"""
Statistical & Financial Feature Importance Analysis Script
===========================================================
Computes:
1. Feature distributions (mean, std, min, median, max, missingness)
2. Variance Inflation Factor (VIF) for multicollinearity
3. Univariate Logistic Regression (p-values, z-scores, Odds Ratios)
4. Information Value (IV) & Weight of Evidence (WoE)
5. Pearson correlation with default target
"""

import os
import json
import numpy as np
import pandas as pd
import statsmodels.api as sm
from statsmodels.stats.outliers_influence import variance_inflation_factor


def _clean_numeric(series: pd.Series) -> pd.Series:
    return pd.to_numeric(
        series.astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False),
        errors="coerce"
    ).fillna(0.0)


def calculate_iv_woe(df: pd.DataFrame, feature: str, target: str, bins=10):
    try:
        s = _clean_numeric(df[feature])
        if s.nunique() <= 2:
            binned = s
        else:
            binned = pd.qcut(s, q=bins, duplicates="drop")
        
        d = pd.DataFrame({"feature": binned, "target": df[target]})
        grouped = d.groupby("feature", observed=False)["target"].agg(
            events="sum",
            total="count"
        )
        grouped["non_events"] = grouped["total"] - grouped["events"]
        
        total_events = grouped["events"].sum()
        total_non_events = grouped["non_events"].sum()

        if total_events == 0 or total_non_events == 0:
            return 0.0, {}

        grouped["dist_events"] = grouped["events"] / total_events
        grouped["dist_non_events"] = np.maximum(grouped["non_events"] / total_non_events, 1e-5)
        grouped["dist_events"] = np.maximum(grouped["dist_events"], 1e-5)

        grouped["woe"] = np.log(grouped["dist_non_events"] / grouped["dist_events"])
        grouped["iv"] = (grouped["dist_non_events"] - grouped["dist_events"]) * grouped["woe"]
        
        iv = grouped["iv"].sum()
        return float(iv), grouped["woe"].to_dict()
    except Exception:
        return 0.0, {}


def run_feature_analysis(csv_path: str):
    print(f"Loading dataset from {csv_path}...")
    df = pd.read_csv(csv_path)
    target = "target_default"

    candidate_features = [
        "monthly_income",
        "monthly_expenses",
        "total_debt",
        "dbr",
        "dti",
        "credit_utilization",
        "payment_success_rate",
        "cash_flow_stability",
        "car_ltv",
        "home_ltv",
        "asset_coverage",
        "credit_history_length",
        "de_ratio",
        "profit_margin",
    ]

    results = []

    print("Computing feature statistics, univariate Logit models, and Information Value...")
    for feat in candidate_features:
        series = _clean_numeric(df[feat])
        missing_pct = float(df[feat].isna().mean() * 100)
        mean_val = float(series.mean())
        std_val = float(series.std())
        min_val = float(series.min())
        median_val = float(series.median())
        max_val = float(series.max())

        corr = float(series.corr(df[target]))

        # Univariate Logit
        scaled = (series - series.mean()) / (series.std() + 1e-6)
        X_feat = sm.add_constant(scaled)
        try:
            logit_mod = sm.Logit(df[target], X_feat).fit(disp=False)
            pval = float(logit_mod.pvalues.iloc[1])
            z_stat = float(logit_mod.tvalues.iloc[1])
            coef = float(logit_mod.params.iloc[1])
            odds_ratio = float(np.exp(coef))
        except Exception:
            pval, z_stat, coef, odds_ratio = 1.0, 0.0, 0.0, 1.0

        # Information Value
        iv, _ = calculate_iv_woe(df, feat, target)

        results.append({
            "feature": feat,
            "missing_pct": round(missing_pct, 2),
            "mean": round(mean_val, 4),
            "std": round(std_val, 4),
            "min": round(min_val, 4),
            "median": round(median_val, 4),
            "max": round(max_val, 4),
            "correlation": round(corr, 4),
            "logit_coef": round(coef, 4),
            "odds_ratio": round(odds_ratio, 4),
            "z_stat": round(z_stat, 4),
            "p_value": round(pval, 6),
            "iv_score": round(iv, 4),
        })

    print("Computing Variance Inflation Factor (VIF)...")
    cleaned_df = pd.DataFrame({f: _clean_numeric(df[f]) for f in candidate_features})
    X_scaled = (cleaned_df - cleaned_df.mean()) / (cleaned_df.std() + 1e-6)
    X_scaled = sm.add_constant(X_scaled)

    vif_data = []
    for i, col in enumerate(candidate_features):
        try:
            vif_val = variance_inflation_factor(X_scaled.values, i + 1)
        except Exception:
            vif_val = 1.0
        vif_data.append({"feature": col, "vif": round(float(vif_val), 2)})

    combined = pd.DataFrame(results).merge(pd.DataFrame(vif_data), on="feature")

    print("\nFeature Statistical Analysis Summary:")
    print(combined[["feature", "correlation", "odds_ratio", "p_value", "iv_score", "vif"]])

    out_json = os.path.join(os.path.dirname(csv_path), "feature_importance_analysis.json")
    combined.to_json(out_json, orient="records", indent=2)
    print(f"\nAnalysis saved to {out_json}")
    return combined


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    csv_path = os.path.join(base_dir, "app", "data", "processed_ml_dataset.csv")
    run_feature_analysis(csv_path)
