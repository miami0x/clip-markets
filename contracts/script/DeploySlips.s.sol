// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {SlipsStaking} from "../src/SlipsStaking.sol";
import {SlipsVault} from "../src/SlipsVault.sol";
import {SlipsFactory} from "../src/SlipsFactory.sol";

/// @title DeploySlips
/// @notice Deploys and wires SlipsStaking, SlipsVault, and SlipsFactory on Robinhood Chain (Chain ID 4663).
/// @dev Reads DEPLOYER_KEY and KEEPER_ADDRESS from environment variables (never hardcoded).
///      Writes deployed contract addresses to `contracts/deployments/4663.json`.
contract DeploySlips is Script {
    // Verified Robinhood Chain (4663) mainnet constants
    address internal constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant SWAP_ROUTER_02 = 0xCaf681a66D020601342297493863E78C959E5cb2;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(deployerKey);
        address keeper = vm.envAddress("KEEPER_ADDRESS");

        console2.log("=== Deploying Slips Market Protocol ===");
        console2.log("Chain ID:    ", block.chainid);
        console2.log("Deployer:    ", deployer);
        console2.log("Keeper:      ", keeper);

        vm.startBroadcast(deployerKey);

        SlipsStaking staking = new SlipsStaking(USDG, deployer);
        SlipsVault vault = new SlipsVault(USDG, WETH, SWAP_ROUTER_02, address(staking), keeper, deployer);
        SlipsFactory factory = new SlipsFactory(address(vault), deployer);

        vault.setFactory(address(factory));
        staking.setVault(address(vault));
        vault.setKeeper(keeper);

        vm.stopBroadcast();

        console2.log("SlipsStaking:", address(staking));
        console2.log("SlipsVault:  ", address(vault));
        console2.log("SlipsFactory:", address(factory));
        console2.log("WETH/USDG Pool Fee:", vault.wethUsdgPoolFee());

        string memory rootKey = "deployment";
        vm.serializeUint(rootKey, "chainId", block.chainid);
        vm.serializeAddress(rootKey, "deployer", deployer);
        vm.serializeAddress(rootKey, "keeper", keeper);
        vm.serializeAddress(rootKey, "usdg", USDG);
        vm.serializeAddress(rootKey, "weth", WETH);
        vm.serializeAddress(rootKey, "swapRouter02", SWAP_ROUTER_02);
        vm.serializeUint(rootKey, "wethUsdgPoolFee", vault.wethUsdgPoolFee());
        vm.serializeAddress(rootKey, "slipsStaking", address(staking));
        vm.serializeAddress(rootKey, "slipsVault", address(vault));
        vm.serializeAddress(rootKey, "slipsFactory", address(factory));
        string memory json = vm.serializeUint(rootKey, "deployedAt", block.timestamp);

        string memory outPath = "./deployments/4663.json";
        vm.writeJson(json, outPath);
        console2.log("Deployment manifest written to:", outPath);
    }
}
