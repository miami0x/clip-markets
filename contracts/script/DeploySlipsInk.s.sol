// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";

import {SlipsStaking} from "../src/SlipsStaking.sol";
import {SlipsVault} from "../src/SlipsVault.sol";
import {SlipsFactory} from "../src/SlipsFactory.sol";

/// @title DeploySlipsInk
/// @notice Deploys and wires SlipsStaking, SlipsVault, and SlipsFactory on Ink Mainnet (Chain ID 57073).
contract DeploySlipsInk is Script {
    // Verified Ink Mainnet (57073) constants
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDG = 0xe343167631d89B6Ffc58B88d6b7fB0228795491D;
    address internal constant SWAP_ROUTER_02 = 0x177778F19E89dD1012BdBe603F144088A95C4B53;

    function run() external {
        require(block.chainid == 57073, "Wrong chainId: expected Ink 57073");
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(deployerKey);
        address keeper = vm.envAddress("KEEPER_ADDRESS");

        console2.log("=== Deploying Slips Market Protocol (Ink 57073) ===");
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

        string memory outPath = "./deployments/57073.json";
        vm.writeJson(json, outPath);
        console2.log("Deployment manifest written to:", outPath);
    }
}
