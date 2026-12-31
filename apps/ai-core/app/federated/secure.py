"""Secure aggregation and differential privacy for federated rounds.

Secure aggregation (Bonawitz et al., 2017, without dropout recovery): every pair of clients (i, j) shares a seed (in a
deployment, from a Diffie-Hellman key agreement; simulated here by hashing the round id and the pair). Client i adds the
pair's pseudo-random mask, client j subtracts it. Values are encoded in fixed point (``FRAC_BITS`` fractional bits) and summed
modulo 2^64, so the masks cancel exactly and the server learns only the total. Assumes all clients report (no dropouts).

Differential privacy: client-level DP-FedAvg (McMahan et al., 2018). Each client's model delta is clipped to L2 norm ``C``
and Gaussian noise ``N(0, (z C)^2)`` is added to the sum. The privacy loss over ``T`` rounds with full participation is
accounted with Renyi DP (Mironov, 2017): RDP(alpha) = T * alpha / (2 z^2), converted to (epsilon, delta).
"""
from __future__ import annotations

import hashlib
from typing import Sequence

import numpy as np

FRAC_BITS = 16
_SCALE = float(1 << FRAC_BITS)


def _pair_mask(round_id: str, i: int, j: int, shape: tuple[int, ...]) -> np.ndarray:
    seed = int.from_bytes(hashlib.sha256(f"{round_id}|{i}|{j}".encode()).digest()[:8], "little")
    return np.random.default_rng(seed).integers(0, np.iinfo(np.uint64).max, size=shape, dtype=np.uint64, endpoint=True)


def encode(a: np.ndarray) -> np.ndarray:
    return np.round(np.asarray(a, dtype=np.float64) * _SCALE).astype(np.int64).view(np.uint64)


def decode(u: np.ndarray) -> np.ndarray:
    return u.view(np.int64).astype(np.float64) / _SCALE


def mask(values: np.ndarray, client: int, n_clients: int, round_id: str) -> np.ndarray:
    """What client ``client`` uploads: its fixed-point values plus its signed pairwise masks (uint64, wrapping)."""
    out = encode(values)
    with np.errstate(over="ignore"):
        for other in range(n_clients):
            if other == client:
                continue
            m = _pair_mask(round_id, min(client, other), max(client, other), out.shape)
            out = out + m if client < other else out - m
    return out


def unmask_sum(uploads: Sequence[np.ndarray]) -> np.ndarray:
    total = np.zeros_like(uploads[0])
    with np.errstate(over="ignore"):
        for u in uploads:
            total = total + u
    return decode(total)


def secure_sum(per_client: Sequence[np.ndarray], round_id: str) -> tuple[np.ndarray, list[bytes]]:
    """Sum the clients' arrays under pairwise masking. Returns the total and each client's masked upload (as bytes) for
    the round log: the uploads are what an honest-but-curious server would actually see."""
    k = len(per_client)
    bound = sum(float(np.max(np.abs(a))) if np.size(a) else 0.0 for a in per_client) * _SCALE
    if bound >= 2.0 ** 62:
        raise OverflowError("secure_sum: total exceeds the fixed-point range; rescale the inputs")
    uploads = [mask(a, c, k, round_id) for c, a in enumerate(per_client)]
    return unmask_sum(uploads), [u.tobytes() for u in uploads]


# ---------------------------------------------------------------- differential privacy

def clip(delta: np.ndarray, c: float) -> np.ndarray:
    norm = float(np.linalg.norm(delta))
    return delta * min(1.0, c / norm) if norm > 0 else delta


def rdp_epsilon(noise_multiplier: float, rounds: int, delta: float = 1e-5) -> float:
    """(epsilon, delta)-DP of ``rounds`` full-participation Gaussian mechanisms with noise multiplier z (client level)."""
    if noise_multiplier <= 0:
        return float("inf")
    alphas = np.concatenate([np.linspace(1.01, 10, 200), np.arange(11, 512)])
    rdp = rounds * alphas / (2 * noise_multiplier ** 2)
    return float(np.min(rdp + np.log(1 / delta) / (alphas - 1)))
