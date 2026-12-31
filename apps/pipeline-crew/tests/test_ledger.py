"""Blockchain ledger (SPEC section 3): Merkle proofs, batch anchoring, verification and
tamper detection, using the in-memory chain (same rules as AuditLedger.sol). The same
flows run against a real Anvil node in test_ledger_anvil.py."""

from __future__ import annotations

import pytest
from eth_hash.auto import keccak
from fastapi.testclient import TestClient

from app.agents.audit import GENESIS_HASH, chain_hash, row_entry_hash
from app.ledger import merkle
from app.ledger.client import InMemoryLedgerClient
from app.main import create_app
from tests.conftest import INTERNAL_TOKEN, FakeUpstreams, golden_request, make_settings

AUTH = {"x-internal-token": INTERNAL_TOKEN}


# ---------------------------------------------------------------- merkle


def _h(i: int) -> str:
    return keccak(f"row-{i}".encode()).hex()


def test_merkle_matches_solidity_vector():
    """Same 3-leaf tree as contracts/test/AuditLedger.t.sol (_root3)."""
    r1, r2, r3 = (keccak(f"row-{i}".encode()) for i in (1, 2, 3))
    expected = merkle.hash_pair(merkle.hash_pair(merkle.leaf(r1), merkle.leaf(r2)), merkle.leaf(r3))
    tree = merkle.build([r1, r2, r3])
    assert tree.root == expected
    assert tree.proofs[0] == [merkle.leaf(r2), merkle.leaf(r3)]
    assert tree.proofs[2] == [merkle.hash_pair(merkle.leaf(r1), merkle.leaf(r2))]


@pytest.mark.parametrize("n", [1, 2, 3, 4, 5, 7, 8, 9, 50, 51])
def test_every_leaf_proves_and_tampering_fails(n):
    hashes = [_h(i) for i in range(n)]
    tree = merkle.build(hashes)
    for i, h in enumerate(hashes):
        assert merkle.verify(h, tree.proof_hex(i), tree.root_hex)
    assert not merkle.verify(_h(999), tree.proof_hex(0), tree.root_hex)


# ---------------------------------------------------------------- pipeline + ledger


@pytest.fixture
def ledger_app(container_factory):
    clients: list[TestClient] = []

    async def factory(**overrides):
        chain = InMemoryLedgerClient()
        opts = dict(ledger_mode="batch", ledger_batch_size=50, ledger_max_wait_s=3600, ledger_poll_s=3600, ledger_tamper_scan_interval_s=3600)
        opts.update(overrides)
        upstreams = FakeUpstreams()
        container = await container_factory(upstreams, ledger_client=chain, **opts)
        container.test_upstreams = upstreams  # lets tests change what the fake AI Core returns
        client = TestClient(create_app(make_settings(**opts), container=container))
        client.__enter__()
        clients.append(client)
        return client, container, chain

    yield factory
    for c in clients:
        c.__exit__(None, None, None)


def _run(client: TestClient, n: int = 1) -> list[str]:
    ids = []
    for _ in range(n):
        body = golden_request()
        res = client.post("/internal/pipeline/run", json=body, headers=AUTH)
        assert res.status_code == 200 and res.json()["status"] in ("completed", "manual_review"), res.text
        ids.append(body["application_id"])
    return ids


def _events(client: TestClient, application_id: str) -> list[dict]:
    return client.get(f"/internal/pipeline/applications/{application_id}/audit", headers=AUTH).json()["events"]


async def test_backlog_is_anchored_in_batches_and_events_verify(ledger_app):
    client, container, chain = await ledger_app(ledger_batch_size=10)
    apps = _run(client, 3)  # 3 applications x 7 audit events = 21 rows
    assert client.get("/internal/audit/ledger", headers=AUTH).json()["unbatched_rows"] == 21

    anchored = client.post("/internal/audit/ledger/anchor-now", headers=AUTH).json()
    assert len(anchored["batches"]) == 3  # 10 + 10 + 1
    batches = client.get("/internal/audit/ledger/batches", headers=AUTH).json()
    assert [b["size"] for b in batches] == [1, 10, 10]
    assert all(b["status"] == "confirmed" and b["tx_hash"] for b in batches)
    assert chain.last_anchored_seq == 21

    for event in _events(client, apps[1]):
        v = client.get(f"/internal/audit/verify/{event['event_id']}", headers=AUTH).json()
        assert v["status"] == "verified" and v["valid"], v
        assert all(v["checks"].values())
        assert v["tx_hash"] and v["trace_id"] == event["trace_id"]

    assert client.get("/internal/audit/ledger/verify", headers=AUTH).json() == {"valid": True, "batches_checked": 3, "tampered": []}


async def test_unanchored_event_reports_pending(ledger_app):
    client, _, _ = await ledger_app()
    app_id = _run(client)[0]
    v = client.get(f"/internal/audit/verify/{_events(client, app_id)[0]['event_id']}", headers=AUTH).json()
    assert v["status"] == "pending_anchor" and v["valid"] and v["anchored"] is False


