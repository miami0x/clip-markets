// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {SlipsFactory} from "../src/SlipsFactory.sol";
import {SlipsVault} from "../src/SlipsVault.sol";

/// @title SeedTranches
/// @notice Deposits initial LP USDG liquidity into SlipsVault and seeds 3 live active tranches
///         (cNVDA, pTSLA, cMSTR) on Robinhood Chain (4663) with 30-day block.timestamp expiries.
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
        uint256 seedUsdgAmount = vm.envOr("SEED_USDG_AMOUNT", uint256(50e6));

        address nvda = vm.envOr("UNDERLYING_NVDA", DEFAULT_NVDA);
        address tsla = vm.envOr("UNDERLYING_TSLA", DEFAULT_TSLA);
        address mstr = vm.envOr("UNDERLYING_MSTR", DEFAULT_MSTR);

        uint64 expiry30d = (block.timestamp + 30 days).toUint64();

        console2.log("=== Seeding Slips Market Vault & Tranches ===");
        console2.log("Chain ID:        ", block.chainid);
        console2.log("Deployer:        ", deployer);
        console2.log("SlipsFactory:    ", address(factory));
        console2.log("SlipsVault:      ", address(vault));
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
        }

        // 1. cNVDA — Call, Spot $120.32, Strike $126.00, MaxPayout $40/share, Mark $0.005623/slip
        (bytes32 nvdaId, address nvdaSlip) = factory.createTranche(
            "Slips NVDA 126C 30D",
            "cNVDA-126C",
            nvda,
            true,
            126_00000000,
            expiry30d,
            40e6,
            562_300,
            120_32000000
        );

        // 2. pTSLA — Put, Spot $362.15, Strike $345.00, MaxPayout $75/share, Mark $0.018500/slip
        (bytes32 tslaId, address tslaSlip) = factory.createTranche(
            "Slips TSLA 345P 30D",
            "pTSLA-345P",
            tsla,
            false,
            345_00000000,
            expiry30d,
            75e6,
            1_850_000,
            362_15000000
        );

        // 3. cMSTR — Call, Spot $52.01, Strike $56.00, MaxPayout $25/share, Mark $0.003850/slip
        (bytes32 mstrId, address mstrSlip) = factory.createTranche(
            "Slips MSTR 56C 30D",
            "cMSTR-56C",
            mstr,
            true,
            56_00000000,
            expiry30d,
            25e6,
            385_000,
            52_01000000
        );

        vm.stopBroadcast();

        console2.log("Created cNVDA trancheId:", vm.toString(nvdaId), "token:", nvdaSlip);
        console2.log("Created pTSLA trancheId:", vm.toString(tslaId), "token:", tslaSlip);
        console2.log("Created cMSTR trancheId:", vm.toString(mstrId), "token:", mstrSlip);
    }
}
