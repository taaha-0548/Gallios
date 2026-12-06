"""SBP regulatory ceilings and the amortised instalment (docs/SBP_REGULATORY_ALIGNMENT.md)."""
import pytest

from app.config.emi import annual_markup, estimate_emi
from app.config.sbp_limits import SBP_LIMITS
from app.scoring.rules.car_loan_agent import run_car_loan_scoring as car
from app.scoring.rules.home_loan_agent import run_home_loan_scoring as home


def _agg(income, ctx, **extra):
    return {
        "loanContext": ctx,
        "degraded_domains": [],
        "banking": {"rollup": {"monthlyIncomeEstimate": income, "monthlyDebtService": 0}, "institutions": []},
        "bureau": {"institutions": []},
        "fbr": {"institutions": []},
        **extra,
    }


def _ctx(amount, tenure):
    return {"requestedAmountPKR": amount, "declaredMonthlyIncomePKR": 0, "requestedTenureMonths": tenure}


def _veh(**kw):
    return {"vehiclePrice": 4_000_000, "downPaymentAmount": 1_200_000, **kw}


def _score(result):
    return result.get("hybrid_score", result)


def test_limits_file_has_sources():
    for section in ("consumer", "auto", "housing", "sme"):
        assert SBP_LIMITS[section]["source"]
    assert SBP_LIMITS["consumer"]["dbr_cap"] == 0.40
    assert SBP_LIMITS["auto"]["max_ltv"] == pytest.approx(1 - SBP_LIMITS["auto"]["min_down_payment"])


def test_emi_is_amortised_and_bnpl_stays_flat():
    assert estimate_emi(3_000_000, 60, "car_loan") > 3_000_000 / 60
    assert estimate_emi(3_000_000, 60, "car_loan") == pytest.approx(71_370, rel=0.01)
    assert annual_markup("bnpl") == 0.0
    assert estimate_emi(120_000, 12, "bnpl") == pytest.approx(10_000)
    assert estimate_emi(0, 12, "car_loan") == 0.0 and estimate_emi(1000, 0, "car_loan") == 0.0


def test_car_declined_above_sbp_dbr_cap():
    r = _score(car(_agg(300_000, _ctx(6_480_000, 48), vehicleDetails=_veh(vehiclePrice=9_000_000, downPaymentAmount=4_000_000))))
    assert r["riskSegment"] == "declined" and "sbp_dbr_cap" in r["flags"]


def test_car_declined_below_30_percent_down():
    r = _score(car(_agg(500_000, _ctx(3_200_000, 60), vehicleDetails=_veh(downPaymentAmount=800_000))))
    assert r["riskSegment"] == "declined" and "sbp_min_down_payment" in r["flags"]


def test_car_at_exactly_30_percent_down_is_allowed():
    r = _score(car(_agg(500_000, _ctx(2_800_000, 48), vehicleDetails=_veh())))
    assert r["riskSegment"] != "declined"


def test_imported_vehicle_declined():
    r = _score(car(_agg(500_000, _ctx(2_800_000, 48), vehicleDetails=_veh(isImported=True))))
    assert r["riskSegment"] == "declined" and "imported_vehicle" in r["flags"]


def test_engine_capacity_drives_tenor_cap():
    big = _score(car(_agg(500_000, _ctx(2_800_000, 48), vehicleDetails=_veh(engineCapacityCC=1300))))
    assert "tenure_exceeds_sbp_max" in big["flags"] and big["recommendedLoanTenure"] == "36_months"
    small = _score(car(_agg(500_000, _ctx(2_800_000, 60), vehicleDetails=_veh(engineCapacityCC=800))))
    assert "tenure_exceeds_sbp_max" not in small["flags"]
    unknown = _score(car(_agg(500_000, _ctx(2_800_000, 48), vehicleDetails=_veh())))
    assert "engine_capacity_unknown" in unknown["flags"]


def test_auto_limit_flag_over_3m():
    r = _score(car(_agg(900_000, _ctx(3_500_000, 48), vehicleDetails=_veh(vehiclePrice=5_000_000, downPaymentAmount=1_500_000))))
    assert "auto_limit_exceeds_sbp_cap" in r["flags"]


def test_home_ltv_uses_requested_amount():
    # 0.95 breaks both the platform policy (0.85) and SBP's 90:10.
    over = _score(home(_agg(800_000, _ctx(19_000_000, 240), propertyDetails={"propertyValue": 20_000_000})))
    assert over["riskSegment"] == "declined" and "sbp_max_ltv" in over["flags"]
    # 0.88 is within SBP's ceiling but above the stricter platform policy: declined without the SBP flag.
    policy = _score(home(_agg(800_000, _ctx(17_600_000, 240), propertyDetails={"propertyValue": 20_000_000})))
    assert policy["riskSegment"] == "declined" and "sbp_max_ltv" not in policy["flags"]
    ok = _score(home(_agg(800_000, _ctx(14_000_000, 240), propertyDetails={"propertyValue": 20_000_000})))
    assert ok["loanToValueRatio"] == pytest.approx(0.7) and ok["riskSegment"] != "declined"


def test_home_tenor_flag_over_30_years():
    r = _score(home(_agg(800_000, _ctx(10_000_000, 400), propertyDetails={"propertyValue": 20_000_000})))
    assert "tenure_exceeds_sbp_max" in r["flags"]
