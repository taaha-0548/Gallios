"""Regression test for metrics_v3.delong on large test sets.

numpy 1.x on Windows sums booleans into int32, so m*(m+1) and m*n overflowed once a class had ~46k rows and the
reported AUC came out above 1 (the pk_order_failure task, 81,980 test rows). The counts are now Python ints.
"""
import os
import sys

import numpy as np
from sklearn.metrics import roc_auc_score

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts", "model_v2"))
from metrics_v3 import delong  # noqa: E402


def test_delong_auc_matches_sklearn_on_a_large_test_set():
    rng = np.random.default_rng(0)
    y = (rng.random(120_000) < 0.6).astype(float)
    p = 0.3 * y + rng.random(len(y))
    auc, var = delong(y, p)
    assert abs(auc - roc_auc_score(y, p)) < 1e-12
    assert 0 < var < 1e-4


def test_delong_difference_of_a_model_with_itself_is_zero():
    rng = np.random.default_rng(1)
    y = (rng.random(5_000) < 0.2).astype(float)
    p = y + rng.random(len(y))
    diff, pval = delong(y, p, p)
    assert diff == 0.0 and pval == 1.0


def test_signed_logistic_keeps_constrained_coefficients_in_the_required_direction():
    """make_lr(monotone=...) drops a constrained feature whose coefficient comes out with the wrong sign, so the LR
    learner (and with non-negative stacking weights, the stack) cannot lower the PD as a risk feature rises."""
    import pandas as pd

    sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
    from app.ml.stack import lr_frame, make_lr

    rng = np.random.default_rng(0)
    a = rng.normal(size=4000)
    b = 0.9 * a + rng.normal(scale=0.3, size=4000)             # correlated with a, negative effect given a
    y = (rng.random(4000) < 1 / (1 + np.exp(-(1.5 * a - 0.4 * b)))).astype(int)
    X = pd.DataFrame({"a": a, "b": b})
    free = make_lr(X).fit(lr_frame(X), y)
    assert free[-1].coef_[0][1] < 0                            # unconstrained: risk falls as b rises
    con = make_lr(X, monotone={"b": 1}).fit(lr_frame(X), y)
    assert con[-1].dropped_ == [1] and con[-1].coef_full_[1] == 0
    grid = pd.DataFrame({"a": 0.0, "b": np.linspace(-2, 2, 9)})
    assert (np.diff(con.predict_proba(lr_frame(grid))[:, 1]) >= -1e-12).all()