async def test_naive_edit_is_caught_off_chain(ledger_app):
    client, container, _ = await ledger_app()
    app_id = _run(client)[0]
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    row = container.audit_store.rows[3]
    row["metadata"]["dq_score"] = 0.42

    v = client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH).json()
    assert v["status"] == "mismatch" and v["reason"] == "row_fields_modified"
    # regression: the batch-level scan must catch field-only edits too (row_hash unchanged)
    ledger = client.get("/internal/audit/ledger/verify", headers=AUTH).json()
    assert ledger["valid"] is False and ledger["tampered"][0]["problem"].startswith("row_fields_modified")


async def test_edit_plus_rehash_is_only_caught_by_the_chain(ledger_app):
    """The attack the off-chain chain cannot see: edit a row AND recompute every later
    row_hash so the hash chain is internally consistent again (SPEC 3.8)."""
    client, container, _ = await ledger_app()
    _run(client, 2)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    rows = container.audit_store.rows
    target = rows[6]  # SCORE_ISSUED of application 1
    assert target["event_type"] == "SCORE_ISSUED"

    target["metadata"]["score"] = 900  # forge a better score...
    prev = rows[5]["row_hash"]
    for r in rows[6:]:  # ...and rebuild the chain from there on
        r["prev_hash"] = prev
        r["row_hash"] = chain_hash(prev, row_entry_hash(r))
        prev = r["row_hash"]

    # The off-chain chain alone now looks perfect:
    assert client.get("/internal/audit/verify-chain", headers=AUTH).json()["valid"] is True

    v = client.get(f"/internal/audit/verify/{target['event_id']}", headers=AUTH).json()
    assert v["checks"]["row_integrity"] and v["checks"]["chain_link"]
    assert v["status"] == "mismatch" and v["reason"] == "row_not_in_anchored_batch"

    # Attacker also rewrites the batch root in the DB: the contract still disagrees.
    batch = container.ledger_store.batches[target["batch_id"]]
    tree = merkle.build([r["row_hash"] for r in rows if r["batch_id"] == target["batch_id"]])
    batch["merkle_root"] = tree.root_hex
    for i, r in enumerate(r for r in rows if r["batch_id"] == target["batch_id"]):
        r["merkle_proof"] = tree.proof_hex(i)
    v = client.get(f"/internal/audit/verify/{target['event_id']}", headers=AUTH).json()
    assert v["checks"]["merkle_proof"] is True
    assert v["status"] == "mismatch" and v["reason"] == "row_differs_from_onchain_anchor"

    ledger = client.get("/internal/audit/ledger/verify", headers=AUTH).json()
    assert ledger["valid"] is False and ledger["tampered"][0]["problem"] == "db_root_differs_from_chain"


async def test_chain_outage_never_blocks_scoring_and_backlog_drains(ledger_app):
    client, container, chain = await ledger_app(ledger_batch_size=5)
    chain.down = True
    _run(client, 2)  # scoring is unaffected by the chain being down
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    batches = client.get("/internal/audit/ledger/batches", headers=AUTH).json()
    assert len(batches) == 1 and batches[0]["status"] == "failed"  # order kept: no newer batch created
    assert "RPC_UNAVAILABLE" in batches[0]["last_error"]

    chain.down = False
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    batches = client.get("/internal/audit/ledger/batches", headers=AUTH).json()
    assert len(batches) == 3 and all(b["status"] == "confirmed" for b in batches)  # 5 + 5 + 4
    assert chain.last_anchored_seq == 14


async def test_batch_already_on_chain_is_recovered_without_new_tx(ledger_app):
    client, container, chain = await ledger_app()
    _run(client)
    batch = await container.ledger_store.create_next_batch(50)  # crash after mining, before bookkeeping:
    await chain.anchor_batch(batch["batch_id"], batch["merkle_root"], batch["chain_head"], batch["first_seq"], batch["last_seq"])
    blocks_before = chain.block
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    assert chain.block == blocks_before
    assert (await container.ledger_store.get_batch(batch["batch_id"]))["status"] == "confirmed"


async def test_sync_mode_records_each_event_on_chain(ledger_app):
    client, container, chain = await ledger_app(ledger_mode="sync")
    app_id = _run(client)[0]
    events = _events(client, app_id)
    assert len(chain.records) == len(events) == 7
    assert all(e["anchor_tx"] for e in events)
    v = client.get(f"/internal/audit/verify/{events[-1]['event_id']}", headers=AUTH).json()
    assert v["mode"] == "record" and v["status"] == "verified"
    assert container.anchor_worker is None


async def test_ledger_metrics_exported(ledger_app):
    client, _, _ = await ledger_app()
    _run(client)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    text = client.get("/metrics").text
    for series in ("gallio_ledger_batches_total", "gallio_ledger_gas_used", "gallio_ledger_unanchored_rows", "gallio_ledger_anchor_latency_seconds"):
        assert series in text


def test_genesis_constant_unchanged():
    assert GENESIS_HASH == "0" * 64


# ---------------------------------------------------------------- model registry (SPEC 3.3)


