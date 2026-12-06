"""
AI Core API Test Suite
Covers: health, all 4 use cases (golden payloads), hard-stop scenarios,
degraded domain handling, response contract validation, and edge cases.
"""

import json
import os
import pytest
from pathlib import Path
from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

FIXTURES_DIR = Path(__file__).resolve().parent.parent.parent.parent / "packages" / "fixtures" / "aggregated"

def load_golden(use_case: str) -> dict:
    """Load a golden fixture and return the full request body."""
    path = FIXTURES_DIR / f"{use_case}_golden.json"
    with open(path) as f:
        return json.load(f)

REQUIRED_RESPONSE_KEYS = {"riskAssessment", "explanation", "reason"}
RISK_SEGMENTS = {"low_risk", "medium_risk", "high_risk", "declined"}


def assert_base_contract(data: dict):
    """Every /internal/score response must have these top-level keys."""
    assert REQUIRED_RESPONSE_KEYS.issubset(data.keys()), (
        f"Missing keys. Got: {list(data.keys())}"
    )
    assert isinstance(data["riskAssessment"], dict)
    assert isinstance(data["explanation"], str)
    assert isinstance(data["reason"], str)
    assert "riskSegment" in data["riskAssessment"], "riskAssessment must contain riskSegment"
    assert data["riskAssessment"]["riskSegment"] in RISK_SEGMENTS, (
        f"Unexpected riskSegment: {data['riskAssessment']['riskSegment']}"
    )
    assert isinstance(data["riskAssessment"].get("flags", []), list)


# ===========================================================================
# 1. Health Check
# ===========================================================================

class TestHealth:
    def test_health_returns_ok(self):
        response = client.get("/health")
        assert response.status_code == 200
        assert response.json() == {"status": "ok"}

    def test_health_is_not_authenticated(self):
        """Health endpoint must be publicly accessible — no auth required."""
        response = client.get("/health")
        assert response.status_code != 401


# ===========================================================================
# 2. Request Validation
# ===========================================================================

class TestRequestValidation:
    def test_missing_correlation_id_returns_422(self):
        response = client.post("/internal/score", json={
            "use_case": "bnpl",
            "aggregatedData": {}
        })
        assert response.status_code == 422

    def test_missing_use_case_returns_422(self):
        response = client.post("/internal/score", json={
            "correlationId": "test-val-1",
            "aggregatedData": {}
        })
        assert response.status_code == 422

    def test_missing_aggregated_data_returns_422(self):
        response = client.post("/internal/score", json={
            "correlationId": "test-val-2",
            "use_case": "bnpl"
        })
        assert response.status_code == 422

    def test_invalid_use_case_returns_500(self):
        """Unknown use_case hits the graph router and should return 500, not 422."""
        response = client.post("/internal/score", json={
            "correlationId": "test-val-3",
            "use_case": "unknown_product",
            "aggregatedData": {"degraded_domains": []}
        })
        assert response.status_code == 500

    def test_empty_aggregated_data_still_responds(self):
        """Minimal aggregatedData must not crash — degrade gracefully."""
        response = client.post("/internal/score", json={
            "correlationId": "test-val-4",
            "use_case": "bnpl",
            "aggregatedData": {"degraded_domains": []}
        })
        assert response.status_code == 200
        assert_base_contract(response.json())


# ===========================================================================
# 3. BNPL — Golden Payload
# ===========================================================================

class TestBnplGolden:
    def setup_method(self):
        self.golden = load_golden("bnpl")
        self.response = client.post("/internal/score", json={
            "correlationId": self.golden["correlationId"],
            "use_case": self.golden["use_case"],
            "aggregatedData": self.golden["aggregatedData"]
        })
        self.data = self.response.json()

    def test_status_200(self):
        assert self.response.status_code == 200

    def test_response_contract(self):
        assert_base_contract(self.data)

    def test_bnpl_specific_fields_present(self):
        ra = self.data["riskAssessment"]
        assert "creditScore" in ra, "BNPL must return creditScore"
        assert "riskSegment" in ra

    def test_not_declined_on_good_data(self):
        assert self.data["riskAssessment"]["riskSegment"] != "declined"

    def test_no_hard_stop_flags(self):
        flags = self.data["riskAssessment"].get("flags", [])
        hard_stop_flags = {"banking_degraded", "missing_critical_domain"}
        assert not hard_stop_flags.intersection(flags), (
            f"Unexpected hard-stop flags on good payload: {flags}"
        )

    def test_explanation_is_non_empty_string(self):
        assert len(self.data["explanation"]) > 0

    def test_reason_is_non_empty_string(self):
        assert len(self.data["reason"]) > 0


