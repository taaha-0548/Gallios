"""Integration: EvmLedgerClient + AnchorWorker + verify against a REAL Anvil node.

Skipped unless LEDGER_TEST_RPC is set (e.g. http://localhost:8545 with
`docker compose ... -f docker-compose.ledger.yml up -d anvil`). Deploys a fresh
AuditLedger per test module from contracts/out (run `forge build` first), using
Anvil's public dev accounts, so it never collides with the stack's own contract.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from app.agents.audit import AuditAgent, InMemoryAuditStore
from app.agents.base import StepContext
from app.ledger import merkle
from app.ledger.anchor import EvmLedgerAnchor
from app.ledger.client import EvmLedgerClient, LedgerError
from app.ledger.store import InMemoryLedgerStore
from app.ledger.verify import verify_event, verify_ledger
from app.ledger.worker import AnchorWorker
from app.schemas import AuditEvent, AuditEventType

RPC = os.getenv("LEDGER_TEST_RPC")
ARTIFACT = Path(__file__).resolve().parents[3] / "contracts" / "out" / "AuditLedger.sol" / "AuditLedger.json"
ADMIN_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"  # Anvil public dev key #0
RECORDER_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"  # #1
AUDITOR = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"  # #2

pytestmark = pytest.mark.skipif(not RPC or not ARTIFACT.exists(), reason="set LEDGER_TEST_RPC and run forge build")

CTX = StepContext(application_id="a1000000-0000-4000-8000-000000000001", use_case="bnpl", trace_id="t" * 32, subject_pseudonym="p" * 64)


async def _deploy() -> str:
    from web3 import AsyncWeb3
    from web3.providers.rpc import AsyncHTTPProvider

    w3 = AsyncWeb3(AsyncHTTPProvider(RPC))
    admin = w3.eth.account.from_key(ADMIN_KEY)
    recorder = w3.eth.account.from_key(RECORDER_KEY)
    art = json.loads(ARTIFACT.read_text(encoding="utf-8"))
    factory = w3.eth.contract(abi=art["abi"], bytecode=art["bytecode"]["object"])
    tx = await factory.constructor(admin.address, recorder.address, AUDITOR).build_transaction(
        {"from": admin.address, "nonce": await w3.eth.get_transaction_count(admin.address, "pending"), "chainId": await w3.eth.chain_id}
    )
    h = await w3.eth.send_raw_transaction(admin.sign_transaction(tx).raw_transaction)
    receipt = await w3.eth.wait_for_transaction_receipt(h, timeout=30)
    return receipt["contractAddress"]


async def _append(agent: AuditAgent, n: int) -> None:
    for i in range(n):
        await agent.run(
            AuditEvent(application_id=CTX.application_id, trace_id=CTX.trace_id, step="test", event_type=AuditEventType.DATA_FETCHED,
                       subject_pseudonym=CTX.subject_pseudonym, payload_hash=f"{i:064x}", metadata={"i": i}),
            CTX,
        )


async def test_batches_anchor_and_verify_on_real_chain():
    client = EvmLedgerClient(RPC, RECORDER_KEY, contract_address=await _deploy(), tx_timeout_s=60)
    audit = InMemoryAuditStore()
    store = InMemoryLedgerStore(audit)
    await _append(AuditAgent(audit), 12)

    worker = AnchorWorker(store, client, batch_size=5, max_wait_s=3600)
    handled = await worker.tick(force=True)
    assert [b["size"] for b in handled] == [5, 5, 2]
    batches = await store.list_batches()
    assert all(b["status"] == "confirmed" and b["gas_used"] > 0 and b["tx_hash"].startswith("0x") for b in batches)

    status = await client.status()
    assert status["batch_count"] == 3 and status["last_anchored_seq"] == 12
    assert status["latest_chain_head"] == audit.rows[-1]["row_hash"]

    # every row verifies through the contract's own verifyInBatch
    for r in audit.rows:
        v = await verify_event(r["event_id"], store, client)
        assert v["status"] == "verified", v

    # edit + rehash attack: off-chain consistent, chain disagrees
    target = audit.rows[7]
    target["metadata"]["i"] = 999
    from app.agents.audit import chain_hash, row_entry_hash

    prev = audit.rows[6]["row_hash"]
    for r in audit.rows[7:]:
        r["prev_hash"] = prev
        r["row_hash"] = chain_hash(prev, row_entry_hash(r))
        prev = r["row_hash"]
    assert (await audit.verify_chain())["valid"] is True
    v = await verify_event(target["event_id"], store, client)
    assert v["status"] == "mismatch"
    assert (await verify_ledger(store, client))["valid"] is False

    # the contract rejects re-anchoring an old range
    with pytest.raises(LedgerError) as exc:
        await client.anchor_batch("ab" * 32, merkle.build([target["row_hash"]]).root_hex, target["row_hash"], 3, 4)
    assert exc.value.code == "CONTRACT_REVERT"


async def test_sync_record_mode_on_real_chain():
    client = EvmLedgerClient(RPC, RECORDER_KEY, contract_address=await _deploy(), tx_timeout_s=60)
    audit = InMemoryAuditStore()
    await _append(AuditAgent(audit, anchor=EvmLedgerAnchor(client)), 2)
    assert all(r["anchor_tx"] for r in audit.rows)
    v = await verify_event(audit.rows[1]["event_id"], InMemoryLedgerStore(audit), client)
    assert v["mode"] == "record" and v["status"] == "verified"


AUDITOR_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"  # Anvil public dev key #2


async def test_tamper_alert_is_published_by_the_auditor_on_chain():
    from app.ledger.alerts import TamperAlerter

    address = await _deploy()
    client = EvmLedgerClient(RPC, RECORDER_KEY, contract_address=address, auditor_key=AUDITOR_KEY, tx_timeout_s=60)
    audit = InMemoryAuditStore()
    store = InMemoryLedgerStore(audit)
    await _append(AuditAgent(audit), 3)
    await AnchorWorker(store, client, batch_size=10, max_wait_s=3600).tick(force=True)

    audit.rows[1]["metadata"]["i"] = 42  # forge
    v = await verify_event(audit.rows[1]["event_id"], store, client, alerter=TamperAlerter(store, client))
    assert v["status"] == "mismatch" and v["alert"]["status"] == "raised"

    logs = await client._contract_or_raise().events.TamperAlert().get_logs(from_block=0)
    assert len(logs) == 1
    assert logs[0]["args"]["auditor"] == AUDITOR
    assert logs[0]["args"]["reason"] == "row_fields_modified"
    assert logs[0]["args"]["batchId"].hex() == audit.rows[1]["batch_id"]

    # the RECORDER key cannot raise alerts (role separation)
    recorder_only = EvmLedgerClient(RPC, RECORDER_KEY, contract_address=address, auditor_key=RECORDER_KEY)
    with pytest.raises(LedgerError):
        await recorder_only.raise_tamper_alert("ab" * 32, "cd" * 32, "x")