async def test_model_versions_are_registered_once_and_anchored(ledger_app):
    client, container, chain = await ledger_app()
    first = client.post("/internal/models/sync", headers=AUTH).json()["registered"]
    assert len(first) == 4
    assert client.post("/internal/models/sync", headers=AUTH).json()["registered"] == []  # idempotent

    view = client.get("/internal/models", headers=AUTH).json()["models"]
    assert all(m["registration"] and m["registration"]["anchored"] is False for m in view)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    view = client.get("/internal/models", headers=AUTH).json()["models"]
    assert all(m["registration"]["anchored"] and m["registration"]["tx_hash"] for m in view)
    v = client.get(f"/internal/audit/verify/{first[0]}", headers=AUTH).json()
    assert v["event_type"] == "MODEL_REGISTERED" and v["status"] == "verified"

    # a retrained model (new artefact hash) is registered as a new version
    container.test_upstreams.models["models"][0]["artifact_sha256"] = "f" * 64
    again = client.post("/internal/models/sync", headers=AUTH).json()["registered"]
    assert len(again) == 1


async def test_federated_models_are_published_once_and_anchored(ledger_app):
    client, container, chain = await ledger_app()
    first = client.post("/internal/federated/sync", headers=AUTH).json()["published"]
    assert len(first) == 1
    assert client.post("/internal/federated/sync", headers=AUTH).json()["published"] == []  # idempotent
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    v = client.get(f"/internal/audit/verify/{first[0]}", headers=AUTH).json()
    assert v["event_type"] == "FL_MODEL_PUBLISHED" and v["status"] == "verified"
    view = client.get("/internal/federated", headers=AUTH).json()["models"]
    assert view[0]["registration"]["event_id"] == first[0]

    # a new federated run (new round-log root) is a new publication; an unverified round chain is refused
    container.test_upstreams.federated["models"][0]["rounds_merkle_root"] = "e" * 64
    container.test_upstreams.federated["models"].append({**container.test_upstreams.federated["models"][0], "task": "bnpl", "round_chain_verified": False})
    again = client.post("/internal/federated/sync", headers=AUTH).json()["published"]
    assert len(again) == 1


# ---------------------------------------------------------------- automatic tamper alerts


async def test_verify_mismatch_raises_one_onchain_tamper_alert(ledger_app):
    client, container, chain = await ledger_app()
    _run(client)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    row = container.audit_store.rows[2]
    row["metadata"]["sources"] = 99  # forge

    v = client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH).json()
    assert v["status"] == "mismatch" and v["alert"]["status"] == "raised" and v["alert"]["tx_hash"]
    assert len(chain.alerts) == 1
    batch_id, record_id, reason = chain.alerts[0]
    assert batch_id == row["batch_id"] and reason == "row_fields_modified" and record_id != "0" * 64

    # repeated checks and the scan see the same tamper (same batch, row, reason): raised once
    client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH)
    scan = client.post("/internal/audit/ledger/scan", headers=AUTH).json()
    assert scan["valid"] is False and scan["tampered"][0]["alert"]["status"] == "raised"
    assert len(chain.alerts) == 1
    alerts = client.get("/internal/audit/ledger/alerts", headers=AUTH).json()
    assert len(alerts) == 1 and alerts[0]["status"] == "raised" and alerts[0]["source"] == "verify"

    # a different tamper in the same batch is a new finding
    other = container.audit_store.rows[5]
    other["step"] = "forged"
    client.get(f"/internal/audit/verify/{other['event_id']}", headers=AUTH)
    assert len(chain.alerts) == 2


async def test_periodic_scan_finds_tampering_without_anyone_asking(ledger_app):
    client, container, chain = await ledger_app()
    _run(client)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    assert container.tamper_monitor is not None
    assert (await container.tamper_monitor.scan())["valid"] is True and chain.alerts == []

    container.audit_store.rows[4]["step"] = "forged"
    result = await container.tamper_monitor.scan()
    assert result["valid"] is False
    assert result["tampered"][0]["event_id"] == container.audit_store.rows[4]["event_id"]
    assert len(chain.alerts) == 1 and chain.alerts[0][2].startswith("row_fields_modified")


async def test_alert_is_retried_after_chain_failure(ledger_app):
    client, container, chain = await ledger_app()
    _run(client)
    client.post("/internal/audit/ledger/anchor-now", headers=AUTH)
    row = container.audit_store.rows[1]
    row["metadata"]["x"] = 1
    chain.down = True
    v = client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH).json()
    assert v["status"] in ("mismatch", "chain_unavailable")
    chain.down = False
    v = client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH).json()
    assert v["alert"]["status"] == "raised" and len(chain.alerts) == 1


async def test_alert_is_kept_locally_when_no_chain(container_factory):
    container = await container_factory(FakeUpstreams(), ledger_mode="off")
    client = TestClient(create_app(make_settings(ledger_mode="off"), container=container))
    with client:
        _run(client)
        row = container.audit_store.rows[0]
        row["metadata"]["use_case"] = "car_loan"
        v = client.get(f"/internal/audit/verify/{row['event_id']}", headers=AUTH).json()
        assert v["status"] == "mismatch" and v["alert"]["status"] == "local_only"
        assert client.get("/internal/audit/ledger/alerts", headers=AUTH).json()[0]["reason"] == "row_fields_modified"
