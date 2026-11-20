"""Merkle trees compatible with OpenZeppelin ``MerkleProof`` (contracts/src/AuditLedger.sol).

Convention (must stay identical to the contract):
* leaf  = keccak256(row_hash bytes)          (row_hash is the 32-byte SHA-256 chain hash)
* node  = keccak256(min(a, b) || max(a, b))  (sorted pairs, so proofs carry no left/right flags)
* an odd node at the end of a level is promoted unchanged to the next level

Leaves are hashed once (32-byte preimage) while internal nodes hash 64 bytes, so a leaf
can never be confused with an internal node.
"""

from __future__ import annotations

from dataclasses import dataclass

from eth_hash.auto import keccak


def _b32(hex_or_bytes: str | bytes) -> bytes:
    raw = bytes.fromhex(hex_or_bytes.removeprefix("0x")) if isinstance(hex_or_bytes, str) else hex_or_bytes
    if len(raw) != 32:
        raise ValueError("expected a 32-byte hash")
    return raw


def leaf(row_hash: str | bytes) -> bytes:
    return keccak(_b32(row_hash))


def hash_pair(a: bytes, b: bytes) -> bytes:
    return keccak(a + b) if a < b else keccak(b + a)


@dataclass(frozen=True)
class MerkleTree:
    root: bytes
    proofs: list[list[bytes]]  # proofs[i] proves leaves[i]

    @property
    def root_hex(self) -> str:
        return self.root.hex()

    def proof_hex(self, i: int) -> list[str]:
        return [p.hex() for p in self.proofs[i]]


def build(row_hashes: list[str | bytes]) -> MerkleTree:
    if not row_hashes:
        raise ValueError("cannot build a Merkle tree with no leaves")
    level = [leaf(h) for h in row_hashes]
    proofs: list[list[bytes]] = [[] for _ in level]
    # positions[i] = index of leaf i's ancestor in the current level
    positions = list(range(len(level)))
    while len(level) > 1:
        nxt: list[bytes] = []
        for j in range(0, len(level), 2):
            nxt.append(hash_pair(level[j], level[j + 1]) if j + 1 < len(level) else level[j])
        for i, pos in enumerate(positions):
            sibling = pos ^ 1
            if sibling < len(level):
                proofs[i].append(level[sibling])
            positions[i] = pos // 2
        level = nxt
    return MerkleTree(root=level[0], proofs=proofs)


def verify(row_hash: str | bytes, proof: list[str | bytes], root: str | bytes) -> bool:
    node = leaf(row_hash)
    for p in proof:
        node = hash_pair(node, _b32(p))
    return node == _b32(root)
