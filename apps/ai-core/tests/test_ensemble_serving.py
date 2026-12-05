"""v2 stacked-ensemble serving: payload mapping, consent, scorecard anchoring, risk direction."""

import json
import math
from pathlib import Path

import pytest

from app.ml import inference
from app.ml.feature_mapper import SERVING_FEATURES, payload_to_row

FIXTURES = next((d / "packages" / "fixtures" / "aggregated" for d in Path(__file__).resolve().parents
                 if (d / "packages" / "fixtures" / "aggregated").exists()), Path("/nonexistent"))
pytestmark = pytest.mark.skipif(not FIXTURES.exists(), reason="golden fixtures not available (e.g. in the service image)")
USE_CASES = ["bnpl", "car_loan", "home_loan", "sme_lending"]

LOAN = {
    "bnpl": {"declaredMonthlyIncomePKR": 300000, "requestedAmountPKR": 60000, "requestedTenureMonths": 6},
    "car_loan": {"declaredMonthlyIncomePKR": 400000, "requestedAmountPKR": 2400000, "requestedTenureMonths": 60},
    "home_loan": {"declaredMonthlyIncomePKR": 600000, "requestedAmountPKR": 12000000, "requestedTenureMonths": 240},
    "sme_lending": {"declaredMonthlyIncomePKR": 0, "requestedAmountPKR": 15000000, "requestedTenureMonths": 36},
}


def golden(uc: str) -> dict:
    agg = json.loads((FIXTURES / f"{uc}_golden.json").read_text())["aggregatedData"]
    agg["loanContext"] = dict(LOAN[uc])
    if uc == "car_loan":
        agg["vehicleDetails"] = {"vehiclePrice": 3000000, "downPaymentAmount": 600000}
    return agg


@pytest.mark.parametrize("uc", USE_CASES)
def test_mapper_covers_every_serving_feature(uc):
    row = payload_to_row(golden(uc), uc)
    assert set(SERVING_FEATURES[uc]) <= set(row.columns)
    present = [f for f in SERVING_FEATURES[uc] if not (isinstance(row[f].iloc[0], float) and math.isnan(row[f].iloc[0]))]
    assert len(present) >= 0.6 * len(SERVING_FEATURES[uc]), f"too few features mapped for {uc}: {present}"


@pytest.mark.parametrize("uc", USE_CASES)
def test_golden_payload_scores_with_ensemble(uc):
    res = inference.predict_risk_and_score(uc, golden(uc))
    assert res["modelType"] == "stacked_ensemble"
    assert 0.0 < res["defaultProbability"] < 1.0
    assert 300 <= res["creditScore"] <= 900
    assert res["riskSegment"] in {"low_risk", "medium_risk", "high_risk"}
    assert isinstance(res["riskIncreasingFactors"], list) and isinstance(res["riskReducingFactors"], list)


def test_unconsented_bureau_is_not_used():
    agg = golden("bnpl")
    agg["bureau"]["institutions"][0]["holderStatus"]["sharingAllowed"] = False
    row = payload_to_row(agg, "bnpl")
    for f in ("fe__ext_score_mean", "bureau__active_utilization", "bureau__tradelines_active"):
        assert math.isnan(row[f].iloc[0])


def test_threshold_pd_maps_to_medium_risk_floor():
    assert inference._score_from_pd(0.2, 0.2) == 560
    assert inference._score_from_pd(0.05, 0.2) > 560 > inference._score_from_pd(0.5, 0.2)
    assert inference.segment_for(inference._score_from_pd(0.5, 0.2)) == "high_risk"


def _pd(uc, agg):
    return inference.predict_risk_and_score(uc, agg)["defaultProbability"]


def test_bnpl_worse_bureau_raises_pd():
    good, bad = golden("bnpl"), golden("bnpl")
    bf = bad["bureau"]["institutions"][0]["features"]
    bf.update({"score": 380, "utilizationRatio": 0.95, "maxDaysPastDue": 60, "delinquencies30d": 3})
    good["bureau"]["institutions"][0]["features"].update({"score": 820, "utilizationRatio": 0.1})
    assert _pd("bnpl", bad) > _pd("bnpl", good)


