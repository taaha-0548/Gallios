"""Shared use-case config (packages/use-case-config/use_case_config.json)."""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import settings

_FALLBACK_PATHS = (Path("/packages/use-case-config/use_case_config.json"),)


@lru_cache(maxsize=1)
def load_use_case_config() -> dict[str, Any]:
    for path in (settings.use_case_config_path, *_FALLBACK_PATHS):
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    raise FileNotFoundError(f"use_case_config.json not found (tried {settings.use_case_config_path})")


def required_domains(use_case: str) -> list[str]:
    return list(load_use_case_config()[use_case]["domains"])


def model_variant(use_case: str) -> str:
    return str(load_use_case_config()[use_case].get("model_variant", f"{use_case}_v1"))
