"""Write app/models/model_registry.json: the SHA-256 of every model artefact and of its training data.

Run after training. Commit the manifest together with the new .joblib files:

    python -I apps/ai-core/scripts/model_v2/build_model_datasets.py data/consolidated/cleaned/by_source data/model_ready
    python -I apps/ai-core/scripts/model_v2/train_models_v2.py data/model_ready apps/ai-core/models_v3 apps/ai-core/app/models
    python -I apps/ai-core/scripts/register_models.py

AI Core refuses to load a model whose file no longer matches this manifest, and
pipeline-crew anchors each entry on-chain as a MODEL_REGISTERED audit event.

Stacked models (v3) write <use_case>_model_metrics.json next to the model, naming the model-ready
dataset they were trained on (data/model_ready/<use_case>_model_ready.csv, built by
scripts/model_v2/build_model_datasets.py). Legacy (v1) models fall back to
selected_models_summary.json and app/data/processed_ml_dataset.csv.
"""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

APP = Path(__file__).resolve().parent.parent / "app"
REPO = Path(__file__).resolve().parents[3]
MODELS = APP / "models"
LEGACY_DATA = APP / "data" / "processed_ml_dataset.csv"
FILES = {
    "bnpl": "bnpl_model.joblib",
    "car_loan": "car_loan_model.joblib",
    "home_loan": "home_loan_model.joblib",
    "sme_lending": "sme_lending_model.joblib",
}
METRIC_KEYS = ["cv_roc_auc", "test_roc_auc", "test_gini", "test_ks_stat", "test_pr_auc", "test_brier_score",
               "test_accuracy", "test_balanced_accuracy", "test_recall", "test_specificity", "test_f1"]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _ensemble_entry(uc: str, info: dict) -> dict:
    """Registry entry from <use_case>_model_metrics.json (v3: stacking of LR, RF and XGBoost)."""
    data = REPO / info["training_data"]["file"]
    e, cv = info["test"]["stacking"], info["cv"]["stacking"]
    return {
        "algorithm": info["algorithm"],
        "model_version": info.get("version"),
        "training_data_file": data.relative_to(REPO).as_posix(),
        "training_data_sha256": sha256(data),
        "metrics": {
            "cv_roc_auc": round(cv["roc_auc_mean"], 4), "test_roc_auc": round(e["roc_auc"], 4),
            "test_auc_ci95": [round(e["auc_ci_low"], 4), round(e["auc_ci_high"], 4)],
            "test_gini": round(e["gini"], 4), "test_ks_stat": round(e["ks"], 4),
            "test_pr_auc": round(e["pr_auc"], 4), "test_brier_score": round(e["brier"], 4),
            "test_accuracy": round(e["accuracy"], 4), "test_balanced_accuracy": round(e["balanced_accuracy"], 4),
            "test_recall": round(e["recall"], 4), "test_specificity": round(e["specificity"], 4),
            "test_f1": round(e["f1"], 4), "decision_threshold": round(e["threshold"], 4),
        },
        "library_versions": info.get("library_versions"),
    }


def main() -> None:
    use_cases = json.loads((REPO / "packages/use-case-config/use_case_config.json").read_text())
    legacy_summary_path = MODELS / "selected_models_summary.json"
    legacy_summary = json.loads(legacy_summary_path.read_text()) if legacy_summary_path.exists() else {}
    models = {}
    for uc, file in FILES.items():
        metrics_path = MODELS / f"{uc}_model_metrics.json"
        if metrics_path.exists():
            extra = _ensemble_entry(uc, json.loads(metrics_path.read_text()))
        else:
            s = legacy_summary.get(uc, {})
            extra = {"algorithm": s.get("selected_model"), "training_data_file": "apps/ai-core/app/data/processed_ml_dataset.csv",
                     "training_data_sha256": sha256(LEGACY_DATA), "metrics": s.get("metrics", {})}
        models[uc] = {
            "model_id": f"{uc}-{extra['algorithm'].split('(')[0] if extra['algorithm'] else 'unknown'}",
            "model_variant": use_cases[uc]["model_variant"],
            "file": file,
            "artifact_sha256": sha256(MODELS / file),
            **extra,
        }
    # One digest over the per-model training files (registry_view / pipeline-crew expect a single hash)
    combined = hashlib.sha256("".join(m["training_data_sha256"] for m in models.values()).encode()).hexdigest()
    manifest = {
        "registry_version": 3,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "training_data": {"file": sorted({m["training_data_file"] for m in models.values()}), "sha256": combined},
        "models": models,
    }
    (MODELS / "model_registry.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    for uc, m in models.items():
        print(f"{uc:12s} {m['model_variant']:16s} {m['artifact_sha256'][:16]}... test AUC {m['metrics'].get('test_roc_auc')}")


if __name__ == "__main__":
    main()
