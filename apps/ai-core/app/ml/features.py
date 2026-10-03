"""
Unit-free model features
========================
The MVP model scores on two ratios that mean the same thing in any currency, so a model trained on a dollar dataset
can score rupee applicants:

  dbr                 monthly debt obligations / monthly income
  credit_utilization  share of available credit in use (0 - 1)

Never put an absolute amount (income, balance, price) into the model: the training data is in US dollars, the
platform's is in rupees, and a scaler fitted on one saturates on the other.

The same definitions are used offline (training, from the processed dataset's raw columns) and at runtime
(app.ml.entity_engine), so a feature means the same thing in both places.
"""

import numpy as np
import pandas as pd

MODEL_FEATURES = ["dbr", "credit_utilization"]

# Monthly debt service is not in the training data; it is approximated as 3.5% of the outstanding balance.
MONTHLY_SERVICE_RATE = 0.035
DBR_CAP = 2.0


def training_features(df: pd.DataFrame) -> pd.DataFrame:
    """Derive the model features from the processed dataset's raw columns (yearly_income_num, total_debt_num, total_credit_limit)."""
    monthly_income = df["yearly_income_num"].clip(lower=1200.0) / 12.0
    out = pd.DataFrame(index=df.index)
    out["dbr"] = np.clip(MONTHLY_SERVICE_RATE * df["total_debt_num"] / monthly_income, 0.0, DBR_CAP)
    out["credit_utilization"] = np.clip(df["total_debt_num"] / df["total_credit_limit"].clip(lower=1000.0), 0.0, 1.0)
    return out
