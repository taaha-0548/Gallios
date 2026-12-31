"""Round log for federated training: each round becomes a hashed record, and the records are Merkle-aggregated.

Record = {round, kind, global_model_sha256, prev_record_sha256, client_update_sha256[], client_updates_root, metrics}.
* ``client_update_sha256`` hashes each client's *masked* upload (what the server saw), so a client can later prove which
  update it sent without revealing it.
* ``prev_record_sha256`` chains rounds, so a round cannot be removed or reordered without breaking every later hash.
* The Merkle root over all record hashes (SHA-256, sorted pairs, odd node promoted: the same shape as
  apps/pipeline-crew/app/ledger/merkle.py, with SHA-256 instead of keccak) is what enters the audit chain.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Iterable

import numpy as np


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def canonical(obj: Any) -> bytes:
    def norm(v):
        if isinstance(v, dict):
            return {str(k): norm(x) for k, x in v.items()}
        if isinstance(v, (list, tuple)):
            return [norm(x) for x in v]
        if isinstance(v, (np.floating, float)):
            return None if not np.isfinite(v) else round(float(v), 10)
        if isinstance(v, np.integer):
            return int(v)
        return v
    return json.dumps(norm(obj), sort_keys=True, separators=(",", ":")).encode()


def array_digest(arrays: Iterable[np.ndarray]) -> str:
    h = hashlib.sha256()
    for a in arrays:
        h.update(np.ascontiguousarray(a).tobytes())
    return h.hexdigest()


def merkle_root(hex_hashes: list[str]) -> str:
    if not hex_hashes:
        raise ValueError("no leaves")
    level = [hashlib.sha256(bytes.fromhex(h)).digest() for h in hex_hashes]
    while len(level) > 1:
        nxt = []
        for j in range(0, len(level), 2):
            if j + 1 < len(level):
                a, b = sorted((level[j], level[j + 1]))
                nxt.append(hashlib.sha256(a + b).digest())
            else:
                nxt.append(level[j])
        level = nxt
    return level[0].hex()


class RoundLog:
    def __init__(self, task: str, algorithm: str):
        self.task, self.algorithm = task, algorithm
        self.records: list[dict[str, Any]] = []
        self._uploads: list[str] = []

    def add_uploads(self, uploads: list[bytes]) -> None:
        """Client uploads of the current round (several per round for tree models: one per tree level)."""
        if not self._uploads:
            self._uploads = [sha256(u) for u in uploads]
        else:
            self._uploads = [sha256(bytes.fromhex(a) + bytes.fromhex(sha256(u))) for a, u in zip(self._uploads, uploads)]

    def commit(self, model_digest: str, **metrics: Any) -> dict[str, Any]:
        rec = {
            "task": self.task, "algorithm": self.algorithm, "round": len(self.records) + 1,
            "global_model_sha256": model_digest,
            "prev_record_sha256": self.records[-1]["record_sha256"] if self.records else "0" * 64,
            "client_update_sha256": self._uploads,
            "client_updates_root": merkle_root(self._uploads) if self._uploads else None,
            "metrics": metrics,
        }
        rec["record_sha256"] = sha256(canonical(rec))
        self.records.append(rec)
        self._uploads = []
        return rec

    def truncate(self, n_rounds: int) -> None:
        """Keep the first ``n_rounds`` (early stopping keeps the best round; later rounds were never published)."""
        self.records = self.records[:n_rounds]

    @property
    def root(self) -> str:
        return merkle_root([r["record_sha256"] for r in self.records])

    def verify(self) -> bool:
        prev = "0" * 64
        for r in self.records:
            body = {k: v for k, v in r.items() if k != "record_sha256"}
            if r["prev_record_sha256"] != prev or sha256(canonical(body)) != r["record_sha256"]:
                return False
            prev = r["record_sha256"]
        return True

    def write(self, path: str) -> None:
        with open(path, "w", encoding="utf-8") as f:
            for r in self.records:
                f.write(json.dumps(r, sort_keys=True) + "\n")
