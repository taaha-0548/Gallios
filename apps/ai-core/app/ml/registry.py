"""Model registry and load-time integrity check (SPEC 3.3 MODEL_REGISTERED, 7, phase 6).

``app/models/model_registry.json`` records the SHA-256 of every model artefact and of the
training dataset, written by ``scripts/register_models.py`` right after training. AI Core
re-hashes a model file before loading it and refuses to serve that product if the hash
no longer matches ("load fails if model hash mismatches").

pipeline-crew reads ``GET /models`` and records one ``MODEL_REGISTERED`` audit event per
model version; that event is hash-chained and anchored on-chain with the rest of the
audit trail, so a registry entry itself cannot be rewritten unnoticed.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

log = logging.getLogger("ai_core.registry")

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
MANIFEST_PATH = MODELS_DIR / "model_registry.json"


class ModelIntegrityError(RuntimeError):
    """The model file on disk is not the registered artefact."""


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


@lru_cache(maxsize=1)
def load_manifest() -> dict[str, Any]:
    if not MANIFEST_PATH.exists():
        return {}
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def verify_model_file(use_case: str, path: Path) -> str:
    """Return the file's SHA-256, or raise ModelIntegrityError if it differs from the registry.

    MODEL_INTEGRITY_ENFORCE=false only logs (for retraining sessions before re-registering)."""
    actual = sha256_file(path)
    entry = load_manifest().get("models", {}).get(use_case)
    enforce = os.getenv("MODEL_INTEGRITY_ENFORCE", "true").lower() != "false"
    if entry is None:
        msg = f"model {use_case} is not in model_registry.json"
    elif entry["artifact_sha256"] != actual:
        msg = f"model {use_case} hash mismatch: registered {entry['artifact_sha256'][:12]}..., on disk {actual[:12]}..."
    else:
        return actual
    log.error("model_integrity_failed", extra={"use_case": use_case, "detail": msg})
    if enforce:
        raise ModelIntegrityError(msg)
    return actual


def registry_view() -> dict[str, Any]:
    """Manifest plus a live on-disk check, for GET /models."""
    manifest = load_manifest()
    models = []
    for use_case, entry in manifest.get("models", {}).items():
        path = MODELS_DIR / entry["file"]
        on_disk = sha256_file(path) if path.exists() else None
        models.append({**entry, "use_case": use_case, "on_disk_sha256": on_disk, "intact": on_disk == entry["artifact_sha256"]})
    return {
        "registry_version": manifest.get("registry_version"),
        "generated_at": manifest.get("generated_at"),
        "training_data": manifest.get("training_data"),
        "models": models,
    }
