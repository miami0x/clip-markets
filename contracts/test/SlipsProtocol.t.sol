// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

import {OptionSlipERC20} from "../src/OptionSlipERC20.sol";
import {SlipsStaking} from "../src/SlipsStaking.sol";
import {SlipsVault} from "../src/SlipsVault.sol";
import {SlipsFactory} from "../src/SlipsFactory.sol";
import {ISwapRouter02} from "../src/interfaces/ISlipsInterfaces.sol";

contract MockERC20 is ERC20 {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_) ERC20(name_, symbol_) {
        _decimals = decimals_;
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockWETH is ERC20 {
    constructor() ERC20("Wrapped Ether", "WETH") {}

    function deposit() external payable {
        _mint(msg.sender, msg.value);
    }
}

contract MockSwapRouter02 is ISwapRouter02 {
    MockWETH public immutable weth;
    MockERC20 public immutable usdg;
    uint256 public ethPriceUsdgE6 = 2_500e6; // $2,500 per ETH

    constructor(MockWETH weth_, MockERC20 usdg_) {
        weth = weth_;
        usdg = usdg_;
    }

    function exactInputSingle(ExactInputSingleParams calldata params)
        external
        payable
        override
        returns (uint256 amountOut)
    {
        require(params.tokenIn == address(weth) && params.tokenOut == address(usdg), "Invalid pair");
        require(weth.transferFrom(msg.sender, address(this), params.amountIn), "WETH pull failed");
        amountOut = Math.mulDiv(params.amountIn, ethPriceUsdgE6, 1e18);
        require(amountOut >= params.amountOutMinimum, "Slippage");
        usdg.mint(params.recipient, amountOut);
    }
}

contract SlipsProtocolTest is Test {
    MockERC20 internal usdg;
    MockERC20 internal slipsToken;
    MockERC20 internal nvda;
    MockWETH internal weth;
    MockSwapRouter02 internal router;

    SlipsStaking internal staking;
    SlipsVault internal vault;
    SlipsFactory internal factory;

    address internal owner = makeAddr("owner");
    address internal keeper = makeAddr("keeper");
    address internal creator = makeAddr("creator");
    address internal attacker = makeAddr("attacker");
    address internal lp = makeAddr("lp");
    address internal lp2 = makeAddr("lp2");
    address internal buyer = makeAddr("buyer");
    address internal writer = makeAddr("writer");
    address internal writer2 = makeAddr("writer2");
    address internal staker1 = makeAddr("staker1");
    address internal staker2 = makeAddr("staker2");

    uint64 internal defaultExpiry;

    function setUp() public {
        vm.warp(1_760_000_000);
        defaultExpiry = uint64(block.timestamp + 30 days);

        usdg = new MockERC20("Global Dollar", "USDG", 6);
        slipsToken = new MockERC20("Slips Protocol", "SLIPS", 18);
        nvda = new MockERC20("NVIDIA Tokenized Stock", "NVDA", 18);
        weth = new MockWETH();
        router = new MockSwapRouter02(weth, usdg);

        vm.startPrank(owner);
        staking = new SlipsStaking(address(usdg), owner);
        vault = new SlipsVault(address(usdg), address(weth), address(router), address(staking), keeper, owner);
        factory = new SlipsFactory(address(vault), owner);

        vault.setFactory(address(factory));
        staking.setVault(address(vault));
        vm.stopPrank();

        // Seed test balances
        usdg.mint(lp, 1_000_000e6);
        usdg.mint(lp2, 1_000_000e6);
        usdg.mint(buyer, 500_000e6);
        usdg.mint(attacker, 500_000e6);
        usdg.mint(writer, 500_000e6);
        usdg.mint(writer2, 500_000e6);

        slipsToken.mint(staker1, 20_000_000e18);
        slipsToken.mint(staker2, 20_000_000e18);
        slipsToken.mint(buyer, 20_000_000e18);

        vm.prank(lp);
        usdg.approve(address(vault), type(uint256).max);
        vm.prank(lp2);
        usdg.approve(address(vault), type(uint256).max);
        vm.prank(buyer);
        usdg.approve(address(vault), type(uint256).max);
        vm.prank(attacker);
        usdg.approve(address(vault), type(uint256).max);
        vm.prank(writer);
        usdg.approve(address(vault), type(uint256).max);
        vm.prank(writer2);
        usdg.approve(address(vault), type(uint256).max);
    }

    /// @dev Creates a canonical LP-backed tranche (`vaultEnabled = true`) via `createCanonicalTranche`.
    function _createCanonicalCallTranche() internal returns (bytes32 trancheId, OptionSlipERC20 slipToken) {
        // NVDA spot $135.81, strike $142, maxPayout $12/share ($0.012/slip), mark $0.004/slip (400_000 E8) => 3x cap
        vm.prank(owner);
        address tokenAddr;
        (trancheId, tokenAddr) = factory.createCanonicalTranche(
            "Slips NVDA 142C 30D",
            "cNVDA-142C",
            address(nvda),
            true,
            142e8,
            defaultExpiry,
            12e6,
            400_000, // $0.004000 per slip
            135_81000000
        );
        slipToken = OptionSlipERC20(tokenAddr);
    }

    /// @dev Creates a community tranche (`creator` gets 25% fees) and promotes it to LP-backed.
    function _createDefaultCallTranche() internal returns (bytes32 trancheId, OptionSlipERC20 slipToken) {
        // NVDA spot $120, strike $125, maxPayout $50/share ($0.05/slip), initialMark $0.01/slip (1e6 E8)
        vm.prank(creator);
        address tokenAddr;
        (trancheId, tokenAddr) = factory.createTranche(
            "cNVDA 125C 30D",
            "cNVDA-125C",
            address(nvda),
            true,
            125e8,
            defaultExpiry,
            50e6,
            1e6, // $0.010000 per slip
            120e8
        );
        vm.prank(owner);
        vault.setTrancheVaultEnabled(trancheId, true);
        slipToken = OptionSlipERC20(tokenAddr);
    }

    function _assertVaultAccountingSolvent() internal view {
        uint256 totalAccounted = vault.vaultBackingUsdg() + vault.totalWriterCollateralUsdg()
            + vault.totalUnclaimedCreatorFees() + vault.totalExercisePoolsUsdg();
        assertGe(usdg.balanceOf(address(vault)), totalAccounted, "Vault USDG balance below accounted obligations");
        assertLe(vault.totalVaultReservedUsdg(), vault.vaultBackingUsdg(), "Vault reserves exceed vault backing");
    }

    // -------------------------------------------------------------------------
    // 1. v2 Security Guardrail: Permissionless LP Drain Blocked (vaultEnabled)
    // -------------------------------------------------------------------------

    function test_V2_PermissionlessLPDrainBlocked_ModeBStillWorks() public {
        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        // Attacker permissionlessly creates a malicious deep-ITM call priced at $0.0001/slip (10_000 E8)
        // with $50/share max payout (500x underpriced!).
        vm.prank(attacker);
        (bytes32 maliciousId, address maliciousTokenAddr) = factory.createTranche(
            "Malicious Deep ITM Call",
            "cEVIL-1C",
            address(nvda),
            true,
            1e8, // $1 strike on $135 stock!
            defaultExpiry,
            50e6,
            10_000, // $0.0001 per slip
            135e8
        );
        OptionSlipERC20 maliciousSlip = OptionSlipERC20(maliciousTokenAddr);

        // Tranche is registered with vaultEnabled == false and maxBuyableUsdg == 0
        assertFalse(vault.getTranche(maliciousId).vaultEnabled);
        assertEq(vault.maxBuyableUsdg(maliciousId), 0);

        // Mode A buySlips MUST revert with TrancheVaultDisabled()
        vm.prank(attacker);
        vm.expectRevert(SlipsVault.TrancheVaultDisabled.selector);
        vault.buySlips(maliciousId, 10e6, 0);

        // Mode A buySlipsWithEth MUST revert with TrancheVaultDisabled()
        vm.deal(attacker, 1 ether);
        vm.prank(attacker);
        vm.expectRevert(SlipsVault.TrancheVaultDisabled.selector);
        vault.buySlipsWithEth{value: 0.01 ether}(maliciousId, 1, 1);

        // Mode C cashOutSlips MUST revert with TrancheVaultDisabled()
        vm.prank(attacker);
        vm.expectRevert(SlipsVault.TrancheVaultDisabled.selector);
        vault.cashOutSlips(maliciousId, 1e18, 0);

        // Non-owner cannot call createCanonicalTranche or setTrancheVaultEnabled
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        factory.createCanonicalTranche(
            "Unauthorized Canonical", "cUNAUTH", address(nvda), true, 150e8, defaultExpiry, 12e6, 390_000, 135e8
        );

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        vault.setTrancheVaultEnabled(maliciousId, true);

        // LP vault was 100% untouched!
        assertEq(vault.vaultBackingUsdg(), 10_000e6);
        assertEq(vault.totalVaultReservedUsdg(), 0);

        // Meanwhile, Mode B writer-collateralized minting STILL works with isolated collateral!
        vm.prank(writer);
        uint256 minted = vault.mintSlips(maliciousId, 2e18); // 2 shares = $100 isolated collateral
        assertEq(minted, 2_000e18);
        assertEq(maliciousSlip.balanceOf(writer), 2_000e18);
        assertEq(vault.totalWriterCollateralUsdg(), 100e6);
        assertEq(vault.vaultBackingUsdg(), 10_000e6); // LP backing untouched!

        // Creator still earns 25% of Mode B fees
        assertGt(vault.claimableCreatorFees(attacker), 0);

        // Settlement & exercise on Mode B tranche works cleanly without touching LP funds
        vm.warp(defaultExpiry);
        vm.prank(keeper);
        vault.settleTranche(maliciousId, 135e8);
        assertEq(vault.getTranche(maliciousId).payoutPerShareE6, 50e6);
        assertEq(vault.vaultBackingUsdg(), 10_000e6);

        vm.prank(writer);
        uint256 payout = vault.exercise(maliciousId, minted);
        assertGt(payout, 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 2. v2 Security Guardrail: Per-Tranche Utilization Cap (35%)
    // -------------------------------------------------------------------------

    function test_V2_PerTrancheUtilizationCap35Pct() public {
        (bytes32 trancheId,) = _createCanonicalCallTranche();
        assertTrue(vault.getTranche(trancheId).vaultEnabled);
        assertEq(vault.maxTrancheUtilizationBps(), 3_500);

        // Deposit $500 LP => 35% cap is $175 reserve (plus 35% of incoming netUsdg)
        // On a 3x tranche (maxPayout $12, mark $0.004/slip), each $1 bought needs ~$2.988 reserve.
        // Buying $50 requires ~$149.40 reserve (<= 35% of $549.80 = $192.43) -> succeeds!
        vm.prank(lp);
        vault.depositLiquidity(500e6);

        vm.prank(buyer);
        vault.buySlips(trancheId, 50e6, 1);

        // Second $50 buy would push reserve to ~$298.80, exceeding 35% of ~$599.60 ($209.86) -> REVERTS!
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.TrancheUtilizationExceeded.selector);
        vault.buySlips(trancheId, 50e6, 1);

        // Owner config validation for setMaxTrancheUtilizationBps
        vm.prank(owner);
        vm.expectRevert(SlipsVault.InvalidTrancheUtilizationBps.selector);
        vault.setMaxTrancheUtilizationBps(499);

        vm.prank(owner);
        vm.expectRevert(SlipsVault.InvalidTrancheUtilizationBps.selector);
        vault.setMaxTrancheUtilizationBps(10_001);

        // Raising utilization cap to 60% lets the second $50 buy succeed cleanly
        vm.prank(owner);
        vault.setMaxTrancheUtilizationBps(6_000);
        assertEq(vault.maxTrancheUtilizationBps(), 6_000);

        vm.prank(buyer);
        vault.buySlips(trancheId, 50e6, 1);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 3. v2 Security Guardrail: Max Single Buy Cap ($50)
    // -------------------------------------------------------------------------

    function test_V2_MaxSingleBuyCap50Usdg() public {
        (bytes32 trancheId,) = _createCanonicalCallTranche();
        assertEq(vault.maxSingleBuyUsdg(), 50e6);

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        // $50.000001 USDG buy MUST revert with OrderExceedsMaxBuy()
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.OrderExceedsMaxBuy.selector);
        vault.buySlips(trancheId, 50e6 + 1, 0);

        // ETH buy producing > $50 USDG (0.03 ETH * $2,500 = $75) MUST revert with OrderExceedsMaxBuy()
        vm.deal(buyer, 1 ether);
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.OrderExceedsMaxBuy.selector);
        vault.buySlipsWithEth{value: 0.03 ether}(trancheId, 1, 1);

        // Exact $50 buy succeeds
        vm.prank(buyer);
        uint256 slips = vault.buySlips(trancheId, 50e6, 1);
        assertGt(slips, 0);

        // Owner cannot set maxSingleBuyUsdg to 0
        vm.prank(owner);
        vm.expectRevert(SlipsVault.ZeroAmount.selector);
        vault.setMaxSingleBuyUsdg(0);

        // Owner raises cap to $100 -> $75 buy now succeeds
        vm.prank(owner);
        vault.setMaxSingleBuyUsdg(100e6);
        assertEq(vault.maxSingleBuyUsdg(), 100e6);

        vm.prank(buyer);
        uint256 slips75 = vault.buySlips(trancheId, 75e6, 1);
        assertGt(slips75, 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 4. v2 Security Guardrail: Cash-Out Cooldown (900s) & 4% Spread
    // -------------------------------------------------------------------------

    function test_V2_CashOutCooldownAnd4PctSpread() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createCanonicalCallTranche();
        assertEq(vault.cashOutSpreadBps(), 400);
        assertEq(vault.cashOutCooldown(), 900);

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        uint64 buyTs = uint64(vm.getBlockTimestamp());
        vm.prank(buyer);
        uint256 bought = vault.buySlips(trancheId, 50e6, 1);
        assertEq(vault.lastBuyTimestamp(trancheId, buyer), buyTs);

        // Immediate cash-out reverts with CashOutCooldownActive()
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.CashOutCooldownActive.selector);
        vault.cashOutSlips(trancheId, bought, 0);

        // 899 seconds later still reverts
        vm.warp(uint256(buyTs) + 899);
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.CashOutCooldownActive.selector);
        vault.cashOutSlips(trancheId, bought, 0);

        // 901 seconds later succeeds with exact 4.00% spread deducted
        vm.warp(uint256(buyTs) + 901);

        (uint256 qOut, uint256 qSpread, uint256 qFee,) = vault.quoteCashOut(trancheId, bought, buyer);
        uint256 expectedGross = Math.mulDiv(bought, 400_000, 1e20);
        uint256 expectedSpread = Math.mulDiv(expectedGross, 400, 10_000, Math.Rounding.Ceil);
        assertEq(qSpread, expectedSpread);
        assertGt(qFee, 0);

        uint256 usdgBefore = usdg.balanceOf(buyer);
        vm.prank(buyer);
        uint256 usdgOut = vault.cashOutSlips(trancheId, bought, qOut);
        assertEq(usdgOut, qOut);
        assertEq(usdg.balanceOf(buyer) - usdgBefore, qOut);
        assertEq(slipToken.balanceOf(buyer), 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 5. v2 Capacity Helper: maxBuyableUsdg() Exactness
    // -------------------------------------------------------------------------

    function test_V2_MaxBuyableUsdg_Exactness() public {
        (bytes32 trancheId,) = _createCanonicalCallTranche();

        // Zero LP => maxBuyableUsdg == 0
        assertEq(vault.maxBuyableUsdg(trancheId), 0);

        // Case A: Small LP ($200) -> 35% cap = $70 reserve -> raw max buy ~$23.33 -> safe ~23.21 (< $50)
        vm.prank(lp);
        vault.depositLiquidity(200e6);

        uint256 max1 = vault.maxBuyableUsdg(trancheId);
        assertGt(max1, 0);
        assertLt(max1, 50e6);

        // Buying exact maxBuyableUsdg(id) MUST succeed cleanly without reverting!
        vm.prank(buyer);
        uint256 slips1 = vault.buySlips(trancheId, max1, 1);
        assertGt(slips1, 0);

        // After buying near cap, check remaining maxBuyableUsdg and buy it too if > 0
        uint256 max2 = vault.maxBuyableUsdg(trancheId);
        if (max2 > 0) {
            vm.prank(buyer);
            uint256 slips2 = vault.buySlips(trancheId, max2, 1);
            assertGt(slips2, 0);
        }

        // Case B: Plenty of LP ($50,000) -> clamped cleanly at exact maxSingleBuyUsdg ($50)
        vm.prank(lp);
        vault.depositLiquidity(50_000e6);
        uint256 max3 = vault.maxBuyableUsdg(trancheId);
        assertEq(max3, 50e6);

        vm.prank(buyer);
        uint256 slips3 = vault.buySlips(trancheId, max3, 1);
        assertGt(slips3, 0);

        // Case C: Stale quote => returns 0
        uint64 updatedAt = vault.getTranche(trancheId).quoteUpdatedAt;
        vm.warp(uint256(updatedAt) + uint256(vault.maxQuoteAge()) + 1);
        assertEq(vault.maxBuyableUsdg(trancheId), 0);

        // Case D: Settled => returns 0
        vm.warp(defaultExpiry);
        assertEq(vault.maxBuyableUsdg(trancheId), 0);

        vm.prank(keeper);
        vault.settleTranche(trancheId, 140e8);
        assertEq(vault.maxBuyableUsdg(trancheId), 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 6. LP Deposit / Withdraw & Reserved USDG Protection
    // -------------------------------------------------------------------------

    function test_LpDepositWithdraw_AndRevertOnReservedUsdg() public {
        (bytes32 trancheId,) = _createDefaultCallTranche();

        vm.prank(owner);
        vault.setMaxSingleBuyUsdg(2_000e6);
        vm.prank(owner);
        vault.setMaxTrancheUtilizationBps(6_000);

        vm.prank(lp);
        uint256 shares = vault.depositLiquidity(10_000e6);
        assertEq(shares, 10_000e6);
        assertEq(vault.availableLiquidity(), 10_000e6);
        assertEq(vault.totalVaultUsdg(), 10_000e6);

        // Buyer buys $1,000 worth of slips at $0.01/slip => ~99.6 shares => ~$4,980 reserved
        vm.prank(buyer);
        vault.buySlips(trancheId, 1_000e6, 0);

        uint256 avail = vault.availableLiquidity();
        assertLt(avail, vault.totalVaultUsdg());

        // Attempting to withdraw all LP shares must revert because reserves are locked
        vm.prank(lp);
        vm.expectRevert(SlipsVault.InsufficientAvailableLiquidity.selector);
        vault.withdrawLiquidity(shares);

        // Withdrawing within availableLiquidity succeeds
        uint256 safeShares = Math.mulDiv(avail, vault.totalLpShares(), vault.vaultBackingUsdg());
        uint256 lpBalBefore = usdg.balanceOf(lp);
        vm.prank(lp);
        uint256 usdgOut = vault.withdrawLiquidity(safeShares);
        assertLe(usdgOut, avail);
        assertEq(usdg.balanceOf(lp) - lpBalBefore, usdgOut);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 7. Mode A Buy Slips, Fee Split (25% Creator / 75% Staking Day-1 Zero Stakers)
    // -------------------------------------------------------------------------

    function test_ModeA_BuySlips_FeeSplit_Day1ZeroStakers() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        // Buy with $50 USDG at $0.01/slip (1e6 E8). Protocol fee = 0.40% = $0.20 (200_000).
        // Creator gets 25% of fee = $0.05 (50_000). Staking gets 75% = $0.15 (150_000).
        // Net USDG = $49.80 (49_800_000) => 4,980e18 slips (4.98 shares).
        (uint256 qSlips, uint256 qFee, uint256 qNet, uint256 qReserve, uint8 qDiscount) =
            vault.quoteBuySlips(trancheId, 50e6, buyer);

        assertEq(qDiscount, 0);
        assertEq(qFee, 200_000);
        assertEq(qNet, 49_800_000);
        assertEq(qSlips, 4_980e18);
        assertEq(qReserve, 249e6);

        vm.prank(buyer);
        uint256 slipsOut = vault.buySlips(trancheId, 50e6, qSlips);

        assertEq(slipsOut, qSlips);
        assertEq(slipToken.balanceOf(buyer), 4_980e18);

        // Verify 25% creator fee claimable & 75% parked in SlipsStaking (totalStaked == 0, pre-bind!)
        assertEq(vault.claimableCreatorFees(creator), 50_000);
        assertEq(staking.undistributedRewards(), 150_000);
        assertEq(staking.totalFeesDistributed(), 150_000);
        assertEq(usdg.balanceOf(address(staking)), 150_000);

        // Creator claims fees
        uint256 creatorBalBefore = usdg.balanceOf(creator);
        vm.prank(creator);
        uint256 claimed = vault.claimCreatorFees();
        assertEq(claimed, 50_000);
        assertEq(usdg.balanceOf(creator) - creatorBalBefore, 50_000);
        assertEq(vault.claimableCreatorFees(creator), 0);

        _assertVaultAccountingSolvent();
    }

    function test_ModeA_BuySlipsWithEth_LocalMockRouter() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        vm.prank(lp);
        vault.depositLiquidity(50_000e6);

        // 0.01 ETH * $2,500 = $25 USDG (within default $50 cap); fee = $0.10; net = $24.90 => 2,490e18 slips
        vm.deal(buyer, 1 ether);
        vm.prank(buyer);
        uint256 slipsOut = vault.buySlipsWithEth{value: 0.01 ether}(trancheId, 24e6, 1);

        assertEq(slipsOut, 2_490e18);
        assertEq(slipToken.balanceOf(buyer), 2_490e18);
        assertEq(vault.lastBuyTimestamp(trancheId, buyer), uint64(block.timestamp));
        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 8. Staking: Irreversible Bind, 1M/5M/10M Tiers (15%/30%/50%), Day-1 Drip & Yield
    // -------------------------------------------------------------------------

    function test_Staking_BindOneTime_1M_5M_10M_Tiers_AndRealUsdgYield() public {
        (bytes32 trancheId,) = _createDefaultCallTranche();

        vm.prank(owner);
        vault.setMaxSingleBuyUsdg(1_000e6);

        vm.prank(lp);
        vault.depositLiquidity(100_000e6);

        // Accumulate Day-1 fees BEFORE bindStakingToken (totalStaked == 0)
        // Buy $1,000 => fee = $4.00 => $1.00 creator, $3.00 parked in staking
        vm.prank(buyer);
        vault.buySlips(trancheId, 1_000e6, 0);
        assertEq(staking.undistributedRewards(), 3e6);

        // bindStakingToken validations
        vm.prank(owner);
        vm.expectRevert(SlipsStaking.ZeroAddress.selector);
        staking.bindStakingToken(address(0));

        vm.prank(owner);
        vm.expectRevert(SlipsStaking.NotAContract.selector);
        staking.bindStakingToken(makeAddr("eoa"));

        vm.prank(owner);
        vm.expectRevert(SlipsStaking.InvalidStakingToken.selector);
        staking.bindStakingToken(address(usdg));

        // Bind once successfully
        vm.prank(owner);
        staking.bindStakingToken(address(slipsToken));
        assertEq(address(staking.stakingToken()), address(slipsToken));

        // Second bind reverts irreversibly
        vm.prank(owner);
        vm.expectRevert(SlipsStaking.StakingTokenAlreadyBound.selector);
        staking.bindStakingToken(address(nvda));

        // Verify v2 fee discount tiers (1M / 5M / 10M):
        vm.startPrank(buyer);
        slipsToken.approve(address(staking), type(uint256).max);

        // Below Tier 1: 500,000e18 -> 0%
        staking.stake(500_000e18);
        assertEq(staking.getFeeDiscountPct(buyer), 0);
        (, uint256 fee0,,, uint8 d0) = vault.quoteBuySlips(trancheId, 1_000e6, buyer);
        assertEq(d0, 0);
        assertEq(fee0, 4_000_000); // $4.00 full fee

        // Flash-stake protection: 0 seconds elapsed => cannot immediately steal parked Day-1 $3.00
        assertEq(staking.earned(buyer), 0);

        // Tier 1: +500,000e18 = 1,000,000e18 -> 15%
        staking.stake(500_000e18);
        assertEq(staking.getFeeDiscountPct(buyer), 15);
        (, uint256 fee15,,, uint8 d15) = vault.quoteBuySlips(trancheId, 1_000e6, buyer);
        assertEq(d15, 15);
        assertEq(fee15, 3_400_000); // $4.00 * 85% = $3.40

        // Tier 2: +4,000,000e18 = 5,000,000e18 -> 30%
        staking.stake(4_000_000e18);
        assertEq(staking.getFeeDiscountPct(buyer), 30);
        (, uint256 fee30,,, uint8 d30) = vault.quoteBuySlips(trancheId, 1_000e6, buyer);
        assertEq(d30, 30);
        assertEq(fee30, 2_800_000); // $4.00 * 70% = $2.80

        // Tier 3: +5,000,000e18 = 10,000,000e18 -> 50%
        staking.stake(5_000_000e18);
        assertEq(staking.getFeeDiscountPct(buyer), 50);
        (, uint256 fee50,,, uint8 d50) = vault.quoteBuySlips(trancheId, 1_000e6, buyer);
        assertEq(d50, 50);
        assertEq(fee50, 2_000_000); // $4.00 * 50% = $2.00

        // Execute live buy with 50% discount: $2.00 total fee => $0.50 creator, $1.50 live to stakers!
        vault.buySlips(trancheId, 1_000e6, 0);
        vm.stopPrank();

        // Buyer immediately earned the $1.50 live fee (100% of totalStaked)
        assertEq(staking.earned(buyer), 1_500_000);

        // Halfway through 7-day drip, staker1 joins with equal stake (10,000,000e18)
        vm.warp(vm.getBlockTimestamp() + 3.5 days);
        vm.startPrank(staker1);
        slipsToken.approve(address(staking), type(uint256).max);
        staking.stake(10_000_000e18);
        vm.stopPrank();

        // Warp past end of 7-day drip
        vm.warp(vm.getBlockTimestamp() + 4 days);

        // Buyer earned: $1.50 (live) + $1.50 (first half of $3 drip) + $0.75 (half of second half) = $3.75
        // Staker1 earned: $0.75 (half of second half of $3 drip)
        uint256 buyerEarned = staking.earned(buyer);
        uint256 staker1Earned = staking.earned(staker1);
        assertApproxEqAbs(buyerEarned, 3_750_000, 2);
        assertApproxEqAbs(staker1Earned, 750_000, 2);

        uint256 buyerUsdgBefore = usdg.balanceOf(buyer);
        vm.prank(buyer);
        uint256 buyerClaimed = staking.claimYield();
        assertEq(usdg.balanceOf(buyer) - buyerUsdgBefore, buyerClaimed);
        assertEq(buyerClaimed, buyerEarned);

        uint256 staker1UsdgBefore = usdg.balanceOf(staker1);
        vm.prank(staker1);
        uint256 staker1Claimed = staking.claimYield();
        assertEq(usdg.balanceOf(staker1) - staker1UsdgBefore, staker1Claimed);
        assertEq(staker1Claimed, staker1Earned);

        // Zero-lockup unstake
        vm.prank(staker1);
        staking.unstake(10_000_000e18);
        assertEq(staking.stakedBalance(staker1), 0);
        assertEq(slipsToken.balanceOf(staker1), 20_000_000e18);
        assertEq(staking.undistributedRewards(), 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 9. Mode B Writer Mint (Isolated Collateral), Settlement ITM, Exercise & Reclaim
    // -------------------------------------------------------------------------

    function test_ModeB_WriterMint_IsolatedCollateral_SettlementITM_Exercise_Reclaim() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        // Mode A: Buyer buys $50 worth (4,980e18 slips = 4.98 shares)
        vm.prank(buyer);
        uint256 buyerSlips = vault.buySlips(trancheId, 50e6, 0);
        uint256 vaultBackingBeforeWriter = vault.vaultBackingUsdg();

        // Mode B: Writer mints 4 full shares (4,000e18 slips).
        // Collateral = 4 * $50 = $200 USDG + 0.40% fee ($0.80).
        vm.prank(writer);
        uint256 writerSlips = vault.mintSlips(trancheId, 4e18);
        assertEq(writerSlips, 4_000e18);
        assertEq(slipToken.balanceOf(writer), 4_000e18);

        // Verify strict isolation: LP vaultBackingUsdg did NOT change when writer minted!
        assertEq(vault.vaultBackingUsdg(), vaultBackingBeforeWriter);
        assertEq(vault.totalWriterCollateralUsdg(), 200e6);
        assertEq(vault.writerCollateralShares(trancheId, writer), 4e18);

        // Writer transfers 2,000e18 slips to buyer (verifying 0% transfer tax composability)
        vm.prank(writer);
        assertTrue(slipToken.transfer(buyer, 2_000e18));
        assertEq(slipToken.balanceOf(buyer), buyerSlips + 2_000e18);

        // Warp to expiry and settle ITM: spot = $145 -> intrinsic = $145 - $125 = $20/share (< $50 max)
        vm.warp(defaultExpiry);
        vm.prank(keeper);
        vault.settleTranche(trancheId, 145e8);

        SlipsVault.TrancheData memory t = vault.getTranche(trancheId);
        assertTrue(t.settled);
        assertEq(t.payoutPerShareE6, 20e6);
        assertEq(t.vaultReservedUsdg, 0);
        assertEq(vault.totalVaultReservedUsdg(), 0);
        _assertVaultAccountingSolvent();

        // Buyer exercises all slips (4.98 + 2 = 6.98 shares)
        uint256 buyerTotalSlips = slipToken.balanceOf(buyer);
        uint256 buyerUsdgBefore = usdg.balanceOf(buyer);
        vm.prank(buyer);
        uint256 buyerPayout = vault.exercise(trancheId, buyerTotalSlips);
        assertEq(slipToken.balanceOf(buyer), 0);
        uint256 expectedGross = Math.mulDiv(buyerTotalSlips, 20e6, 1_000e18);
        uint256 expectedFee = Math.mulDiv(expectedGross, 40, 10_000);
        assertEq(buyerPayout, expectedGross - expectedFee);
        assertEq(usdg.balanceOf(buyer) - buyerUsdgBefore, buyerPayout);

        // Writer exercises remaining 2,000e18 slips
        vm.prank(writer);
        uint256 writerExPayout = vault.exercise(trancheId, 2_000e18);
        assertEq(writerExPayout, 40e6 - Math.mulDiv(40e6, 40, 10_000));

        // Writer reclaims residual collateral: 4 shares * ($50 - $20) = $120 USDG
        uint256 writerUsdgBefore = usdg.balanceOf(writer);
        vm.prank(writer);
        uint256 reclaimed = vault.reclaimWriterCollateral(trancheId);
        assertEq(reclaimed, 120e6);
        assertEq(usdg.balanceOf(writer) - writerUsdgBefore, 120e6);

        // Reclaiming a second time reverts
        vm.prank(writer);
        vm.expectRevert(SlipsVault.NothingToReclaim.selector);
        vault.reclaimWriterCollateral(trancheId);

        _assertVaultAccountingSolvent();
    }

    function test_SettlementOTM_AndPutMaxPayoutCap() public {
        // Test 1: OTM Call settlement -> LP keeps full premium, writer reclaims 100% collateral
        (bytes32 callId, OptionSlipERC20 callSlip) = _createDefaultCallTranche();
        vm.prank(lp);
        uint256 lpSharesBefore = vault.depositLiquidity(10_000e6);

        vm.prank(buyer);
        vault.buySlips(callId, 50e6, 0);
        vm.prank(writer);
        vault.mintSlips(callId, 2e18);

        vm.warp(defaultExpiry);
        vm.prank(keeper);
        vault.settleTranche(callId, 110e8); // Below $125 strike => OTM

        // Exercise reverts on OTM
        uint256 buyerCallSlips = callSlip.balanceOf(buyer);
        vm.prank(buyer);
        vm.expectRevert(SlipsVault.NothingToExercise.selector);
        vault.exercise(callId, buyerCallSlips);

        // Writer gets 100% ($100) back
        vm.prank(writer);
        assertEq(vault.reclaimWriterCollateral(callId), 100e6);

        // LP gets original $10,000 + $49.80 net premium back
        vm.prank(lp);
        uint256 lpOut = vault.withdrawLiquidity(lpSharesBefore);
        assertEq(lpOut, 10_049_800_000);

        // Test 2: Put deep ITM capped at maxPayoutPerShareE6
        uint64 putExpiry = uint64(vm.getBlockTimestamp() + 30 days);
        vm.prank(owner);
        (bytes32 putId,) = factory.createCanonicalTranche(
            "pNVDA 120P", "pNVDA-120P", address(nvda), false, 120e8, putExpiry, 30e6, 500_000, 120e8
        );

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);
        vm.prank(buyer);
        vault.buySlips(putId, 50e6, 0);

        // Spot crashes to $20 -> intrinsic $100/share, capped at $30/share!
        vm.warp(putExpiry);
        vm.prank(keeper);
        vault.settleTranche(putId, 20e8);
        assertEq(vault.getTranche(putId).payoutPerShareE6, 30e6);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 10. Mode C Early Cash-Out & Stale Quote Protection
    // -------------------------------------------------------------------------

    function test_ModeC_CashOutSlips_AndStaleQuoteRevert() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        vm.prank(lp);
        vault.depositLiquidity(10_000e6);

        // Buyer buys $50 worth -> 4,980e18 slips
        vm.prank(buyer);
        uint256 bought = vault.buySlips(trancheId, 50e6, 0);

        // Writer also mints 5 shares (5,000e18 slips)
        vm.prank(writer);
        uint256 writerSlips = vault.mintSlips(trancheId, 5e18);

        // Warp past 900s cashOutCooldown
        vm.warp(vm.getBlockTimestamp() + 901);

        // Keeper updates mark price up to $0.015/slip (1.5e6 E8)
        bytes32[] memory ids = new bytes32[](1);
        uint256[] memory marks = new uint256[](1);
        uint256[] memory spots = new uint256[](1);
        ids[0] = trancheId;
        marks[0] = 1_500_000;
        spots[0] = 123e8;
        vm.prank(keeper);
        vault.updateQuotes(ids, marks, spots);

        // Buyer quotes and cashes out 100% of vault-sold slips
        (uint256 qOut, uint256 qSpread, uint256 qFee,) = vault.quoteCashOut(trancheId, bought, buyer);
        assertGt(qSpread, 0);
        assertGt(qFee, 0);

        uint256 buyerUsdgBefore = usdg.balanceOf(buyer);
        vm.prank(buyer);
        uint256 out = vault.cashOutSlips(trancheId, bought, qOut);
        assertEq(out, qOut);
        assertEq(usdg.balanceOf(buyer) - buyerUsdgBefore, out);
        assertEq(slipToken.balanceOf(buyer), 0);
        assertEq(vault.getTranche(trancheId).vaultSoldSlips, 0);
        assertEq(vault.getTranche(trancheId).vaultReservedUsdg, 0);

        // Writer cannot cash out writer-minted slips because vaultSoldSlips == 0
        vm.prank(writer);
        vm.expectRevert(SlipsVault.ExceedsVaultSoldSlips.selector);
        vault.cashOutSlips(trancheId, writerSlips, 0);

        // Stale quote test: warp past quoteUpdatedAt + maxQuoteAge + 1
        uint64 updatedAt = vault.getTranche(trancheId).quoteUpdatedAt;
        vm.warp(uint256(updatedAt) + uint256(vault.maxQuoteAge()) + 1);

        vm.prank(buyer);
        vm.expectRevert(SlipsVault.StaleQuote.selector);
        vault.buySlips(trancheId, 50e6, 0);

        // Refresh quote -> buy works again, then make stale again and confirm cashOut reverts StaleQuote
        vm.prank(keeper);
        vault.updateQuotes(ids, marks, spots);

        vm.prank(buyer);
        uint256 bought2 = vault.buySlips(trancheId, 50e6, 0);

        uint64 updatedAt2 = vault.getTranche(trancheId).quoteUpdatedAt;
        vm.warp(uint256(updatedAt2) + uint256(vault.maxQuoteAge()) + 1);

        vm.prank(buyer);
        vm.expectRevert(SlipsVault.StaleQuote.selector);
        vault.cashOutSlips(trancheId, bought2, 0);

        _assertVaultAccountingSolvent();
    }

    // -------------------------------------------------------------------------
    // 11. Factory Validation & OptionSlipERC20 Access Control
    // -------------------------------------------------------------------------

    function test_FactoryValidation_AndOptionSlipAccessControl() public {
        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        // Duplicate tranche reverts
        vm.prank(creator);
        vm.expectRevert(SlipsFactory.TrancheAlreadyExists.selector);
        factory.createTranche("dup", "DUP", address(nvda), true, 125e8, defaultExpiry, 50e6, 1e6, 120e8);

        // Expiry too soon (< 1 hour) reverts
        vm.prank(creator);
        vm.expectRevert(SlipsFactory.InvalidExpiry.selector);
        factory.createTranche(
            "soon", "SOON", address(nvda), true, 125e8, uint64(block.timestamp + 30 minutes), 50e6, 1e6, 120e8
        );

        // Initial mark price >= maxPayoutPerShareE6 * 100 / 1000 ($0.05 = 5e6 E8) reverts
        vm.prank(creator);
        vm.expectRevert(SlipsFactory.InvalidInitialMarkPrice.selector);
        factory.createTranche("overpriced", "OVR", address(nvda), true, 130e8, defaultExpiry, 50e6, 5e6, 120e8);

        // Direct mint / burn on OptionSlipERC20 reverts for non-vault
        vm.prank(buyer);
        vm.expectRevert(OptionSlipERC20.OnlyVault.selector);
        slipToken.mint(buyer, 1e18);

        vm.prank(buyer);
        vm.expectRevert(OptionSlipERC20.OnlyVault.selector);
        slipToken.burnFromVault(buyer, 1e18);

        // Factory view helpers
        assertEq(factory.getTrancheCount(), 1);
        assertEq(factory.getTrancheToken(trancheId), address(slipToken));
        bytes32[] memory allIds = factory.getAllTrancheIds();
        assertEq(allIds.length, 1);
        assertEq(allIds[0], trancheId);
    }

    // -------------------------------------------------------------------------
    // 12. Fuzz Tests: Vault Solvency, maxBuyableUsdg Exactness & Writer Collateral
    // -------------------------------------------------------------------------

    function testFuzz_BuySlips_NeverBreaksVaultSolvency(
        uint256 lpDeposit,
        uint256 buy1,
        uint256 buy2,
        uint256 markPriceE8
    ) public {
        lpDeposit = bound(lpDeposit, 100e6, 500_000e6);
        buy1 = bound(buy1, 1e6, 50e6);
        buy2 = bound(buy2, 1e6, 50e6);
        // maxPayoutPerShareE6 = 12e6 => max slip price = 1_200_000 E8 ($0.012)
        markPriceE8 = bound(markPriceE8, 20_000, 1_140_000);

        vm.prank(owner);
        (bytes32 trancheId,) = factory.createCanonicalTranche(
            "Fuzz Call", "fCALL", address(nvda), true, 142e8, defaultExpiry, 12e6, markPriceE8, 135e8
        );

        vm.prank(lp);
        vault.depositLiquidity(lpDeposit);

        vm.prank(buyer);
        try vault.buySlips(trancheId, buy1, 0) {} catch {}
        _assertVaultAccountingSolvent();

        vm.prank(buyer);
        try vault.buySlips(trancheId, buy2, 0) {} catch {}
        _assertVaultAccountingSolvent();

        // Also settle at worst-case max payout spot ($500) and verify vault never underflows!
        vm.warp(defaultExpiry);
        vm.prank(keeper);
        vault.settleTranche(trancheId, 500e8);
        _assertVaultAccountingSolvent();
    }

    function testFuzz_MaxBuyableUsdg_NeverRevertsOnBuy(
        uint256 lpDeposit,
        uint256 maxPayoutE6,
        uint256 markPriceE8
    ) public {
        lpDeposit = bound(lpDeposit, 10e6, 100_000e6);
        maxPayoutE6 = bound(maxPayoutE6, 5e6, 100e6);
        uint256 maxSlipE8 = (maxPayoutE6 * 100) / 1_000;
        markPriceE8 = bound(markPriceE8, 20_000, (maxSlipE8 * 95) / 100);

        vm.prank(owner);
        (bytes32 trancheId,) = factory.createCanonicalTranche(
            "Fuzz MaxBuy", "fMAX", address(nvda), true, 142e8, defaultExpiry, maxPayoutE6, markPriceE8, 135e8
        );

        vm.prank(lp);
        vault.depositLiquidity(lpDeposit);

        uint256 maxBuy = vault.maxBuyableUsdg(trancheId);
        if (maxBuy > 0) {
            vm.prank(buyer);
            uint256 slips = vault.buySlips(trancheId, maxBuy, 1);
            assertGt(slips, 0);
        }
        _assertVaultAccountingSolvent();
    }

    function testFuzz_WriterCollateralAndSettlement_AlwaysSolvent(
        uint256 shares1,
        uint256 shares2,
        uint256 settlementSpotE8
    ) public {
        shares1 = bound(shares1, 1e12, 50e18);
        shares2 = bound(shares2, 1e12, 50e18);
        settlementSpotE8 = bound(settlementSpotE8, 0, 400e8);

        (bytes32 trancheId, OptionSlipERC20 slipToken) = _createDefaultCallTranche();

        vm.prank(writer);
        uint256 slips1 = vault.mintSlips(trancheId, shares1);

        vm.prank(writer2);
        uint256 slips2 = vault.mintSlips(trancheId, shares2);

        _assertVaultAccountingSolvent();

        vm.warp(defaultExpiry);
        vm.prank(keeper);
        vault.settleTranche(trancheId, settlementSpotE8);
        _assertVaultAccountingSolvent();

        uint256 payoutPerShare = vault.getTranche(trancheId).payoutPerShareE6;
        if (payoutPerShare > 0) {
            if (Math.mulDiv(slips1, payoutPerShare, 1_000e18) > 0) {
                vm.prank(writer);
                vault.exercise(trancheId, slips1);
            }
            if (Math.mulDiv(slips2, payoutPerShare, 1_000e18) > 0) {
                vm.prank(writer2);
                vault.exercise(trancheId, slips2);
            }
        }

        vm.prank(writer);
        vault.reclaimWriterCollateral(trancheId);
        vm.prank(writer2);
        vault.reclaimWriterCollateral(trancheId);

        assertEq(
            slipToken.balanceOf(writer) == 0 || payoutPerShare == 0 || Math.mulDiv(slips1, payoutPerShare, 1_000e18) == 0,
            true
        );
        _assertVaultAccountingSolvent();
    }
}
