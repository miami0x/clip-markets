// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {SlipsStaking} from "../src/SlipsStaking.sol";
import {SlipsVault} from "../src/SlipsVault.sol";
import {SlipsFactory} from "../src/SlipsFactory.sol";

/// @title DeploySlipsInk
/// @notice Deploys and wires SlipsStaking, SlipsVault, and SlipsFactory on Ink Mainnet (57073) with USDT0 settlement.
contract DeploySlipsInk is Script {
    // Verified Ink Mainnet (57073) constants
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDT0 = 0x0200C29006150606B650577BBE7B6248F58470c1;
    address internal constant SWAP_ROUTER_02 = 0x177778F19E89dD1012BdBe603F144088A95C4B53;

    function run() external {
        require(block.chainid == 57073, "Wrong chainId: expected Ink 57073");
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(deployerKey);
        address keeper = vm.envAddress("KEEPER_ADDRESS");

        console2.log("=== Deploying Slips Market Protocol (Ink 57073 - USDT0) ===");
        console2.log("Chain ID:    ", block.chainid);
        console2.log("Deployer:    ", deployer);
        console2.log("Keeper:      ", keeper);
        console2.log("USDT0:       ", USDT0);

        vm.startBroadcast(deployerKey);

        SlipsStaking staking = new SlipsStaking(USDT0, deployer);
        SlipsVault vault = new SlipsVault(USDT0, WETH, SWAP_ROUTER_02, address(staking), keeper, deployer);
        SlipsFactory factory = new SlipsFactory(address(vault), deployer);

        vault.setFactory(address(factory));
        staking.setVault(address(vault));
        vault.setKeeper(keeper);

        vm.stopBroadcast();

        console2.log("SlipsStaking:", address(staking));
        console2.log("SlipsVault:  ", address(vault));
        console2.log("SlipsFactory:", address(factory));

        string memory rootKey = "deployment";
        vm.serializeUint(rootKey, "chainId", block.chainid);
        vm.serializeAddress(rootKey, "deployer", deployer);
        vm.serializeAddress(rootKey, "keeper", keeper);
        vm.serializeAddress(rootKey, "usdt0", USDT0);
        vm.serializeAddress(rootKey, "settlementToken", USDT0);
        vm.serializeAddress(rootKey, "weth", WETH);
        vm.serializeAddress(rootKey, "swapRouter02", SWAP_ROUTER_02);
        vm.serializeUint(rootKey, "wethSettlementPoolFee", vault.wethUsdgPoolFee());
        vm.serializeAddress(rootKey, "slipsStaking", address(staking));
        vm.serializeAddress(rootKey, "slipsVault", address(vault));
        vm.serializeAddress(rootKey, "slipsFactory", address(factory));
        string memory json = vm.serializeUint(rootKey, "deployedAt", block.timestamp);

        string memory outPath = "./deployments/57073.json";
        vm.writeJson(json, outPath);
        console2.log("Deployment manifest written to:", outPath);
    }
}
