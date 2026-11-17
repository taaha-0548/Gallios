"""Canonical JSON + SHA-256 helpers (SPEC 3.2 rule 2).

Hashes must be reproducible byte-for-byte by any verifier, so we canonicalise
before hashing: sorted keys, no insignificant whitespace, UTF-8, and floats
rendered with a fixed format. Integral floats collapse to ints so 1.0 and 1
hash the same regardless of which service produced the value.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
from typing import Any

from pydantic import BaseModel


def _normalise(value: Any) -> Any:
    if isinstance(value, BaseModel):
        return _normalise(value.model_dump(mode="json"))
    if isinstance(value, dict):
        return {str(k): _normalise(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_normalise(v) for v in value]
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            return None
        if value.is_integer():
            return int(value)
        # 10 significant decimals is well beyond any money/ratio precision we carry.
        return float(f"{value:.10g}")
    return value


def canonical_json(value: Any) -> str:
    return json.dumps(
        _normalise(value),
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )


def sha256_hex(data: str | bytes) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def hash_payload(value: Any) -> str:
    """SHA-256 of the canonical JSON form of ``value``."""
    return sha256_hex(canonical_json(value))


def pseudonymise(identifier: str, key: str) -> str:
    """Keyed, non-reversible pseudonym for a customer id (no PII on audit rows)."""
    return hmac.new(key.encode("utf-8"), identifier.encode("utf-8"), hashlib.sha256).hexdigest()
