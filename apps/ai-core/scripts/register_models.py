"""Write app/models/model_registry.json: SHA-256 of every model artefact + the training data.

Run after train_models.py (and commit the manifest with the new .joblib files):

    python apps/ai-core/scripts/register_models.py

AI Core refuses to load a model whose file no longer matches this manifest, and
pipeline-crew anchors each entry on-chain as a MODEL_REGISTERED audit event.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
MODELS = APP / "models"
DATA = APP / "data" / "processed_ml_dataset.csv"
FILES = {
    "bnpl": "bnpl_model.joblib",
    "car_loan": "car_loan_model.joblib",
    "home_loan": "home_loan_model.joblib",
    "sme_lending": "sme_lending_model.joblib",
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> None:
    use_cases = json.loads((Path(__file__).resolve().parents[3] / "packages/use-case-config/use_case_config.json").read_text())
    summary = json.loads((MODELS / "selected_models_summary.json").read_text())
    data_hash = sha256(DATA)
    models = {}
    for uc, file in FILES.items():
        models[uc] = {
            "model_id": f"{uc}-{summary.get(uc, {}).get('selected_model', 'unknown')}",
            "model_variant": use_cases[uc]["model_variant"],
            "algorithm": summary.get(uc, {}).get("selected_model"),
            "file": file,
            "artifact_sha256": sha256(MODELS / file),
            "training_data_sha256": data_hash,
            "metrics": summary.get(uc, {}).get("metrics", {}),
        }
    manifest = {
        "registry_version": 1,
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "training_data": {"file": "data/processed_ml_dataset.csv", "sha256": data_hash},
        "models": models,
    }
    (MODELS / "model_registry.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for uc, m in models.items():
        print(f"{uc:12s} {m['model_variant']:16s} {m['artifact_sha256'][:16]}...")


if __name__ == "__main__":
    main()
