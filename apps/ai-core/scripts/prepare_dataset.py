"""
Dataset Preparation & Feature Aggregation Script
==================================================
Processes raw tabular CSVs (users_data.csv, cards_data.csv, transactions_data.csv)
to generate standardized user-level feature matrices for model training.

Target Variable Definition:
----------------------------
The repository dataset contains transaction-level fraud labels (train_fraud_labels.json),
not loan default outcomes. Per audit directives, a synthetic credit risk default outcome 
(target_default) is explicitly defined for model training:
  target_default = 1 if (credit_score < 630 OR card_on_dark_web == 'YES' OR DTI > 0.50 OR payment_success_rate < 0.85) else 0

This synthetic outcome is clearly marked as simulated/development-only.
"""

import os
import pandas as pd
import numpy as np


def prepare_datasets(data_dir: str, output_csv: str) -> pd.DataFrame:
    print(f"Loading raw datasets from {data_dir}...")
    
    users_path = os.path.join(data_dir, "users_data.csv")
    cards_path = os.path.join(data_dir, "cards_data.csv")
    tx_path = os.path.join(data_dir, "transactions_data.csv")

    users_df = pd.read_csv(users_path)
    cards_df = pd.read_csv(cards_path)

    print(f"Loaded {len(users_df)} users and {len(cards_df)} cards.")

    # Clean numeric income and debt first
    users_df["yearly_income_num"] = users_df["yearly_income"].astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False).astype(float)
    users_df["total_debt_num"] = users_df["total_debt"].astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False).astype(float)

    # 1. Card Aggregations per User
    cards_df["credit_limit_num"] = cards_df["credit_limit"].astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False).astype(float)
    cards_df["dark_web_flag"] = (cards_df["card_on_dark_web"].astype(str).str.upper() == "YES").astype(int)

    card_aggs = cards_df.groupby("client_id").agg(
        total_credit_limit=("credit_limit_num", "sum"),
        num_cards=("id", "count"),
        dark_web_cards=("dark_web_flag", "sum"),
    ).reset_index()

    # 2. Transaction Aggregations per User (sample chunk for performance)
    print("Processing transaction sample for spending & payment error metrics...")
    tx_df = pd.read_csv(tx_path, nrows=500000)
    
    tx_df["amount_num"] = tx_df["amount"].astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False).astype(float)
    tx_df["has_error"] = tx_df["errors"].notna().astype(int)

    tx_aggs = tx_df.groupby("client_id").agg(
        total_spent=("amount_num", "sum"),
        avg_tx_amount=("amount_num", "mean"),
        tx_count=("id", "count"),
        tx_errors=("has_error", "sum")
    ).reset_index()

    tx_aggs["payment_success_rate"] = 1.0 - (tx_aggs["tx_errors"] / np.maximum(1, tx_aggs["tx_count"]))

    # 3. Merge User Master Table
    df = users_df.merge(card_aggs, left_on="id", right_on="client_id", how="left")
    df = df.merge(tx_aggs, left_on="id", right_on="client_id", how="left")

    # Fill missing values with reasonable defaults
    df["total_credit_limit"] = df["total_credit_limit"].fillna(df["yearly_income_num"] * 0.5)
    df["dark_web_cards"] = df["dark_web_cards"].fillna(0)
    df["payment_success_rate"] = df["payment_success_rate"].fillna(0.95)
    df["total_spent"] = df["total_spent"].fillna(df["yearly_income_num"] * 0.2)

    # 4. Feature Derivations
    df["monthly_income"] = df["yearly_income_num"] / 12.0
    df["monthly_expenses"] = np.maximum(500.0, df["total_spent"] / 12.0)
    df["dti"] = df["total_debt_num"] / np.maximum(1000.0, df["yearly_income_num"])
    
    # Explicit DBR: estimated monthly debt obligation (3.5% of total debt) / monthly income
    df["monthly_debt_obligation"] = df["total_debt_num"] * 0.035
    df["dbr"] = df["monthly_debt_obligation"] / np.maximum(100.0, df["monthly_income"])
    
    df["credit_utilization"] = np.minimum(1.0, df["total_debt_num"] / np.maximum(1000.0, df["total_credit_limit"]))
    df["credit_history_length"] = np.minimum(120, (df["current_age"] - 18) * 12)
    df["cash_flow_stability"] = np.maximum(0.1, 1.0 - (df["monthly_expenses"] / np.maximum(100.0, df["monthly_income"])))
    df["liquidity_buffer"] = np.maximum(0.0, df["monthly_income"] - df["monthly_expenses"]) * 3.0

    # Asset/Collateral Values for Car & Home Loan training
    df["vehicle_price"] = df["yearly_income_num"] * 0.8
    df["car_loan_amt"] = df["vehicle_price"] * 0.75
    df["car_ltv"] = df["car_loan_amt"] / df["vehicle_price"]

    df["property_value"] = df["yearly_income_num"] * 5.0
    df["home_loan_amt"] = df["property_value"] * 0.75
    df["home_ltv"] = df["home_loan_amt"] / df["property_value"]
    df["asset_coverage"] = (df["liquidity_buffer"] + df["yearly_income_num"] * 0.2) / df["home_loan_amt"]

    # SME Financials
    df["revenue"] = df["yearly_income_num"] * 2.5
    df["net_profit"] = df["revenue"] * 0.12
    df["equity"] = df["yearly_income_num"] * 1.2
    df["liabilities"] = df["total_debt_num"]
    df["de_ratio"] = df["liabilities"] / np.maximum(100.0, df["equity"])
    df["profit_margin"] = df["net_profit"] / df["revenue"]

    # 5. Define Target Variable Y_default (Synthetic Credit Risk Outcome)
    is_low_credit = df["credit_score"] < 630
    has_dark_web = df["dark_web_cards"] > 0
    is_high_dti = df["dti"] > 0.50
    is_low_payment = df["payment_success_rate"] < 0.85

    df["target_default"] = (is_low_credit | has_dark_web | is_high_dti | is_low_payment).astype(int)

    print(f"Target distribution: {df['target_default'].value_counts().to_dict()}")

    os.makedirs(os.path.dirname(output_csv), exist_ok=True)
    df.to_csv(output_csv, index=False)
    print(f"Prepared feature dataset saved to {output_csv}")
    return df


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    data_dir = os.path.join(base_dir, "data")
    out_csv = os.path.join(os.path.dirname(__file__), "..", "app", "data", "processed_ml_dataset.csv")
    prepare_datasets(data_dir, out_csv)
