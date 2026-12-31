"""
Scoring engine: ML first, rules as the fallback (app/scoring/engine.py).

Uses the repo's golden payloads (packages/fixtures/aggregated); skipped where they are not available (e.g. in the
service image, which does not carry them).
"""

import copy
import json
from pathlib import Path

import pytest

from app.ml import inference
from app.ml.inference import predict_risk_and_score, probability_to_score
from app.scoring import engine

FIXTURES = next((d / "packages" / "fixtures" / "aggregated" for d in Path(__file__).resolve().parents
                 if (d / "packages" / "fixtures" / "aggregated").exists()), Path("/nonexistent"))
needs_fixtures = pytest.mark.skipif(not FIXTURES.exists(), reason="golden fixtures not available")


def golden(use_case: str) -> dict:
    data = json.loads((FIXTURES / f"{use_case}_golden.json").read_text())
    return data.get("aggregatedData", data)


def with_loan(base: dict, **loan) -> dict:
    payload = copy.deepcopy(base)
    payload.setdefault("loanContext", {}).update(loan)
    return payload


# The platform merges the applicant's loan request (loanContext, vehicleDetails) into aggregatedData before scoring
# (platform-core aggregation.service.ts); the golden connector payloads carry only the data holders' part.
APPLICATION = {
    "bnpl": {"loanContext": {"requestedAmountPKR": 60_000, "requestedTenureMonths": 6, "declaredMonthlyIncomePKR": 320_000}},
    "car_loan": {"loanContext": {"requestedAmountPKR": 3_500_000, "requestedTenureMonths": 60, "declaredMonthlyIncomePKR": 400_000},
                 "vehicleDetails": {"vehiclePricePKR": 5_000_000, "downPaymentPKR": 1_500_000}},
}


def application(use_case: str) -> dict:
    """A complete application: the golden connector payload plus the loan request the platform adds."""
    payload = copy.deepcopy(golden(use_case))
    for key, value in APPLICATION.get(use_case, {}).items():
        payload.setdefault(key, {}).update(value)
    return payload


def hybrid(result: dict) -> dict:
    return result["hybrid_score"]


@pytest.fixture(autouse=True)
def default_mode(monkeypatch):
    monkeypatch.setenv("SCORING_ENGINE", "ml")


# ── the model itself ──────────────────────────────────────────────────────────

def test_score_calibration_is_anchored_at_the_population_odds():
    pdo = inference._DEFAULT_PDO                    # stacked-ensemble bundles anchor their threshold instead (560)
    p_population = 1.0 / (1.0 + pdo["base_odds"])
    assert probability_to_score(p_population, pdo) == 600
    assert probability_to_score(0.02, pdo) > probability_to_score(0.10, pdo)          # riskier, lower score
    assert 300 <= probability_to_score(0.9999, pdo) <= probability_to_score(0.0001, pdo) <= 900


@needs_fixtures
def test_model_ignores_the_currency_of_the_amounts():
    """The model scores ratios. The same application in amounts ten times as large must score identically."""
    base = golden("car_loan")
    small = predict_risk_and_score("car_loan", with_loan(base, declaredMonthlyIncomePKR=150_000, requestedAmountPKR=1_000_000, requestedTenureMonths=36))
    scaled = copy.deepcopy(base)
    money = ("monthlyIncomeEstimate", "monthlyDebtService")
    scaled["banking"]["rollup"] = {k: (v * 10 if k in money else v) for k, v in scaled["banking"]["rollup"].items()}
    big = predict_risk_and_score("car_loan", with_loan(scaled, declaredMonthlyIncomePKR=1_500_000, requestedAmountPKR=10_000_000, requestedTenureMonths=36))
    assert small["entities"]["dbr"] == pytest.approx(big["entities"]["dbr"], rel=1e-6)
    assert small["creditScore"] == big["creditScore"]


@needs_fixtures
def test_a_heavier_debt_burden_lowers_the_score():
    # home loan: the car model has no income-based input (the L&T book records no income)
    base = golden("home_loan")
    light = predict_risk_and_score("home_loan", with_loan(base, declaredMonthlyIncomePKR=600_000, requestedAmountPKR=3_000_000, requestedTenureMonths=240))
    heavy = predict_risk_and_score("home_loan", with_loan(base, declaredMonthlyIncomePKR=600_000, requestedAmountPKR=60_000_000, requestedTenureMonths=240))
    assert heavy["entities"]["dbr"] > light["entities"]["dbr"]
    assert heavy["creditScore"] < light["creditScore"]


# ── the engine ────────────────────────────────────────────────────────────────

