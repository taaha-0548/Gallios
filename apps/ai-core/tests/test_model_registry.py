"""Model registry + load-time integrity check (SPEC 3.3 / 7: load fails on hash mismatch)."""

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.ml import inference, registry


def test_manifest_matches_every_committed_model():
    view = registry.registry_view()
    assert {m["use_case"] for m in view["models"]} == {"bnpl", "car_loan", "home_loan", "sme_lending"}
    assert all(m["intact"] for m in view["models"]), view
    assert len(view["training_data"]["sha256"]) == 64


def test_models_endpoint():
    res = TestClient(app).get("/models")
    assert res.status_code == 200
    assert all(m["intact"] and m["model_variant"].endswith("_ml_v4") for m in res.json()["models"])


def test_tampered_model_is_refused(monkeypatch):
    manifest = json.loads(registry.MANIFEST_PATH.read_text())
    manifest["models"]["bnpl"]["artifact_sha256"] = "0" * 64  # registry no longer matches the file
    monkeypatch.setattr(registry, "load_manifest", lambda: manifest)
    inference._MODELS_CACHE.pop("bnpl", None)
    with pytest.raises(registry.ModelIntegrityError):
        inference.load_model_bundle("bnpl")


def test_enforcement_can_be_relaxed_for_retraining(monkeypatch):
    manifest = json.loads(registry.MANIFEST_PATH.read_text())
    manifest["models"]["car_loan"]["artifact_sha256"] = "0" * 64
    monkeypatch.setattr(registry, "load_manifest", lambda: manifest)
    monkeypatch.setenv("MODEL_INTEGRITY_ENFORCE", "false")
    inference._MODELS_CACHE.pop("car_loan", None)
    assert inference.load_model_bundle("car_loan")["features"]
