// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {SlipsFactory} from "../src/SlipsFactory.sol";
import {SlipsVault} from "../src/SlipsVault.sol";

/// @title SeedTranchesInk
/// @notice Seeds 5 paired ~3x-capped canonical xStock tranches on Ink Mainnet (57073) with 30-day expiries.
contract SeedTranchesInk is Script {
    using SafeCast for uint256;

    // Verified Ink Mainnet (57073) addresses
    address internal constant USDG = 0xe343167631d89B6Ffc58B88d6b7fB0228795491D;
    address internal constant WNVDAX = 0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5;
    address internal constant WTSLAX = 0xc3FdBe3A68EE5dE461D30415a8165cf9Aefe1171;
    address internal constant WSPYX = 0xE7E553Cd128F0011777323A0b44a7b96EA1CB540;

    function run() external {
        require(block.chainid == 57073, "Wrong chainId: expected Ink 57073");
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(deployerKey);

        SlipsFactory factory = SlipsFactory(vm.envAddress("SLIPS_FACTORY"));
        SlipsVault vault = SlipsVault(vm.envAddress("SLIPS_VAULT"));
        uint256 seedUsdgAmount = vm.envOr("SEED_USDG_AMOUNT", uint256(0));

        uint64 expiry30d = (block.timestamp + 30 days).toUint64();

        console2.log("=== Seeding Slips Market Ink (57073) Canonical Tranches ===");
        console2.log("Expiry (30d ts):", expiry30d);

        vm.startBroadcast(deployerKey);

        if (seedUsdgAmount > 0) {
            uint256 usdgBalance = IERC20(USDG).balanceOf(deployer);
            uint256 depositAmount = usdgBalance < seedUsdgAmount ? usdgBalance : seedUsdgAmount;
            require(depositAmount > 0, "Deployer has 0 USDG for liquidity seed");
            IERC20(USDG).approve(address(vault), depositAmount);
            vault.depositLiquidity(depositAmount);
        }

        // 1. cNVDA-145C — Call, Spot $140.63, Strike $145.00, MaxPayout $12/share, Mark $0.003950/slip (~3.04x)
        (bytes32 nvdaCallId, address nvdaCallSlip) = factory.createCanonicalTranche(
            "Slips NVDA 145C 30D", "cNVDA-145C", WNVDAX, true, 145_00000000, expiry30d, 12e6, 395_000, 140_63000000
        );

        // 2. pNVDA-132P — Put, Spot $140.63, Strike $132.00, MaxPayout $11/share, Mark $0.003650/slip (~3.01x)
        (bytes32 nvdaPutId, address nvdaPutSlip) = factory.createCanonicalTranche(
            "Slips NVDA 132P 30D", "pNVDA-132P", WNVDAX, false, 132_00000000, expiry30d, 11e6, 365_000, 140_63000000
        );

        // 3. cTSLA-410C — Call, Spot $391.59, Strike $410.00, MaxPayout $50/share, Mark $0.016500/slip (~3.03x)
        (bytes32 tslaCallId, address tslaCallSlip) = factory.createCanonicalTranche(
            "Slips TSLA 410C 30D", "cTSLA-410C", WTSLAX, true, 410_00000000, expiry30d, 50e6, 1_650_000, 391_59000000
        );

        // 4. pTSLA-370P — Put, Spot $391.59, Strike $370.00, MaxPayout $45/share, Mark $0.015000/slip (~3.00x)
        (bytes32 tslaPutId, address tslaPutSlip) = factory.createCanonicalTranche(
            "Slips TSLA 370P 30D", "pTSLA-370P", WTSLAX, false, 370_00000000, expiry30d, 45e6, 1_500_000, 391_59000000
        );

        // 5. cSPY-760C — Call, Spot $745.11, Strike $760.00, MaxPayout $45/share, Mark $0.014800/slip (~3.04x)
        (bytes32 spyCallId, address spyCallSlip) = factory.createCanonicalTranche(
            "Slips SPY 760C 30D", "cSPY-760C", WSPYX, true, 760_00000000, expiry30d, 45e6, 1_480_000, 745_11000000
        );

        vm.stopBroadcast();

        string memory k = "tranches";
        vm.serializeUint(k, "expiry", expiry30d);
        vm.serializeBytes32(k, "cNVDA_145C_id", nvdaCallId);
        vm.serializeAddress(k, "cNVDA_145C_slip", nvdaCallSlip);
        vm.serializeBytes32(k, "pNVDA_132P_id", nvdaPutId);
        vm.serializeAddress(k, "pNVDA_132P_slip", nvdaPutSlip);
        vm.serializeBytes32(k, "cTSLA_410C_id", tslaCallId);
        vm.serializeAddress(k, "cTSLA_410C_slip", tslaCallSlip);
        vm.serializeBytes32(k, "pTSLA_370P_id", tslaPutId);
        vm.serializeAddress(k, "pTSLA_370P_slip", tslaPutSlip);
        vm.serializeBytes32(k, "cSPY_760C_id", spyCallId);
        string memory json = vm.serializeAddress(k, "cSPY_760C_slip", spyCallSlip);

        vm.writeJson(json, "./deployments/57073-tranches.json");
        console2.log("cNVDA-145C:", nvdaCallSlip);
        console2.log("pNVDA-132P:", nvdaPutSlip);
        console2.log("cTSLA-410C:", tslaCallSlip);
        console2.log("pTSLA-370P:", tslaPutSlip);
        console2.log("cSPY-760C: ", spyCallSlip);
    }
}