# ===========================================================================
# 4. Car Loan — Golden Payload
# ===========================================================================

class TestCarLoanGolden:
    def setup_method(self):
        self.golden = load_golden("car_loan")
        self.response = client.post("/internal/score", json={
            "correlationId": self.golden["correlationId"],
            "use_case": self.golden["use_case"],
            "aggregatedData": self.golden["aggregatedData"]
        })
        self.data = self.response.json()

    def test_status_200(self):
        assert self.response.status_code == 200

    def test_response_contract(self):
        assert_base_contract(self.data)

    def test_car_loan_specific_fields_present(self):
        ra = self.data["riskAssessment"]
        assert "creditScore" in ra, "Car loan must return creditScore"

    def test_not_declined_on_good_data(self):
        assert self.data["riskAssessment"]["riskSegment"] != "declined"

    def test_credit_score_positive(self):
        assert self.data["riskAssessment"]["creditScore"] > 0


# ===========================================================================
# 5. Home Loan — Golden Payload
# ===========================================================================

class TestHomeLoanGolden:
    def setup_method(self):
        self.golden = load_golden("home_loan")
        self.response = client.post("/internal/score", json={
            "correlationId": self.golden["correlationId"],
            "use_case": self.golden["use_case"],
            "aggregatedData": self.golden["aggregatedData"]
        })
        self.data = self.response.json()

    def test_status_200(self):
        assert self.response.status_code == 200

    def test_response_contract(self):
        assert_base_contract(self.data)

    def test_home_loan_specific_fields_present(self):
        ra = self.data["riskAssessment"]
        assert "debtBurdenRatio" in ra or "riskSegment" in ra, (
            "Home loan must return debtBurdenRatio or riskSegment"
        )

    def test_not_declined_on_good_data(self):
        assert self.data["riskAssessment"]["riskSegment"] != "declined"

    def test_debt_burden_ratio_range(self):
        """debtBurdenRatio must be between 0 and 1 if present."""
        ra = self.data["riskAssessment"]
        if "debtBurdenRatio" in ra:
            assert 0.0 <= ra["debtBurdenRatio"] <= 1.0, (
                f"debtBurdenRatio out of range: {ra['debtBurdenRatio']}"
            )


# ===========================================================================
# 6. SME Lending — Golden Payload
# ===========================================================================

class TestSmeLendingGolden:
    def setup_method(self):
        self.golden = load_golden("sme_lending")
        self.response = client.post("/internal/score", json={
            "correlationId": self.golden["correlationId"],
            "use_case": self.golden["use_case"],
            "aggregatedData": self.golden["aggregatedData"]
        })
        self.data = self.response.json()

    def test_status_200(self):
        assert self.response.status_code == 200

    def test_response_contract(self):
        assert_base_contract(self.data)

    def test_sme_specific_fields_present(self):
        ra = self.data["riskAssessment"]
        assert "smeCreditScore" in ra or "riskSegment" in ra, (
            "SME lending must return smeCreditScore or riskSegment"
        )

    def test_not_declined_on_good_data(self):
        assert self.data["riskAssessment"]["riskSegment"] != "declined"

    def test_sme_credit_score_positive(self):
        ra = self.data["riskAssessment"]
        if "smeCreditScore" in ra:
            assert ra["smeCreditScore"] > 0


# ===========================================================================
# 7. Hard Stop — Banking Degraded (all use cases)
# ===========================================================================

