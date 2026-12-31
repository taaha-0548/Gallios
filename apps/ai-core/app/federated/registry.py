"""Federated model registry and shadow scoring.

``app/models/federated/fl_registry.json`` (written by scripts/federated/run_fl.py) lists each published federated model with
its Merkle root over the round log. ``GET /federated`` serves it, with a live check that each bundle on disk still hashes to
the published value; pipeline-crew records each entry as an ``FL_MODEL_PUBLISHED`` audit event.

Shadow scoring: when a federated bundle exists for the use case (and ``FEDERATED_SHADOW`` is not ``false``), the ML response
carries ``federatedShadow`` (the federated model's PD for the same applicant). It never changes the score or the decision:
it lets the federated model be compared with the centralised one on live traffic before anyone relies on it.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

log = logging.getLogger(__name__)
FED_DIR = Path(__file__).resolve().parents[1] / "models" / "federated"


def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def federated_view() -> dict[str, Any]:
    f = FED_DIR / "fl_registry.json"
    if not f.exists():
        return {"registry_version": 1, "models": []}
    reg = json.loads(f.read_text(encoding="utf-8"))
    for m in reg.get("models", []):
        bundle = FED_DIR / f"{m['task']}_fed_gbdt.joblib"
        m["intact"] = bundle.exists() and m.get("artifact_sha256") == _sha(bundle)
    return reg


@lru_cache(maxsize=8)
def _bundle(use_case: str):
    path = FED_DIR / f"{use_case}_fed_gbdt.joblib"
    if not path.exists():
        return None
    reg = {m["task"]: m for m in federated_view()["models"]}
    if not (reg.get(use_case) or {}).get("intact"):
        log.warning("federated bundle for %s does not match the registry; shadow scoring disabled", use_case)
        return None
    import joblib
    return joblib.load(path)


def federated_shadow(use_case: str, row) -> dict[str, Any] | None:
    if os.getenv("FEDERATED_SHADOW", "true").lower() == "false":
        return None
    try:
        model = _bundle(use_case)
        if model is None:
            return None
        pd_ = float(model.predict_proba(row)[0])
        return {"defaultProbability": round(pd_, 4), "algorithm": model.info.get("algorithm"),
                "clients": len(model.info.get("clients", [])), "roundsRoot": model.info.get("rounds_root"),
                "note": "shadow only: does not affect the score or decision"}
    except Exception:  # a shadow model must never break scoring
        log.exception("federated shadow scoring failed for %s", use_case)
        return None
