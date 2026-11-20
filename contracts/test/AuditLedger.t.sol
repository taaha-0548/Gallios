// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AuditLedger} from "../src/AuditLedger.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

contract AuditLedgerTest is Test {
    AuditLedger ledger;
    address admin = makeAddr("admin");
    address recorder = makeAddr("recorder");
    address auditor = makeAddr("auditor");
    address stranger = makeAddr("stranger");

    // Three stand-in row hashes (keccak, not sha256: the sha256 precompile is an external call
    // and would consume vm.prank) and the sorted-pair keccak tree (same convention as
    // apps/pipeline-crew/app/ledger/merkle.py, which has a test against these vectors).
    bytes32 constant R1 = keccak256("row-1");
    bytes32 constant R2 = keccak256("row-2");
    bytes32 constant R3 = keccak256("row-3");

    function setUp() public {
        ledger = new AuditLedger(admin, recorder, auditor);
    }

    function _leaf(bytes32 rowHash) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(rowHash));
    }

    function _pair(bytes32 a, bytes32 b) internal pure returns (bytes32) {
        return a < b ? keccak256(abi.encodePacked(a, b)) : keccak256(abi.encodePacked(b, a));
    }

    function _root3() internal pure returns (bytes32) {
        // Level 0: L1 L2 L3 ; odd node promoted
        return _pair(_pair(_leaf(R1), _leaf(R2)), _leaf(R3));
    }

    // ------------------------------------------------------------- roles

    function test_RolesAssigned() public view {
        assertTrue(ledger.hasRole(ledger.DEFAULT_ADMIN_ROLE(), admin));
        assertTrue(ledger.hasRole(ledger.RECORDER(), recorder));
        assertTrue(ledger.hasRole(ledger.AUDITOR(), auditor));
        assertFalse(ledger.hasRole(ledger.RECORDER(), auditor));
    }

    function test_OnlyRecorderCanWrite() public {
        bytes32 role = ledger.RECORDER();
        vm.prank(stranger);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, stranger, role));
        ledger.recordBatch(keccak256("b1"), _root3(), R3, 1, 3);

        vm.prank(auditor);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, auditor, role));
        ledger.record(keccak256("e1"), 6, R1);
    }

    function test_AdminCanRotateRecorder() public {
        address next = makeAddr("next-recorder");
        bytes32 role = ledger.RECORDER();
        vm.startPrank(admin);
        ledger.grantRole(role, next);
        ledger.revokeRole(role, recorder);
        vm.stopPrank();
        vm.prank(next);
        ledger.recordBatch(keccak256("b1"), _root3(), R3, 1, 3);
        vm.prank(recorder);
        vm.expectRevert();
        ledger.recordBatch(keccak256("b2"), _root3(), R3, 4, 5);
    }

    // ------------------------------------------------------------- record mode

    function test_RecordAndVerify() public {
        vm.prank(recorder);
        vm.expectEmit(true, false, false, true);
        emit AuditLedger.Recorded(keccak256("e1"), 6, R1, block.timestamp, recorder);
        ledger.record(keccak256("e1"), 6, R1);
        assertTrue(ledger.verify(keccak256("e1"), R1));
        assertFalse(ledger.verify(keccak256("e1"), R2));
        assertFalse(ledger.verify(keccak256("unknown"), R1));
    }

    function test_RecordIsWriteOnce() public {
        vm.startPrank(recorder);
        ledger.record(keccak256("e1"), 6, R1);
        vm.expectRevert(abi.encodeWithSelector(AuditLedger.AlreadyRecorded.selector, keccak256("e1")));
        ledger.record(keccak256("e1"), 6, R2);
        vm.stopPrank();
    }

    function test_RejectsZeroHash() public {
        vm.prank(recorder);
        vm.expectRevert(AuditLedger.ZeroHash.selector);
        ledger.record(keccak256("e1"), 6, bytes32(0));
    }

    // ------------------------------------------------------------- batch mode

    function test_BatchAnchorAndProofs() public {
        bytes32 id = keccak256("b1");
        vm.prank(recorder);
        ledger.recordBatch(id, _root3(), R3, 1, 3);

        AuditLedger.Batch memory b = ledger.getBatch(id);
        assertEq(b.merkleRoot, _root3());
        assertEq(b.chainHead, R3);
        assertEq(b.firstSeq, 1);
        assertEq(b.lastSeq, 3);
        assertEq(ledger.batchCount(), 1);
        assertEq(ledger.lastAnchoredSeq(), 3);
        assertEq(ledger.latestChainHead(), R3);

        bytes32[] memory p1 = new bytes32[](2);
        p1[0] = _leaf(R2);
        p1[1] = _leaf(R3);
        assertTrue(ledger.verifyInBatch(id, R1, p1));

        bytes32[] memory p3 = new bytes32[](1);
        p3[0] = _pair(_leaf(R1), _leaf(R2));
        assertTrue(ledger.verifyInBatch(id, R3, p3));

        // tampered row hash fails
        assertFalse(ledger.verifyInBatch(id, keccak256("row-1-edited"), p1));
        // unknown batch fails
        assertFalse(ledger.verifyInBatch(keccak256("nope"), R1, p1));
    }

    function test_BatchRangesOnlyMoveForward() public {
        vm.startPrank(recorder);
        ledger.recordBatch(keccak256("b1"), _root3(), R3, 1, 3);

        vm.expectRevert(abi.encodeWithSelector(AuditLedger.BatchExists.selector, keccak256("b1")));
        ledger.recordBatch(keccak256("b1"), _root3(), R3, 4, 6);

        vm.expectRevert(abi.encodeWithSelector(AuditLedger.InvalidRange.selector, uint64(3), uint64(5), uint64(3)));
        ledger.recordBatch(keccak256("b2"), _root3(), R3, 3, 5); // overlaps

        vm.expectRevert(abi.encodeWithSelector(AuditLedger.InvalidRange.selector, uint64(9), uint64(8), uint64(3)));
        ledger.recordBatch(keccak256("b2"), _root3(), R3, 9, 8); // inverted

        ledger.recordBatch(keccak256("b2"), _root3(), R3, 7, 9); // gap allowed (DB sequences can skip)
        vm.stopPrank();
        assertEq(ledger.lastAnchoredSeq(), 9);
    }

    function test_AuditorTamperAlert() public {
        vm.prank(auditor);
        vm.expectEmit(true, true, false, true);
        emit AuditLedger.TamperAlert(keccak256("b1"), keccak256("e1"), "row_hash mismatch", auditor);
        ledger.raiseTamperAlert(keccak256("b1"), keccak256("e1"), "row_hash mismatch");

        vm.prank(recorder);
        vm.expectRevert();
        ledger.raiseTamperAlert(keccak256("b1"), keccak256("e1"), "x");
    }

    // ------------------------------------------------------------- gas (SPEC 3.8 cost experiment)

    function test_GasRecordSingle() public {
        vm.prank(recorder);
        ledger.record(keccak256("e1"), 6, R1);
    }

    function test_GasRecordBatch() public {
        vm.prank(recorder);
        ledger.recordBatch(keccak256("b1"), _root3(), R3, 1, 50);
    }
}