class TestBankingDegradedHardStop:
    """
    SRS §4.3: When banking is in degraded_domains for any use case that requires it,
    the system MUST return riskSegment=declined and creditScore=0 (or smeCreditScore=0).
    """

    @pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
    def test_banking_degraded_returns_declined(self, use_case):
        response = client.post("/internal/score", json={
            "correlationId": f"hardstop-banking-{use_case}",
            "use_case": use_case,
            "aggregatedData": {"degraded_domains": ["banking"]}
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        assert data["riskAssessment"]["riskSegment"] == "declined", (
            f"Expected declined for banking-degraded {use_case}, got: "
            f"{data['riskAssessment']['riskSegment']}"
        )

    @pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
    def test_banking_degraded_score_is_zero(self, use_case):
        response = client.post("/internal/score", json={
            "correlationId": f"hardstop-score-{use_case}",
            "use_case": use_case,
            "aggregatedData": {"degraded_domains": ["banking"]}
        })
        data = response.json()
        ra = data["riskAssessment"]
        # BNPL/car/home use creditScore; SME uses smeCreditScore
        score = ra.get("creditScore") or ra.get("smeCreditScore", 0)
        assert score == 0, (
            f"Score must be 0 when banking is degraded for {use_case}, got {score}"
        )


# ===========================================================================
# 8. Hard Stop — Car Loan: FBR degraded
# ===========================================================================

class TestCarLoanFbrDegradedHardStop:
    def test_fbr_degraded_returns_declined(self):
        """Car loan treats missing FBR as missing critical domain → declined."""
        response = client.post("/internal/score", json={
            "correlationId": "hardstop-fbr-car",
            "use_case": "car_loan",
            "aggregatedData": {"degraded_domains": ["fbr"]}
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        assert data["riskAssessment"]["riskSegment"] == "declined"
        assert "missing_critical_domain" in data["riskAssessment"]["flags"]


# ===========================================================================
# 9. Partial Degradation — Non-Banking Domains
# ===========================================================================

class TestPartialDegradation:
    def test_bnpl_telco_degraded_still_scores(self):
        """BNPL with telco missing should still return a score (not declined)."""
        golden = load_golden("bnpl")
        agg = dict(golden["aggregatedData"])
        agg["degraded_domains"] = ["telco"]
        agg.pop("telco", None)

        response = client.post("/internal/score", json={
            "correlationId": "partial-bnpl-no-telco",
            "use_case": "bnpl",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        # Should not be hard-stopped just because telco is missing
        assert data["riskAssessment"]["riskSegment"] != "declined"

    def test_home_loan_investment_degraded_still_scores(self):
        """Home loan with investment domain degraded should still return a result."""
        golden = load_golden("home_loan")
        agg = dict(golden["aggregatedData"])
        agg["degraded_domains"] = ["investment"]
        agg.pop("investment", None)

        response = client.post("/internal/score", json={
            "correlationId": "partial-home-no-investment",
            "use_case": "home_loan",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        assert_base_contract(response.json())

    def test_sme_ecommerce_degraded_still_scores(self):
        """SME with ecommerce degraded should not hard-stop."""
        golden = load_golden("sme_lending")
        agg = dict(golden["aggregatedData"])
        agg["degraded_domains"] = ["ecommerce"]
        agg.pop("ecommerce", None)

        response = client.post("/internal/score", json={
            "correlationId": "partial-sme-no-ecommerce",
            "use_case": "sme_lending",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        assert_base_contract(response.json())


# ===========================================================================
# 10. All domains degraded
# ===========================================================================

class TestAllDomainsDegraded:
    @pytest.mark.parametrize("use_case,all_domains", [
        ("bnpl", ["banking", "wallet", "bureau", "telco"]),
        ("car_loan", ["banking", "bureau", "fbr"]),
        ("home_loan", ["banking", "bureau", "fbr", "utility", "investment"]),
        ("sme_lending", ["banking", "bureau", "fbr", "ecommerce", "utility"]),
    ])
    def test_all_domains_degraded_returns_declined(self, use_case, all_domains):
        response = client.post("/internal/score", json={
            "correlationId": f"all-degraded-{use_case}",
            "use_case": use_case,
            "aggregatedData": {"degraded_domains": all_domains}
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        assert data["riskAssessment"]["riskSegment"] == "declined"


# ===========================================================================
# 11. Response schema — riskAssessment field types
# ===========================================================================

class TestRiskAssessmentFieldTypes:
    @pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
    def test_risk_segment_is_valid_string(self, use_case):
        golden = load_golden(use_case)
        response = client.post("/internal/score", json={
            "correlationId": golden["correlationId"],
            "use_case": golden["use_case"],
            "aggregatedData": golden["aggregatedData"]
        })
        data = response.json()
        segment = data["riskAssessment"]["riskSegment"]
        assert segment in RISK_SEGMENTS

    @pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
    def test_flags_is_list(self, use_case):
        golden = load_golden(use_case)
        response = client.post("/internal/score", json={
            "correlationId": golden["correlationId"],
            "use_case": golden["use_case"],
            "aggregatedData": golden["aggregatedData"]
        })
        flags = response.json()["riskAssessment"].get("flags", [])
        assert isinstance(flags, list)

    @pytest.mark.parametrize("use_case", ["bnpl", "car_loan", "home_loan", "sme_lending"])
    def test_explanation_is_string(self, use_case):
        golden = load_golden(use_case)
        response = client.post("/internal/score", json={
            "correlationId": golden["correlationId"],
            "use_case": golden["use_case"],
            "aggregatedData": golden["aggregatedData"]
        })
        assert isinstance(response.json()["explanation"], str)


# ===========================================================================
# 12. Correlation ID passthrough (idempotency check)
# ===========================================================================

class TestCorrelationId:
    def test_same_payload_twice_returns_consistent_segment(self):
        """
        Two identical requests must return the same riskSegment.
        (Redis caching lives in Platform Core; AI Core itself must be deterministic.)
        """
        payload = {
            "correlationId": "idem-test-001",
            "use_case": "bnpl",
            "aggregatedData": load_golden("bnpl")["aggregatedData"]
        }
        r1 = client.post("/internal/score", json=payload).json()
        r2 = client.post("/internal/score", json=payload).json()

        assert r1["riskAssessment"]["riskSegment"] == r2["riskAssessment"]["riskSegment"]
        assert r1["reason"] == r2["reason"]


# ===========================================================================
# 13. Shariah and Deterministic Math Features
# ===========================================================================

class TestShariahAndDeterministicScoring:
    def test_bnpl_shariah_features_and_flags(self):
        """Verify BNPL Shariah compliance flags and LCR/utilization decay outputs."""
        golden = load_golden("bnpl")
        # Mutate to force high p2p share and high utilization
        agg = dict(golden["aggregatedData"])
        # Sadapay wallet high p2p
        sadapay_wallet = agg["wallet"]["institutions"][1]["features"]["wallets"][0]
        sadapay_wallet["p2pShare"] = 0.85
        # Bureau high utilization
        agg["bureau"]["institutions"][0]["features"]["utilizationRatio"] = 0.75
        
        response = client.post("/internal/score", json={
            "correlationId": "shariah-bnpl-test",
            "use_case": "bnpl",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        
        flags = data["riskAssessment"]["flags"]
        assert "high_p2p_transfer_velocity" in flags
        assert "high_interest_riba_exposure" in flags

    def test_car_loan_shariah_features_and_flags(self):
        """Verify Car Loan auto experience and asset buffer flags."""
        golden = load_golden("car_loan")
        agg = dict(golden["aggregatedData"])
        # Ensure secured auto loan is present
        agg["bureau"]["institutions"][0]["features"]["securedAutoLoanPresent"] = True
        # Ensure high savings balances
        agg["banking"]["institutions"][0]["features"]["fixedDeposits"] = [{"principalAmount": 5000000}]
        # vehicleDetails price vs deposit
        # SBP requires at least 30% down (LTV <= 0.70); 35% keeps this applicant compliant.
        agg["vehicleDetails"] = {"vehiclePrice": 2000000, "downPaymentAmount": 700000}
        
        response = client.post("/internal/score", json={
            "correlationId": "shariah-car-test",
            "use_case": "car_loan",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        
        flags = data["riskAssessment"]["flags"]
        assert "auto_loan_experience_detected" in flags
        assert "strong_liquid_collateral_reserve" in flags

    def test_home_loan_shariah_features_and_flags(self):
        """Verify Home Loan co-ownership assets and residency connection flags."""
        golden = load_golden("home_loan")
        agg = dict(golden["aggregatedData"])
        # High investment dividend and low volatility band
        agg["investment"]["institutions"][0]["features"]["dividendIncome12m"] = 500000
        agg["investment"]["institutions"][0]["features"]["volatilityBand"] = "low"
        # Multiple utilities
        agg["utility"]["institutions"].append({
            "institutionId": "kelectric",
            "holderStatus": {"accountMatch": True, "sharingAllowed": True},
            "features": {
                "connections": [
                    {"utilityType": "electric", "avgMonthlyBill": 12000, "paymentOnTimeRate12m": 0.98}
                ]
            }
        })
        
        response = client.post("/internal/score", json={
            "correlationId": "shariah-home-test",
            "use_case": "home_loan",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        
        flags = data["riskAssessment"]["flags"]
        assert "productive_dividend_income_detected" in flags
        assert "stable_residency_multiple_utilities" in flags

    def test_sme_lending_shariah_features_and_flags(self):
        """Verify SME supplier trust, active taxpayer status, and trade verification."""
        golden = load_golden("sme_lending")
        agg = dict(golden["aggregatedData"])
        # High AP overdue aging
        agg["applicantFinancials"]["apAging"]["days90Plus"] = 2000000
        # salesTaxRegistered true
        agg["fbr"]["institutions"][0]["features"]["salesTaxRegistered"] = True
        
        response = client.post("/internal/score", json={
            "correlationId": "shariah-sme-test",
            "use_case": "sme_lending",
            "aggregatedData": agg
        })
        assert response.status_code == 200
        data = response.json()
        assert_base_contract(data)
        
        flags = data["riskAssessment"]["flags"]
        assert "high_ap_supplier_overdue_delay" in flags
        assert "gst_taxpayer_verified" in flags
