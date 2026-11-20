// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/// @title AuditLedger - integrity anchors for the Gallios off-chain audit hash chain (SPEC section 3)
/// @notice Stores hashes only: no PII, no payloads. Postgres is the source of data; this contract
///         proves the data has not been altered since it was anchored.
///
///  Two modes:
///  * Batch (default): every N events the anchor worker submits the Merkle root of the rows'
///    `row_hash` values plus the chain head (the last row's `row_hash`, which commits to every
///    earlier row through the off-chain hash chain).
///  * Record (experiment mode): one `record()` per audit event, to measure sync overhead.
///
///  Merkle convention: OpenZeppelin MerkleProof (sorted-pair keccak256),
///  leaf = keccak256(abi.encodePacked(rowHash)).
contract AuditLedger is AccessControl {
    bytes32 public constant RECORDER = keccak256("RECORDER");
    bytes32 public constant AUDITOR = keccak256("AUDITOR");

    struct Batch {
        bytes32 merkleRoot;
        bytes32 chainHead;
        uint64 firstSeq;
        uint64 lastSeq;
        uint64 anchoredAt;
    }

    /// recordId => dataHash (record mode)
    mapping(bytes32 => bytes32) public records;
    /// batchId => batch (batch mode)
    mapping(bytes32 => Batch) public batches;

    uint256 public batchCount;
    uint64 public lastAnchoredSeq;
    bytes32 public latestChainHead;

    event Recorded(bytes32 indexed recordId, uint8 eventType, bytes32 dataHash, uint256 timestamp, address recorder);
    event BatchAnchored(
        bytes32 indexed batchId,
        bytes32 merkleRoot,
        bytes32 chainHead,
        uint64 firstSeq,
        uint64 lastSeq,
        uint256 timestamp,
        address recorder
    );
    event TamperAlert(bytes32 indexed batchId, bytes32 indexed recordId, string reason, address auditor);

    error AlreadyRecorded(bytes32 recordId);
    error BatchExists(bytes32 batchId);
    error InvalidRange(uint64 firstSeq, uint64 lastSeq, uint64 lastAnchoredSeq);
    error ZeroHash();

    constructor(address admin, address recorder, address auditor) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(RECORDER, recorder);
        _grantRole(AUDITOR, auditor);
    }

    // ---------------------------------------------------------------- writes

    function record(bytes32 recordId, uint8 eventType, bytes32 dataHash) external onlyRole(RECORDER) {
        if (dataHash == bytes32(0)) revert ZeroHash();
        if (records[recordId] != bytes32(0)) revert AlreadyRecorded(recordId);
        records[recordId] = dataHash;
        emit Recorded(recordId, eventType, dataHash, block.timestamp, msg.sender);
    }

    /// @dev Sequences must move forward (gaps allowed: Postgres sequences can skip numbers),
    ///      so a batch can never re-anchor or rewrite an earlier range.
    function recordBatch(bytes32 batchId, bytes32 merkleRoot, bytes32 chainHead, uint64 firstSeq, uint64 lastSeq)
        external
        onlyRole(RECORDER)
    {
        if (merkleRoot == bytes32(0) || chainHead == bytes32(0)) revert ZeroHash();
        if (batches[batchId].anchoredAt != 0) revert BatchExists(batchId);
        if (firstSeq > lastSeq || firstSeq <= lastAnchoredSeq) revert InvalidRange(firstSeq, lastSeq, lastAnchoredSeq);

        batches[batchId] = Batch(merkleRoot, chainHead, firstSeq, lastSeq, uint64(block.timestamp));
        batchCount += 1;
        lastAnchoredSeq = lastSeq;
        latestChainHead = chainHead;
        emit BatchAnchored(batchId, merkleRoot, chainHead, firstSeq, lastSeq, block.timestamp, msg.sender);
    }

    /// @notice An auditor publishes that off-chain data no longer matches an anchor.
    function raiseTamperAlert(bytes32 batchId, bytes32 recordId, string calldata reason) external onlyRole(AUDITOR) {
        emit TamperAlert(batchId, recordId, reason, msg.sender);
    }

    // ---------------------------------------------------------------- reads

    function verify(bytes32 recordId, bytes32 dataHash) external view returns (bool) {
        return dataHash != bytes32(0) && records[recordId] == dataHash;
    }

    function verifyInBatch(bytes32 batchId, bytes32 rowHash, bytes32[] calldata proof) external view returns (bool) {
        bytes32 root = batches[batchId].merkleRoot;
        if (root == bytes32(0)) return false;
        return MerkleProof.verifyCalldata(proof, root, keccak256(abi.encodePacked(rowHash)));
    }

    function getBatch(bytes32 batchId) external view returns (Batch memory) {
        return batches[batchId];
    }
}