@needs_fixtures
@pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
def test_ml_is_the_default_and_the_result_says_so(use_case):
    h = hybrid(engine.run_scoring(use_case, application(use_case)))
    assert h["scoringEngine"] == "ml"
    assert h["modelVersion"] == inference.load_model_bundle(use_case)["version"]
    assert all(engine.FLAG_CODE.match(f) for f in h["flags"])           # codes only: the portal maps flags by code


@needs_fixtures
def test_a_rules_fallback_keeps_the_compliance_flags_the_model_agent_raised(monkeypatch):
    """Without a loan request the model and the rules disagree and the rules decide; the Shariah and P2P checks the
    ML agent ran on the same data must still reach the portal."""
    agg = golden("bnpl")
    agg["wallet"]["institutions"][1]["features"]["wallets"][0]["p2pShare"] = 0.85
    monkeypatch.setitem(engine.ML, "bnpl", lambda a: {"reason": "ml", "hybrid_score": {
        "riskSegment": "high_risk", "creditScore": 450, "flags": ["high_p2p_transfer_velocity", "Not a code"]}})
    monkeypatch.setattr(engine, "check_input_ranges", lambda uc, a: (True, []))
    h = hybrid(engine.run_scoring("bnpl", agg))                       # rules say low risk, the stub says high
    assert h["scoringEngine"] == "rules_fallback"
    assert "high_p2p_transfer_velocity" in h["flags"] and "model_disagrees_with_rules" in h["flags"]
    assert all(engine.FLAG_CODE.match(f) for f in h["flags"])


@needs_fixtures
def test_rules_mode_does_not_consult_the_model(monkeypatch):
    monkeypatch.setenv("SCORING_ENGINE", "rules")
    monkeypatch.setitem(engine.ML, "car_loan", lambda agg: pytest.fail("the model must not be called in rules mode"))
    assert hybrid(engine.run_scoring("car_loan", golden("car_loan")))["scoringEngine"] == "rules"


@needs_fixtures
def test_shadow_mode_decides_with_the_rules_and_attaches_the_model(monkeypatch):
    monkeypatch.setenv("SCORING_ENGINE", "shadow")
    h = hybrid(engine.run_scoring("car_loan", golden("car_loan")))
    assert h["scoringEngine"] == "rules"
    assert h["shadow"]["engine"] == "ml" and "creditScore" in h["shadow"]


@needs_fixtures
def test_a_rule_based_hard_stop_stands():
    payload = with_loan(golden("car_loan"), declaredMonthlyIncomePKR=60_000, requestedAmountPKR=3_000_000, requestedTenureMonths=36)
    h = hybrid(engine.run_scoring("car_loan", payload))
    assert h["riskSegment"] == "declined" and h["scoringEngine"] == "rules"


@needs_fixtures
def test_inputs_outside_the_training_range_fall_back_to_the_rules():
    payload = golden("car_loan")
    payload["bureau"]["institutions"][0]["features"]["utilizationRatio"] = 3.5
    h = hybrid(engine.run_scoring("car_loan", payload))
    assert h["scoringEngine"] == "rules_fallback" and "model_input_out_of_range" in h["flags"]


@needs_fixtures
def test_a_model_failure_falls_back_to_the_rules(monkeypatch):
    monkeypatch.setitem(engine.ML, "car_loan", lambda agg: (_ for _ in ()).throw(RuntimeError("boom")))
    result = engine.run_scoring("car_loan", golden("car_loan"))
    assert hybrid(result)["scoringEngine"] == "rules_fallback" and "scored_by_rules_fallback" in hybrid(result)["flags"]
    assert result["reason"] == "rules_fallback"


@needs_fixtures
def test_a_two_segment_disagreement_falls_back_to_the_rules(monkeypatch):
    rules = {"hybrid_score": {"creditScore": 500, "riskSegment": "high_risk", "flags": []}, "reason": "model_assessment"}
    model = {"hybrid_score": {"creditScore": 800, "riskSegment": "low_risk", "flags": []}, "reason": "ml_model_assessment"}
    monkeypatch.setitem(engine.RULES, "bnpl", lambda agg: copy.deepcopy(rules))
    monkeypatch.setitem(engine.ML, "bnpl", lambda agg: copy.deepcopy(model))
    h = hybrid(engine.run_scoring("bnpl", golden("bnpl")))
    assert h["scoringEngine"] == "rules_fallback" and "model_disagrees_with_rules" in h["flags"]


def test_sentences_the_model_writes_are_kept_out_of_the_flag_list():
    result = engine._tidy_ml({"hybrid_score": {"flags": ["elevated_dti", "Debt burden ratio 42% raises the estimated default risk"]}, "reason": "x"})
    h = result["hybrid_score"]
    assert h["flags"] == ["elevated_dti"]
    assert h["explainableDecisionFactors"] == ["Debt burden ratio 42% raises the estimated default risk"]
