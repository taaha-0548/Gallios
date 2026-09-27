"""
Unit Tests for ML Scoring Engine & Agent Integration
"""

import pytest
from app.ml.entity_engine import extract_runtime_entities
from app.ml.inference import predict_risk_and_score
from app.scoring.bnpl_agent import run_bnpl_scoring
from app.scoring.car_loan_agent import run_car_loan_scoring
from app.scoring.home_loan_agent import run_home_loan_scoring
from app.scoring.sme_lending_agent import run_sme_lending_scoring


@pytest.fixture
def mock_aggregated_data():
    return {
        "correlation_id": "test-uuid-12345",
        "degraded_domains": [],
        "loanContext": {
            "declaredMonthlyIncomePKR": 150000,
            "requestedAmountPKR": 50000,
            "requestedTenureMonths": 12,
        },
        "banking": {
            "rollup": {
                "monthlyIncomeEstimate": 150000,
                "monthlyDebtService": 20000,
                "totalBalance": 300000,
            },
            "institutions": [
                {
                    "holderStatus": {"sharingAllowed": True},
                    "features": {
                        "accounts": [
                            {
                                "monthsOfHistory": 36,
                                "avgMonthlyInflow": 150000,
                                "avgMonthlyOutflow": 80000,
                            }
                        ]
                    },
                }
            ],
        },
        "bureau": {
            "institutions": [
                {
                    "holderStatus": {"sharingAllowed": True},
                    "features": {
                        "score": 750,
                        "utilizationRatio": 0.25,
                        "delinquencies30d": 0,
                        "delinquencies90d": 0,
                        "activeDefaults": 0,
                        "totalOutstanding": 50000,
                    },
                }
            ]
        },
        "wallet": {
            "rollup": {
                "totalAvgMonthlyInflow": 20000,
                "totalAvgMonthlyOutflow": 10000,
            }
        },
        "telco": {
            "institutions": [
                {
                    "holderStatus": {"sharingAllowed": True},
                    "features": {
                        "tenureMonths": 36,
                        "billPaymentOnTimeRate12m": 0.98,
                    },
                }
            ]
        },
        "utility": {
            "institutions": [
                {
                    "holderStatus": {"sharingAllowed": True},
                    "features": {
                        "connections": [
                            {"paymentOnTimeRate12m": 0.95, "tenureMonths": 24}
                        ]
                    },
                }
            ]
        },
        "fbr": {
            "institutions": [
                {
                    "holderStatus": {"sharingAllowed": True},
                    "features": {
                        "filingStatus": "compliant",
                        "declaredAnnualIncome": 1800000,
                    },
                }
            ]
        },
        "vehicleDetails": {
            "vehiclePrice": 3000000,
            "downPaymentAmount": 600000,
        },
        "propertyDetails": {
            "propertyValue": 15000000,
        },
        "applicantFinancials": {
            "shareholderEquity": 5000000,
            "totalLiabilities": 2000000,
            "totalRevenue": 20000000,
            "netProfit": 2400000,
            "operatingCashFlow": 3000000,
        },
    }


def test_entity_engine_extraction(mock_aggregated_data):
    entities = extract_runtime_entities(mock_aggregated_data, "bnpl")
    assert entities["monthly_income"] == 150000
    assert entities["dbr"] > 0.0
    assert entities["credit_utilization"] == 0.25
    assert entities["payment_success_rate"] > 0.90


def test_ml_inference_bnpl(mock_aggregated_data):
    res = predict_risk_and_score("bnpl", mock_aggregated_data)
    assert 300 <= res["creditScore"] <= 900
    assert 0.0 <= res["defaultProbability"] <= 1.0
    assert res["riskSegment"] in ["low_risk", "medium_risk", "high_risk"]
    assert "riskIncreasingFactors" in res
    assert "riskReducingFactors" in res


def test_agent_bnpl_scoring(mock_aggregated_data):
    res = run_bnpl_scoring(mock_aggregated_data)
    score = res["hybrid_score"]
    assert 300 <= score["creditScore"] <= 900
    assert 0.0 <= score["defaultProbability"] <= 1.0
    assert score["riskSegment"] in ["low_risk", "medium_risk", "high_risk"]


def test_agent_car_loan_scoring(mock_aggregated_data):
    res = run_car_loan_scoring(mock_aggregated_data)
    score = res["hybrid_score"]
    assert 300 <= score["creditScore"] <= 900
    assert score["recommendedLoanTenure"] in ["60_months", "36_months", None]


def test_agent_home_loan_scoring(mock_aggregated_data):
    res = run_home_loan_scoring(mock_aggregated_data)
    score = res["hybrid_score"]
    assert 300 <= score["creditScore"] <= 900
    assert "explainableDecisionFactors" in score


def test_agent_sme_lending_scoring(mock_aggregated_data):
    res = run_sme_lending_scoring(mock_aggregated_data)
    score = res["hybrid_score"]
    assert 300 <= score["smeCreditScore"] <= 900
    assert 0 <= score["businessHealthScore"] <= 100


def test_hard_stop_declined(mock_aggregated_data):
    # Trigger hard stop: active default
    mock_aggregated_data["bureau"]["institutions"][0]["features"]["activeDefaults"] = 1
    res = run_bnpl_scoring(mock_aggregated_data)
    assert res["hybrid_score"]["creditScore"] == 0
    assert res["hybrid_score"]["riskSegment"] == "declined"
