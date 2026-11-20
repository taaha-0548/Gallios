// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {AuditLedger} from "../src/AuditLedger.sol";

/// Deploys AuditLedger and writes deployments/<chainId>.json for pipeline-crew.
///   forge script script/Deploy.s.sol --rpc-url $RPC --broadcast
/// Env: LEDGER_ADMIN_KEY (deployer + admin), LEDGER_RECORDER_ADDRESS, LEDGER_AUDITOR_ADDRESS
contract Deploy is Script {
    function run() external returns (AuditLedger ledger) {
        uint256 adminKey = vm.envUint("LEDGER_ADMIN_KEY");
        address recorder = vm.envAddress("LEDGER_RECORDER_ADDRESS");
        address auditor = vm.envAddress("LEDGER_AUDITOR_ADDRESS");
        address admin = vm.addr(adminKey);

        vm.startBroadcast(adminKey);
        ledger = new AuditLedger(admin, recorder, auditor);
        vm.stopBroadcast();

        string memory json = string.concat(
            '{"address":"', vm.toString(address(ledger)),
            '","chainId":', vm.toString(block.chainid),
            ',"admin":"', vm.toString(admin),
            '","recorder":"', vm.toString(recorder),
            '","auditor":"', vm.toString(auditor),
            '","deployBlock":', vm.toString(block.number), "}"
        );
        vm.writeFile(string.concat("deployments/", vm.toString(block.chainid), ".json"), json);
        console2.log("AuditLedger deployed at", address(ledger));
    }
}
