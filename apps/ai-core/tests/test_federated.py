"""Federated learning: secure aggregation, losslessness of the federated GBDT, the round log, DP accounting."""
import numpy as np
import pandas as pd
import pytest

from app.federated.core import FedHistGBDT, FedLogistic, FedPreprocessor, make_clients
from app.federated.ledger import RoundLog, merkle_root
from app.federated.secure import rdp_epsilon, secure_sum


def _frame(n=3000, seed=0):
    rng = np.random.default_rng(seed)
    x1, x2 = rng.normal(size=n), rng.exponential(size=n)
    x1[rng.random(n) < 0.1] = np.nan
    kind = rng.choice(["a", "b", "c"], size=n)
    z = 0.8 * np.nan_to_num(x1) - 0.5 * x2 + (kind == "b") * 0.7
    y = (rng.random(n) < 1 / (1 + np.exp(-(z - 1.5)))).astype(int)
    return pd.DataFrame({"x1": x1, "x2": x2, "kind": kind, "bank": rng.choice(["k1", "k2", "k3"], size=n, p=[.6, .3, .1]), "target_default": y})


def test_secure_sum_is_exact_and_uploads_are_masked():
    parts = [np.random.default_rng(i).normal(size=50) * 100 for i in range(4)]
    total, uploads = secure_sum(parts, "r1")
    assert np.allclose(total, np.sum(parts, 0), atol=1e-3)
    seen = np.frombuffer(uploads[0], np.int64) / 2 ** 16
    assert not np.allclose(seen, parts[0], atol=1.0)  # the server cannot read a single client's values


def test_secure_sum_refuses_values_outside_the_fixed_point_range():
    with pytest.raises(OverflowError):
        secure_sum([np.array([1e15]), np.array([1.0])], "r")


def test_federated_gbdt_matches_centralised_on_the_same_bins():
    df = _frame()
    feats = ["x1", "x2", "kind"]
    clients = make_clients(df, feats, lambda d: d["bank"])
    prep = FedPreprocessor().fit(clients, feats)
    mats = [(prep.bin_matrix(c.X), c.y, c.val_mask) for c in clients]
    pooled = [tuple(np.concatenate([m[i] for m in mats]) for i in range(3))]
    fed = FedHistGBDT(max_trees=30, min_child_weight=5, secure=True).fit(mats)
    cen = FedHistGBDT(max_trees=30, min_child_weight=5, secure=False).fit(pooled)
    B = prep.bin_matrix(df[feats])
    assert fed.best_iteration == cen.best_iteration
    assert np.max(np.abs(fed.predict_bins(B) - cen.predict_bins(B))) < 1e-4


def test_fedavg_logistic_learns_signal():
    df = _frame(seed=1)
    feats = ["x1", "x2", "kind"]
    clients = make_clients(df, feats, lambda d: d["bank"])
    prep = FedPreprocessor().fit(clients, feats)
    m = FedLogistic(rounds=10).fit([(prep.lr_matrix(c.X), c.y, c.val_mask) for c in clients])
    from sklearn.metrics import roc_auc_score
    assert roc_auc_score(df["target_default"], m.predict_matrix(prep.lr_matrix(df[feats]))) > 0.7


def test_round_log_chains_and_detects_tampering():
    log = RoundLog("t", "a")
    for r in range(3):
        log.add_uploads([bytes([r, i]) for i in range(2)])
        log.commit(f"{r:064x}", val_logloss=0.5 - r / 10)
    assert log.verify()
    root = log.root
    log.records[1]["metrics"]["val_logloss"] = 0.1
    assert not log.verify()
    assert merkle_root([r["record_sha256"] for r in log.records]) == root  # stored hashes unchanged, recomputation differs


def test_rdp_epsilon_falls_with_more_noise_and_rises_with_rounds():
    assert rdp_epsilon(2.0, 40) < rdp_epsilon(1.0, 40)
    assert rdp_epsilon(1.0, 80) > rdp_epsilon(1.0, 40)
    assert rdp_epsilon(0.0, 1) == float("inf")


def test_shadow_is_absent_without_a_published_bundle(monkeypatch, tmp_path):
    from app.federated import registry
    monkeypatch.setattr(registry, "FED_DIR", tmp_path)
    registry._bundle.cache_clear()
    assert registry.federated_shadow("bnpl", pd.DataFrame([{}])) is None
    assert registry.federated_view() == {"registry_version": 1, "models": []}
