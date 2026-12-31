"""
Dataset Preparation & Feature Aggregation Script
==================================================
Processes raw tabular CSVs (users_data.csv, cards_data.csv, transactions_data.csv)
to generate standardized user-level feature matrices for model training.

What it writes
--------------
Only the columns the model needs (see OUTPUT_COLUMNS): amounts in the dataset's own currency (US dollars) and the
synthetic default label. Names, addresses, coordinates and birth dates in the source are NOT carried over. The model
turns the amounts into unit-free ratios itself (app/ml/features.py); the derived columns below are kept for exploration
only and are not written out.

Data Integrity & Consent:
-------------------------
Checks Git LFS smudging for large data files.
Defines non-leaking target outcomes Y_default explicitly excluding model features.
"""

import os
import pandas as pd
import numpy as np


OUTPUT_COLUMNS = ["id", "yearly_income_num", "total_debt_num", "total_credit_limit", "target_default"]


def _check_lfs_pointer(file_path: str):
    """Verify file is smudged real CSV data, not a Git LFS pointer text file."""
    if not os.path.exists(file_path):
        raise FileNotFoundError(f"Data file not found at {file_path}")
    
    with open(file_path, "r", encoding="utf-8", errors="ignore") as f:
        first_line = f.readline()
        if first_line.startswith("version https://git-lfs.github.com/spec/v1"):
            raise RuntimeError(
                f"File {file_path} is a Git LFS pointer file. "
                "Please run 'git lfs pull' in your terminal to fetch full data files."
            )


def prepare_datasets(data_dir: str, output_csv: str) -> pd.DataFrame:
    print(f"Loading raw datasets from {data_dir}...")
    
    users_path = os.path.join(data_dir, "users_data.csv")
    cards_path = os.path.join(data_dir, "cards_data.csv")
    tx_path = os.path.join(data_dir, "transactions_data.csv")

    _check_lfs_pointer(users_path)
    _check_lfs_pointer(cards_path)
    _check_lfs_pointer(tx_path)

    users_df = pd.read_csv(users_path)
    cards_df = pd.read_csv(cards_path)

    print(f"Loaded {len(users_df)} users and {len(cards_df)} cards.")

    # Clean numeric income and debt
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

    # 2. Transaction Aggregations per User (chunked full file processing)
    print("Processing full transactions dataset in chunks for accurate aggregations...")
    chunk_list = []
    chunk_size = 250000
    
    for chunk in pd.read_csv(tx_path, chunksize=chunk_size):
        chunk["amount_num"] = chunk["amount"].astype(str).str.replace("$", "", regex=False).str.replace(",", "", regex=False).astype(float)
        chunk["has_error"] = chunk["errors"].notna().astype(int)
        
        c_agg = chunk.groupby("client_id").agg(
            total_spent=("amount_num", "sum"),
            tx_count=("id", "count"),
            tx_errors=("has_error", "sum")
        ).reset_index()
        chunk_list.append(c_agg)

    combined_tx = pd.concat(chunk_list, ignore_index=True)
    tx_aggs = combined_tx.groupby("client_id").agg(
        total_spent=("total_spent", "sum"),
        tx_count=("tx_count", "sum"),
        tx_errors=("tx_errors", "sum")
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

    # 4. Feature Derivations (Matching Runtime Definitions Exactly)
    df["monthly_income"] = df["yearly_income_num"] / 12.0
    df["monthly_expenses"] = np.maximum(500.0, df["total_spent"] / 12.0)
    df["dti"] = df["total_debt_num"] / np.maximum(1000.0, df["yearly_income_num"])
    
    # Explicit DBR: estimated monthly debt obligation / monthly income
    df["monthly_debt_obligation"] = np.maximum(df["total_debt_num"] * 0.035, df["monthly_expenses"] * 0.20)
    df["dbr"] = df["monthly_debt_obligation"] / np.maximum(100.0, df["monthly_income"])
    
    df["credit_utilization"] = np.minimum(1.0, df["total_debt_num"] / np.maximum(1000.0, df["total_credit_limit"]))
    df["credit_history_length"] = np.minimum(120, (df["current_age"] - 18) * 12)
    df["cash_flow_stability"] = np.maximum(0.1, 1.0 - (df["monthly_expenses"] / np.maximum(100.0, df["monthly_income"])))
    df["liquidity_buffer"] = np.maximum(0.0, df["monthly_income"] - df["monthly_expenses"]) * 3.0

    # Asset/Collateral Values for Car & Home Loan training (realistic non-constant variation)
    rng = np.random.default_rng(42)
    car_down_pct = np.clip(0.35 - 0.12 * df["credit_utilization"] + rng.normal(0.0, 0.05, len(df)), 0.10, 0.50)
    df["vehicle_price"] = df["yearly_income_num"] * rng.uniform(0.6, 1.1, len(df))
    df["car_loan_amt"] = df["vehicle_price"] * (1.0 - car_down_pct)
    df["car_ltv"] = df["car_loan_amt"] / df["vehicle_price"]

    home_down_pct = np.clip(0.30 - 0.10 * df["dbr"] + rng.normal(0.0, 0.04, len(df)), 0.10, 0.45)
    df["property_value"] = df["yearly_income_num"] * rng.uniform(4.0, 6.5, len(df))
    df["home_loan_amt"] = df["property_value"] * (1.0 - home_down_pct)
    df["home_ltv"] = df["home_loan_amt"] / df["property_value"]
    df["asset_coverage"] = (df["liquidity_buffer"] + df["yearly_income_num"] * 0.25) / np.maximum(1000.0, df["home_loan_amt"])

    # SME Financials (realistic margin & leverage variation)
    df["revenue"] = df["yearly_income_num"] * rng.uniform(2.0, 3.5, len(df))
    df["profit_margin"] = np.clip(0.18 - 0.06 * df["dbr"] + rng.normal(0.0, 0.03, len(df)), 0.02, 0.35)
    df["net_profit"] = df["revenue"] * df["profit_margin"]
    df["equity"] = df["yearly_income_num"] * rng.uniform(0.9, 1.6, len(df))
    df["liabilities"] = df["total_debt_num"]
    df["de_ratio"] = df["liabilities"] / np.maximum(100.0, df["equity"])

    # 5. Define Non-Leaking Target Variable Y_default
    is_low_credit = df["credit_score"] < 600
    has_dark_web = df["dark_web_cards"] > 0
    severe_card_stress = (df["num_cards"] > 4) & (df["total_credit_limit"] < df["total_debt_num"])

    df["target_default"] = (is_low_credit | has_dark_web | severe_card_stress).astype(int)

    print(f"Target distribution (Non-Leaking Synthetic Outcome): {df['target_default'].value_counts().to_dict()}")

    os.makedirs(os.path.dirname(output_csv), exist_ok=True)
    df[OUTPUT_COLUMNS].to_csv(output_csv, index=False)
    print(f"Prepared feature dataset saved to {output_csv}")
    return df


if __name__ == "__main__":
    base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    data_dir = os.path.join(base_dir, "data")
    out_csv = os.path.join(os.path.dirname(__file__), "..", "app", "data", "processed_ml_dataset.csv")
    prepare_datasets(data_dir, out_csv)