def test_home_higher_debt_burden_raises_pd():
    low, high = golden("home_loan"), golden("home_loan")
    low["loanContext"]["requestedAmountPKR"] = 3000000
    high["loanContext"]["requestedAmountPKR"] = 40000000
    high["banking"]["rollup"]["monthlyDebtService"] = 250000
    high["banking"]["institutions"][0]["features"]["monthlyDebtService"] = 250000
    assert _pd("home_loan", high) > _pd("home_loan", low)


def test_car_higher_ltv_raises_pd():
    low, high = golden("car_loan"), golden("car_loan")
    low["vehicleDetails"] = {"vehiclePrice": 3000000, "downPaymentAmount": 1800000}
    high["vehicleDetails"] = {"vehiclePrice": 3000000, "downPaymentAmount": 150000}
    assert _pd("car_loan", high) > _pd("car_loan", low)


@pytest.mark.parametrize("uc", ["bnpl", "car_loan", "home_loan"])
def test_constrained_features_are_monotone_in_pd(uc):
    """Monotone constraints + non-negative stacking: sweeping a constrained feature over its training range
    never moves the PD against the constraint's direction."""
    import numpy as np
    import pandas as pd

    from app.ml.feature_mapper import SERVING_MONOTONE

    model = inference.load_model_bundle(uc)["model"]
    base = payload_to_row(golden(uc), uc)
    for feat, sign in SERVING_MONOTONE[uc].items():
        lo, hi = model.ood.lo_.get(feat), model.ood.hi_.get(feat)
        if lo is None or not np.isfinite(lo) or not np.isfinite(hi) or hi <= lo:
            continue
        grid = np.linspace(lo, hi, 15)
        rows = pd.concat([base.assign(**{feat: v}) for v in grid], ignore_index=True)
        pd_ = model.predict_proba(rows)
        steps = np.diff(pd_) * sign
        assert (steps >= -1e-6).all(), f"{uc}:{feat} not monotone: {pd_.round(4)}"


@pytest.mark.parametrize("uc", USE_CASES)
def test_diagnostics_reported_for_typical_applicant(uc):
    diag = inference.predict_risk_and_score(uc, golden(uc))["modelDiagnostics"]
    assert {"outOfDistribution", "lowInputCoverage", "inputCoverage", "reconstructionError"} <= set(diag)
    assert diag["lowInputCoverage"] is False


def test_extreme_profile_is_flagged_out_of_distribution():
    agg = golden("bnpl")
    agg["loanContext"].update({"declaredMonthlyIncomePKR": 9e9, "requestedAmountPKR": 9e10})
    agg["banking"]["rollup"]["monthlyIncomeEstimate"] = 9e9
    bf = agg["bureau"]["institutions"][0]["features"]
    bf.update({"totalOutstanding": 9e12, "openTradelines": 400, "inquiriesLast90d": 300, "maxDaysPastDue": 5000})
    res = inference.predict_risk_and_score("bnpl", agg)
    assert res["modelDiagnostics"]["outOfDistribution"] is True
    assert "model_out_of_distribution" in inference.diagnostic_flags(res)


def test_missing_domains_raise_low_coverage_flag():
    agg = {"loanContext": dict(LOAN["home_loan"])}
    res = inference.predict_risk_and_score("home_loan", agg)
    assert res["modelDiagnostics"]["lowInputCoverage"] is True
    assert "model_low_input_coverage" in inference.diagnostic_flags(res)


def test_bundle_records_training_provenance():
    for uc in USE_CASES:
        b = inference.load_model_bundle(uc)
        assert b["model_type"] == "stacked_ensemble"
        assert b["features"] == SERVING_FEATURES[uc]
        assert len(b["training_data"]["sha256"]) == 64
        assert 0.0 < b["threshold"] < 1.0
