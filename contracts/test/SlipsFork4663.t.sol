// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

import {OptionSlipERC20} from "../src/OptionSlipERC20.sol";
import {SlipsStaking} from "../src/SlipsStaking.sol";
import {SlipsVault} from "../src/SlipsVault.sol";
import {SlipsFactory} from "../src/SlipsFactory.sol";

/// @title SlipsFork4663Test
/// @notice Live Robinhood Chain (Chain ID 4663) mainnet fork integration test verifying end-to-end
///         WETH -> USDG swap on SwapRouter02 (fee tier 100) into `SlipsVault.buySlipsWithEth`.
contract SlipsFork4663Test is Test {
    // Verified Robinhood Chain (4663) mainnet addresses
    address internal constant WETH = 0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73;
    address internal constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;
    address internal constant SWAP_ROUTER_02 = 0xCaf681a66D020601342297493863E78C959E5cb2;
    address internal constant NVDA = 0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC;

    SlipsStaking internal staking;
    SlipsVault internal vault;
    SlipsFactory internal factory;

    address internal deployer = makeAddr("forkDeployer");
    address internal keeper = makeAddr("forkKeeper");
    address internal lp = makeAddr("forkLp");
    address internal creator = makeAddr("forkCreator");
    address internal trader = makeAddr("forkTrader");

    function setUp() public {
        if (block.chainid != 4663) {
            vm.skip(true);
        }

        assertGt(WETH.code.length, 0, "WETH missing on 4663 fork");
        assertGt(USDG.code.length, 0, "USDG missing on 4663 fork");
        assertGt(SWAP_ROUTER_02.code.length, 0, "SwapRouter02 missing on 4663 fork");
        assertGt(NVDA.code.length, 0, "NVDA missing on 4663 fork");

        vm.startPrank(deployer);
        staking = new SlipsStaking(USDG, deployer);
        vault = new SlipsVault(USDG, WETH, SWAP_ROUTER_02, address(staking), keeper, deployer);
        factory = new SlipsFactory(address(vault), deployer);

        vault.setFactory(address(factory));
        staking.setVault(address(vault));
        vm.stopPrank();
    }

    function test_Fork4663_BuySlipsWithEth_LiveSwapRouter02() public {
        // Verify default fee tier is the deepest verified 0.01% WETH/USDG pool (100)
        assertEq(vault.wethUsdgPoolFee(), 100);

        // Deal 50,000 USDG (6 decimals) to LP and deposit liquidity into SlipsVault
        uint256 lpSeed = 50_000e6;
        deal(USDG, lp, lpSeed);
        assertEq(IERC20(USDG).balanceOf(lp), lpSeed, "USDG deal failed");

        vm.startPrank(lp);
        IERC20(USDG).approve(address(vault), lpSeed);
        uint256 lpShares = vault.depositLiquidity(lpSeed);
        vm.stopPrank();
        assertEq(lpShares, lpSeed);

        // Create a real cNVDA tranche with 30-day block.timestamp expiry
        uint64 expiry = uint64(block.timestamp + 30 days);
        vm.prank(creator);
        (bytes32 trancheId, address slipTokenAddr) = factory.createTranche(
            "Slips NVDA 126C 30D",
            "cNVDA-126C",
            NVDA,
            true,
            126e8,
            expiry,
            40e6, // $40 max payout per share
            562_300, // $0.005623 per slip
            120_32000000 // $120.32 spot
        );

        // Fund trader with 0.01 ETH and execute live SwapRouter02 WETH->USDG->Slips buy
        uint256 ethIn = 0.01 ether;
        vm.deal(trader, ethIn);

        uint256 vaultUsdgBefore = IERC20(USDG).balanceOf(address(vault));
        uint256 stakingUsdgBefore = IERC20(USDG).balanceOf(address(staking));

        vm.prank(trader);
        uint256 slipsOut = vault.buySlipsWithEth{value: ethIn}(trancheId, 1, 1);

        uint256 traderSlipBalance = OptionSlipERC20(slipTokenAddr).balanceOf(trader);
        uint256 vaultUsdgDelta = IERC20(USDG).balanceOf(address(vault)) - vaultUsdgBefore;
        uint256 stakingUsdgDelta = IERC20(USDG).balanceOf(address(staking)) - stakingUsdgBefore;
        uint256 creatorFee = vault.claimableCreatorFees(creator);
        uint256 totalUsdgSwapped = vaultUsdgDelta + stakingUsdgDelta;

        console2.log("=== Robinhood Chain 4663 Live Fork Swap Output ===");
        console2.log("ETH In (wei):              ", ethIn);
        console2.log("USDG Received (6 dec):     ", totalUsdgSwapped);
        console2.log("Option Slips Minted (18d): ", slipsOut);
        console2.log("Vault USDG Added (6 dec):  ", vaultUsdgDelta);
        console2.log("Vault Reserved USDG (6d):  ", vault.totalVaultReservedUsdg());
        console2.log("Staking USDG Fee (6 dec):  ", stakingUsdgDelta);
        console2.log("Creator Claimable Fee (6d):", creatorFee);

        assertGt(slipsOut, 0, "Expected non-zero slips minted");
        assertEq(traderSlipBalance, slipsOut, "Trader slip balance mismatch");
        assertGt(vaultUsdgDelta, 0, "Expected USDG reserve to land in SlipsVault");
        assertGt(stakingUsdgDelta, 0, "Expected real USDG fees in SlipsStaking");
        assertGt(creatorFee, 0, "Expected non-zero creator claimable fee");
        assertEq(staking.undistributedRewards(), stakingUsdgDelta, "Expected Day-1 staking fees parked cleanly");
        assertLe(vault.totalVaultReservedUsdg(), vault.vaultBackingUsdg(), "Vault solvency violated");
        assertGe(
            IERC20(USDG).balanceOf(address(vault)),
            vault.vaultBackingUsdg() + vault.totalWriterCollateralUsdg() + vault.totalUnclaimedCreatorFees()
                + vault.totalExercisePoolsUsdg(),
            "Vault balance below obligations"
        );
    }
}
