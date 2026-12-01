"""Chain client for AuditLedger.sol.

``EvmLedgerClient`` talks to any EVM JSON-RPC node (Anvil locally, Besu/QBFT for the
stretch comparison) with web3.py. ``InMemoryLedgerClient`` mimics the contract's rules
for unit tests and for running the anchoring logic without a node.

The contract address is resolved lazily (env var, or the deployments/<chainId>.json file
written by the one-shot deploy container), so pipeline-crew can start before the contract
exists and pick it up as soon as it is deployed.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Protocol

from app.ledger import merkle

log = logging.getLogger(__name__)

ABI_PATH = Path(__file__).with_name("AuditLedger.abi.json")


class LedgerError(Exception):
    def __init__(self, code: str, message: str, *, retryable: bool) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable


@dataclass(frozen=True)
class TxResult:
    tx_hash: str
    block_number: int
    gas_used: int


@dataclass(frozen=True)
class ChainBatch:
    merkle_root: str
    chain_head: str
    first_seq: int
    last_seq: int
    anchored_at: int


def _b32(hex_str: str) -> bytes:
    raw = bytes.fromhex(hex_str.removeprefix("0x"))
    if len(raw) != 32:
        raise ValueError("expected 32 bytes")
    return raw


class LedgerClient(Protocol):
    async def anchor_batch(self, batch_id: str, merkle_root: str, chain_head: str, first_seq: int, last_seq: int) -> TxResult: ...
    async def get_batch(self, batch_id: str) -> Optional[ChainBatch]: ...
    async def verify_in_batch(self, batch_id: str, row_hash: str, proof: list[str]) -> bool: ...
    async def record(self, record_id: str, event_type: int, data_hash: str) -> TxResult: ...
    async def verify_record(self, record_id: str, data_hash: str) -> bool: ...
    async def raise_tamper_alert(self, batch_id: str, record_id: str, reason: str) -> TxResult: ...
    async def status(self) -> dict: ...


# ---------------------------------------------------------------------------
# In-memory (tests / no node)
# ---------------------------------------------------------------------------


class InMemoryLedgerClient:
    """Enforces the same rules as AuditLedger.sol (write-once, forward-only ranges)."""

    def __init__(self) -> None:
        self.batches: dict[str, ChainBatch] = {}
        self.records: dict[str, str] = {}
        self.last_anchored_seq = 0
        self.block = 0
        self.down = False  # failure injection
        self.alerts: list[tuple[str, str, str]] = []  # (batch_id, record_id, reason)

    def _tx(self) -> TxResult:
        if self.down:
            raise LedgerError("RPC_UNAVAILABLE", "ledger node unreachable", retryable=True)
        self.block += 1
        return TxResult(tx_hash="0x" + f"{self.block:064x}", block_number=self.block, gas_used=150_000)

    async def anchor_batch(self, batch_id: str, merkle_root: str, chain_head: str, first_seq: int, last_seq: int) -> TxResult:
        if self.down:
            raise LedgerError("RPC_UNAVAILABLE", "ledger node unreachable", retryable=True)
        if batch_id in self.batches:
            raise LedgerError("BATCH_EXISTS", batch_id, retryable=False)
        if first_seq > last_seq or first_seq <= self.last_anchored_seq:
            raise LedgerError("INVALID_RANGE", f"{first_seq}-{last_seq} after {self.last_anchored_seq}", retryable=False)
        tx = self._tx()
        self.batches[batch_id] = ChainBatch(merkle_root, chain_head, first_seq, last_seq, int(time.time()))
        self.last_anchored_seq = last_seq
        return tx

    async def get_batch(self, batch_id: str) -> Optional[ChainBatch]:
        if self.down:
            raise LedgerError("RPC_UNAVAILABLE", "ledger node unreachable", retryable=True)
        return self.batches.get(batch_id)

    async def verify_in_batch(self, batch_id: str, row_hash: str, proof: list[str]) -> bool:
        b = await self.get_batch(batch_id)
        return bool(b) and merkle.verify(row_hash, proof, b.merkle_root)

    async def record(self, record_id: str, event_type: int, data_hash: str) -> TxResult:
        if record_id in self.records:
            raise LedgerError("ALREADY_RECORDED", record_id, retryable=False)
        tx = self._tx()
        self.records[record_id] = data_hash
        return tx

    async def verify_record(self, record_id: str, data_hash: str) -> bool:
        return self.records.get(record_id) == data_hash

    async def raise_tamper_alert(self, batch_id: str, record_id: str, reason: str) -> TxResult:
        tx = self._tx()
        self.alerts.append((batch_id, record_id, reason))
        return tx

    async def status(self) -> dict:
        return {"backend": "in-memory", "tamper_alerts": len(self.alerts), "connected": not self.down, "batch_count": len(self.batches), "last_anchored_seq": self.last_anchored_seq}


# ---------------------------------------------------------------------------
# EVM (web3.py)
# ---------------------------------------------------------------------------


class EvmLedgerClient:
    def __init__(
        self,
        rpc_url: str,
        recorder_key: str,
        contract_address: str = "",
        auditor_key: str = "",
        deployment_file: str = "",
        tx_timeout_s: float = 30.0,
        confirmations: int = 1,
    ) -> None:
        from web3 import AsyncWeb3
        from web3.providers.rpc import AsyncHTTPProvider

        self.w3 = AsyncWeb3(AsyncHTTPProvider(rpc_url, request_kwargs={"timeout": 10}))
        self.account = self.w3.eth.account.from_key(recorder_key) if recorder_key else None
        # Separate AUDITOR identity (SPEC 7: separate RECORDER and AUDITOR keys).
        self.auditor = self.w3.eth.account.from_key(auditor_key) if auditor_key else None
        self._address = contract_address
        self._deployment_file = deployment_file
        self.tx_timeout_s = tx_timeout_s
        self.confirmations = max(1, confirmations)
        self._abi = json.loads(ABI_PATH.read_text(encoding="utf-8"))
        self._contract = None
        self._chain_id: Optional[int] = None
        self._send_lock = asyncio.Lock()  # one nonce stream per process (per key, both under one lock)

    @property
    def recorder_address(self) -> Optional[str]:
        return self.account.address if self.account else None

    def _resolve_address(self) -> Optional[str]:
        if self._address:
            return self._address
        if self._deployment_file and Path(self._deployment_file).exists():
            try:
                self._address = json.loads(Path(self._deployment_file).read_text(encoding="utf-8"))["address"]
            except (ValueError, KeyError):
                return None
        return self._address or None

    def _contract_or_raise(self):
        if self._contract is None:
            address = self._resolve_address()
            if not address:
                raise LedgerError("NOT_DEPLOYED", "AuditLedger address unknown (deploy not finished?)", retryable=True)
            self._contract = self.w3.eth.contract(address=self.w3.to_checksum_address(address), abi=self._abi)
        return self._contract

    async def _send(self, fn, signer=None) -> TxResult:
        account = signer or self.account
        if account is None:
            raise LedgerError("NO_RECORDER_KEY", "LEDGER_RECORDER_KEY not configured", retryable=False)
        from web3.exceptions import ContractLogicError, TimeExhausted

        async with self._send_lock:
            try:
                if self._chain_id is None:
                    self._chain_id = await self.w3.eth.chain_id
                nonce = await self.w3.eth.get_transaction_count(account.address, "pending")
                tx = await fn.build_transaction({"from": account.address, "nonce": nonce, "chainId": self._chain_id})
                signed = account.sign_transaction(tx)
                tx_hash = await self.w3.eth.send_raw_transaction(signed.raw_transaction)
                receipt = await self.w3.eth.wait_for_transaction_receipt(tx_hash, timeout=self.tx_timeout_s)
            except ContractLogicError as exc:
                # Custom errors (BatchExists, InvalidRange, AlreadyRecorded) come back here at estimate time.
                raise LedgerError("CONTRACT_REVERT", str(exc)[:200], retryable=False) from exc
            except TimeExhausted as exc:
                raise LedgerError("TX_TIMEOUT", "transaction not mined in time", retryable=True) from exc
            except (OSError, asyncio.TimeoutError) as exc:
                raise LedgerError("RPC_UNAVAILABLE", type(exc).__name__, retryable=True) from exc
            except Exception as exc:  # noqa: BLE001 - web3 raises many transport types
                if type(exc).__name__ in {"ClientConnectorError", "ClientError", "ProviderConnectionError", "ServerDisconnectedError"}:
                    raise LedgerError("RPC_UNAVAILABLE", type(exc).__name__, retryable=True) from exc
                raise
        if receipt["status"] != 1:
            raise LedgerError("TX_REVERTED", tx_hash.hex(), retryable=False)
        return TxResult(tx_hash="0x" + tx_hash.hex().removeprefix("0x"), block_number=receipt["blockNumber"], gas_used=receipt["gasUsed"])

    async def anchor_batch(self, batch_id: str, merkle_root: str, chain_head: str, first_seq: int, last_seq: int) -> TxResult:
        c = self._contract_or_raise()
        return await self._send(c.functions.recordBatch(_b32(batch_id), _b32(merkle_root), _b32(chain_head), first_seq, last_seq))

    async def get_batch(self, batch_id: str) -> Optional[ChainBatch]:
        c = self._contract_or_raise()
        try:
            root, head, first, last, at = await c.functions.getBatch(_b32(batch_id)).call()
        except Exception as exc:  # noqa: BLE001
            raise LedgerError("RPC_UNAVAILABLE", type(exc).__name__, retryable=True) from exc
        if at == 0:
            return None
        return ChainBatch(merkle_root=root.hex(), chain_head=head.hex(), first_seq=first, last_seq=last, anchored_at=at)

    async def verify_in_batch(self, batch_id: str, row_hash: str, proof: list[str]) -> bool:
        c = self._contract_or_raise()
        return bool(await c.functions.verifyInBatch(_b32(batch_id), _b32(row_hash), [_b32(p) for p in proof]).call())

    async def record(self, record_id: str, event_type: int, data_hash: str) -> TxResult:
        c = self._contract_or_raise()
        return await self._send(c.functions.record(_b32(record_id), event_type, _b32(data_hash)))

    async def verify_record(self, record_id: str, data_hash: str) -> bool:
        c = self._contract_or_raise()
        return bool(await c.functions.verify(_b32(record_id), _b32(data_hash)).call())

    async def raise_tamper_alert(self, batch_id: str, record_id: str, reason: str) -> TxResult:
        if self.auditor is None:
            raise LedgerError("NO_AUDITOR_KEY", "LEDGER_AUDITOR_KEY not configured", retryable=False)
        c = self._contract_or_raise()
        return await self._send(c.functions.raiseTamperAlert(_b32(batch_id), _b32(record_id), reason[:120]), signer=self.auditor)

    async def status(self) -> dict:
        out: dict = {
            "backend": "evm",
            "contract": self._resolve_address(),
            "recorder": self.recorder_address,
            "auditor": self.auditor.address if self.auditor else None,
        }
        try:
            out["chain_id"] = await self.w3.eth.chain_id
            out["block"] = await self.w3.eth.block_number
            out["connected"] = True
            if out["contract"]:
                c = self._contract_or_raise()
                out["batch_count"] = await c.functions.batchCount().call()
                out["last_anchored_seq"] = await c.functions.lastAnchoredSeq().call()
                out["latest_chain_head"] = (await c.functions.latestChainHead().call()).hex()
        except LedgerError as exc:
            out["error"] = exc.code
        except Exception as exc:  # noqa: BLE001
            out["connected"] = False
            out["error"] = type(exc).__name__
        return out
