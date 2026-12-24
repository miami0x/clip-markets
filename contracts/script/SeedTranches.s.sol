// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {SlipsFactory} from "../src/SlipsFactory.sol";
import {SlipsVault} from "../src/SlipsVault.sol";

/// @title SeedTranches
/// @notice Optionally deposits initial LP USDG liquidity into SlipsVault (skipped cleanly when SEED_USDG_AMOUNT=0)
///         and seeds 5 paired ~3x-capped canonical tranches (cNVDA-142C, pNVDA-130P, cTSLA-395C, pTSLA-360P,
///         cMSTR-64C) on Robinhood Chain (4663) with 30-day block.timestamp expiries.
contract SeedTranches is Script {
    using SafeCast for uint256;

    // Verified Robinhood Chain (4663) mainnet addresses
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant DEFAULT_NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;
    address internal constant DEFAULT_TSLA = 0x322F0929c4625eD5bAd873c95208D54E1c003b2d;
    address internal constant DEFAULT_MSTR = 0xec262a75e413fAfD0dF80480274532C79D42da09;

    function run() external {
        uint256 deployerKey = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(deployerKey);

        SlipsFactory factory = SlipsFactory(vm.envAddress("SLIPS_FACTORY"));
        SlipsVault vault = SlipsVault(vm.envAddress("SLIPS_VAULT"));
        uint256 seedUsdgAmount = vm.envOr("SEED_USDG_AMOUNT", uint256(0));

        address nvda = vm.envOr("UNDERLYING_NVDA", DEFAULT_NVDA);
        address tsla = vm.envOr("UNDERLYING_TSLA", DEFAULT_TSLA);
        address mstr = vm.envOr("UNDERLYING_MSTR", DEFAULT_MSTR);

        uint64 expiry30d = (block.timestamp + 30 days).toUint64();

        console2.log("=== Seeding Slips Market v2 Canonical Tranches ===");
        console2.log("Chain ID:        ", block.chainid);
        console2.log("Deployer:        ", deployer);
        console2.log("SlipsFactory:    ", address(factory));
        console2.log("SlipsVault:      ", address(vault));
        console2.log("Seed USDG Amount:", seedUsdgAmount);
        console2.log("Expiry (30d ts): ", expiry30d);

        vm.startBroadcast(deployerKey);

        if (seedUsdgAmount > 0) {
            uint256 usdgBalance = IERC20(USDG).balanceOf(deployer);
            uint256 depositAmount = usdgBalance < seedUsdgAmount ? usdgBalance : seedUsdgAmount;
            require(depositAmount > 0, "Deployer has 0 USDG for liquidity seed");

            IERC20(USDG).approve(address(vault), depositAmount);
            uint256 lpShares = vault.depositLiquidity(depositAmount);
            console2.log("Deposited LP USDG (6 dec):", depositAmount);
            console2.log("Minted LP Shares:         ", lpShares);
        } else {
            console2.log("SEED_USDG_AMOUNT=0 -> skipping initial LP deposit");
        }

        // 1. cNVDA-142C — Call, Spot $135.81, Strike $142.00, MaxPayout $12/share, Mark $0.003900/slip (~3.08x)
        (bytes32 nvdaCallId, address nvdaCallSlip) = factory.createCanonicalTranche(
            "Slips NVDA 142C 30D",
            "cNVDA-142C",
            nvda,
            true,
            142_00000000,
            expiry30d,
            12e6,
            390_000,
            135_81000000
        );

        // 2. pNVDA-130P — Put, Spot $135.81, Strike $130.00, MaxPayout $11/share, Mark $0.003650/slip (~3.01x)
        (bytes32 nvdaPutId, address nvdaPutSlip) = factory.createCanonicalTranche(
            "Slips NVDA 130P 30D",
            "pNVDA-130P",
            nvda,
            false,
            130_00000000,
            expiry30d,
            11e6,
            365_000,
            135_81000000
        );

        // 3. cTSLA-395C — Call, Spot $376.36, Strike $395.00, MaxPayout $50/share, Mark $0.016500/slip (~3.03x)
        (bytes32 tslaCallId, address tslaCallSlip) = factory.createCanonicalTranche(
            "Slips TSLA 395C 30D",
            "cTSLA-395C",
            tsla,
            true,
            395_00000000,
            expiry30d,
            50e6,
            1_650_000,
            376_36000000
        );

        // 4. pTSLA-360P — Put, Spot $376.36, Strike $360.00, MaxPayout $45/share, Mark $0.015200/slip (~2.96x)
        (bytes32 tslaPutId, address tslaPutSlip) = factory.createCanonicalTranche(
            "Slips TSLA 360P 30D",
            "pTSLA-360P",
            tsla,
            false,
            360_00000000,
            expiry30d,
            45e6,
            1_520_000,
            376_36000000
        );

        // 5. cMSTR-64C — Call, Spot $58.86, Strike $64.00, MaxPayout $12/share, Mark $0.003850/slip (~3.12x)
        (bytes32 mstrCallId, address mstrCallSlip) = factory.createCanonicalTranche(
            "Slips MSTR 64C 30D",
            "cMSTR-64C",
            mstr,
            true,
            64_00000000,
            expiry30d,
            12e6,
            385_000,
            58_86000000
        );

        vm.stopBroadcast();

        console2.log("Created cNVDA-142C trancheId:", vm.toString(nvdaCallId), "token:", nvdaCallSlip);
        console2.log("Created pNVDA-130P trancheId:", vm.toString(nvdaPutId), "token:", nvdaPutSlip);
        console2.log("Created cTSLA-395C trancheId:", vm.toString(tslaCallId), "token:", tslaCallSlip);
        console2.log("Created pTSLA-360P trancheId:", vm.toString(tslaPutId), "token:", tslaPutSlip);
        console2.log("Created cMSTR-64C  trancheId:", vm.toString(mstrCallId), "token:", mstrCallSlip);
    }
}
