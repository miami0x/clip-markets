// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

import {IOptionSlipERC20, ISlipsStaking, ISwapRouter02, IWETH} from "./interfaces/ISlipsInterfaces.sol";

/// @title SlipsVault
/// @notice Core liquidity reserve, pricing engine, Mode A/B/C execution, and fee router for Slips Market
///         on Robinhood Chain (Chain ID 4663).
/// @dev Strictly uses `block.timestamp` (Arbitrum Orbit compatible). Enforces 100% vault solvency on both
///      Calls and Puts via per-share `maxPayoutPerShareE6`, and isolates Mode B writer collateral from LP funds.
contract SlipsVault is Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    uint256 public constant SLIPS_PER_SHARE = 1_000e18;
    uint256 public constant BPS_DENOMINATOR = 10_000;
    uint8 public constant MAX_DISCOUNT_PCT = 50;
    uint16 public constant MAX_PROTOCOL_FEE_BPS = 500; // 5.00% hard cap
    uint16 public constant MAX_CASHOUT_SPREAD_BPS = 1_000; // 10.00% hard cap
    uint16 public constant MIN_TRANCHE_UTILIZATION_BPS = 500; // 5.00% min per-tranche cap
    uint16 public constant MAX_TRANCHE_UTILIZATION_BPS = 10_000; // 100.00% max per-tranche cap
    uint64 public constant MIN_MAX_QUOTE_AGE = 60; // 1 minute minimum
    uint64 public constant MAX_CASHOUT_COOLDOWN = 7 days;

    struct TrancheData {
        bytes32 trancheId;
        address slipToken;
        address underlying;
        address creator;
        string symbol;
        bool isCall;
        uint256 strikeE8;
        uint64 expiry;
        uint256 maxPayoutPerShareE6;
        uint256 markPricePerSlipE8;
        uint256 spotPriceE8;
        uint64 quoteUpdatedAt;
        uint256 vaultSoldSlips;
        uint256 vaultReservedUsdg;
        uint256 writerMintedSlips;
        bool settled;
        uint256 settlementSpotE8;
        uint256 payoutPerShareE6;
        uint256 exercisePoolUsdg;
        bool vaultEnabled;
    }

    IERC20 public immutable usdg;
    address public immutable weth;
    address public immutable swapRouter02;
    ISlipsStaking public immutable staking;

    address public factory;
    address public keeper;

    uint24 public wethUsdgPoolFee = 100; // 0.01% deepest verified WETH/USDG pool on 4663
    uint16 public protocolFeeBps = 40; // 0.40%
    uint16 public creatorFeeShareBps = 2_500; // 25% of protocol fee
    uint16 public cashOutSpreadBps = 400; // 4.00% anti-adverse-selection spread
    uint64 public maxQuoteAge = 3_600; // 1 hour

    // v2 LP Drain & Adverse-Selection Guardrails
    uint16 public maxTrancheUtilizationBps = 3_500; // 35.00% max LP backing per tranche
    uint256 public maxSingleBuyUsdg = 50e6; // $50 USDG max per-tx buy cap
    uint64 public cashOutCooldown = 900; // 15 minutes cooldown after buying before early cash-out
    mapping(bytes32 => mapping(address => uint64)) public lastBuyTimestamp;

    // LP Liquidity Pool Accounting (isolated from writer collateral, exercise pools, and creator fees)
    uint256 public vaultBackingUsdg;
    uint256 public totalVaultReservedUsdg;
    uint256 public totalLpShares;
    mapping(address => uint256) public lpShares;

    // Tranches
    mapping(bytes32 => TrancheData) private _tranches;

    // Mode B Isolated Writer Collateral Accounting
    mapping(bytes32 => mapping(address => uint256)) public writerCollateralShares;
    mapping(bytes32 => uint256) public trancheWriterCollateralUsdg;
    uint256 public totalWriterCollateralUsdg;

    // Exercise Pools & Creator Fees
    uint256 public totalExercisePoolsUsdg;
    mapping(address => uint256) public claimableCreatorFees;
    uint256 public totalUnclaimedCreatorFees;

    // -------------------------------------------------------------------------
    // Events
    // -------------------------------------------------------------------------

    event FactoryUpdated(address indexed oldFactory, address indexed newFactory);
    event KeeperUpdated(address indexed oldKeeper, address indexed newKeeper);
    event SwapPoolFeeUpdated(uint24 oldFee, uint24 newFee);
    event FeeParamsUpdated(uint16 protocolFeeBps, uint16 creatorFeeShareBps, uint16 cashOutSpreadBps);
    event MaxQuoteAgeUpdated(uint64 oldMaxQuoteAge, uint64 newMaxQuoteAge);
    event TrancheVaultEnabledUpdated(bytes32 indexed trancheId, bool enabled);
    event MaxTrancheUtilizationBpsUpdated(uint16 oldBps, uint16 newBps);
    event MaxSingleBuyUsdgUpdated(uint256 oldMax, uint256 newMax);
    event CashOutCooldownUpdated(uint64 oldCooldown, uint64 newCooldown);

    event LiquidityDeposited(address indexed lp, uint256 usdgAmount, uint256 sharesMinted);
    event LiquidityWithdrawn(address indexed lp, uint256 sharesBurned, uint256 usdgOut);

    event TrancheRegistered(
        bytes32 indexed trancheId,
        address indexed slipToken,
        address indexed underlying,
        address creator,
        string symbol,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        bool vaultEnabled
    );
    event QuoteUpdated(bytes32 indexed trancheId, uint256 markPricePerSlipE8, uint256 spotPriceE8, uint64 updatedAt);

    event SlipsPurchased(
        bytes32 indexed trancheId,
        address indexed buyer,
        uint256 usdgIn,
        uint256 feeUsdg,
        uint256 slipsOut,
        uint256 reserveAdded,
        bool paidInEth
    );
    event SlipsMintedByWriter(
        bytes32 indexed trancheId,
        address indexed writer,
        uint256 shareAmountE18,
        uint256 slipsMinted,
        uint256 collateralUsdg,
        uint256 feeUsdg
    );
    event SlipsCashedOut(
        bytes32 indexed trancheId,
        address indexed seller,
        uint256 slipAmount,
        uint256 usdgOut,
        uint256 spreadUsdg,
        uint256 feeUsdg
    );
    event TrancheSettled(
        bytes32 indexed trancheId,
        uint256 settlementSpotE8,
        uint256 payoutPerShareE6,
        uint256 vaultOwedUsdg,
        uint256 writerOwedUsdg
    );
    event SlipsExercised(
        bytes32 indexed trancheId,
        address indexed holder,
        uint256 slipAmount,
        uint256 grossPayoutUsdg,
        uint256 feeUsdg,
        uint256 netPayoutUsdg
    );
    event WriterCollateralReclaimed(bytes32 indexed trancheId, address indexed writer, uint256 usdgReturned);
    event FeesRouted(address indexed creator, uint256 creatorCut, uint256 stakingCut);
    event CreatorFeesClaimed(address indexed creator, uint256 amount);

    // -------------------------------------------------------------------------
    // Errors
    // -------------------------------------------------------------------------

    error ZeroAddress();
    error ZeroAmount();
    error OnlyFactory();
    error OnlyKeeperOrOwner();
    error InvalidPoolFee();
    error InvalidFeeParams();
    error InvalidMaxQuoteAge();
    error InvalidTrancheUtilizationBps();
    error InvalidCashOutCooldown();
    error TrancheAlreadyRegistered();
    error TrancheNotFound();
    error TrancheVaultDisabled();
    error TrancheUtilizationExceeded();
    error OrderExceedsMaxBuy();
    error CashOutCooldownActive();
    error TrancheAlreadySettled();
    error TrancheNotSettled();
    error TrancheExpired();
    error TrancheNotExpired();
    error StaleQuote();
    error InvalidQuote();
    error ArrayLengthMismatch();
    error SlippageExceeded();
    error InsufficientShares();
    error InsufficientAvailableLiquidity();
    error InsufficientVaultSolvency();
    error ExceedsVaultSoldSlips();
    error NothingToExercise();
    error NothingToReclaim();
    error NothingToClaim();

    // -------------------------------------------------------------------------
    // Modifiers
    // -------------------------------------------------------------------------

    modifier onlyFactory() {
        if (msg.sender != factory) revert OnlyFactory();
        _;
    }

    modifier onlyKeeperOrOwner() {
        if (msg.sender != keeper && msg.sender != owner()) revert OnlyKeeperOrOwner();
        _;
    }

    constructor(
        address usdg_,
        address weth_,
        address swapRouter02_,
        address staking_,
        address keeper_,
        address initialOwner_
    ) Ownable(initialOwner_) {
        if (
            usdg_ == address(0) || weth_ == address(0) || swapRouter02_ == address(0) || staking_ == address(0)
                || keeper_ == address(0) || initialOwner_ == address(0)
        ) {
            revert ZeroAddress();
        }

        usdg = IERC20(usdg_);
        weth = weth_;
        swapRouter02 = swapRouter02_;
        staking = ISlipsStaking(staking_);
        keeper = keeper_;
    }

    // -------------------------------------------------------------------------
    // Admin Configuration
    // -------------------------------------------------------------------------

    function setFactory(address newFactory) external onlyOwner {
        if (newFactory == address(0)) revert ZeroAddress();
        address oldFactory = factory;
        factory = newFactory;
        emit FactoryUpdated(oldFactory, newFactory);
    }

    function setKeeper(address newKeeper) external onlyOwner {
        if (newKeeper == address(0)) revert ZeroAddress();
        address oldKeeper = keeper;
        keeper = newKeeper;
        emit KeeperUpdated(oldKeeper, newKeeper);
    }

    function setSwapPoolFee(uint24 newPoolFee) external onlyOwner {
        if (newPoolFee != 100 && newPoolFee != 500 && newPoolFee != 3_000 && newPoolFee != 10_000) {
            revert InvalidPoolFee();
        }
        uint24 oldFee = wethUsdgPoolFee;
        wethUsdgPoolFee = newPoolFee;
        emit SwapPoolFeeUpdated(oldFee, newPoolFee);
    }

    function setFeeParams(uint16 protocolFeeBps_, uint16 creatorFeeShareBps_, uint16 cashOutSpreadBps_)
        external
        onlyOwner
    {
        if (
            protocolFeeBps_ > MAX_PROTOCOL_FEE_BPS || creatorFeeShareBps_ > BPS_DENOMINATOR
                || cashOutSpreadBps_ > MAX_CASHOUT_SPREAD_BPS
        ) {
            revert InvalidFeeParams();
        }
        protocolFeeBps = protocolFeeBps_;
        creatorFeeShareBps = creatorFeeShareBps_;
        cashOutSpreadBps = cashOutSpreadBps_;
        emit FeeParamsUpdated(protocolFeeBps_, creatorFeeShareBps_, cashOutSpreadBps_);
    }

    function setMaxQuoteAge(uint64 newMaxQuoteAge) external onlyOwner {
        if (newMaxQuoteAge < MIN_MAX_QUOTE_AGE) revert InvalidMaxQuoteAge();
        uint64 oldAge = maxQuoteAge;
        maxQuoteAge = newMaxQuoteAge;
        emit MaxQuoteAgeUpdated(oldAge, newMaxQuoteAge);
    }

    function setTrancheVaultEnabled(bytes32 trancheId, bool enabled) external onlyOwner {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        t.vaultEnabled = enabled;
        emit TrancheVaultEnabledUpdated(trancheId, enabled);
    }

    function setMaxTrancheUtilizationBps(uint16 newBps) external onlyOwner {
        if (newBps < MIN_TRANCHE_UTILIZATION_BPS || newBps > MAX_TRANCHE_UTILIZATION_BPS) {
            revert InvalidTrancheUtilizationBps();
        }
        uint16 oldBps = maxTrancheUtilizationBps;
        maxTrancheUtilizationBps = newBps;
        emit MaxTrancheUtilizationBpsUpdated(oldBps, newBps);
    }

    function setMaxSingleBuyUsdg(uint256 newMaxSingleBuyUsdg) external onlyOwner {
        if (newMaxSingleBuyUsdg == 0) revert ZeroAmount();
        uint256 oldMax = maxSingleBuyUsdg;
        maxSingleBuyUsdg = newMaxSingleBuyUsdg;
        emit MaxSingleBuyUsdgUpdated(oldMax, newMaxSingleBuyUsdg);
    }

    function setCashOutCooldown(uint64 newCooldown) external onlyOwner {
        if (newCooldown > MAX_CASHOUT_COOLDOWN) revert InvalidCashOutCooldown();
        uint64 oldCooldown = cashOutCooldown;
        cashOutCooldown = newCooldown;
        emit CashOutCooldownUpdated(oldCooldown, newCooldown);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // -------------------------------------------------------------------------
    // Factory Registration & Keeper Quotes
    // -------------------------------------------------------------------------

    function registerTranche(
        bytes32 trancheId,
        address slipToken,
        address underlying,
        address creator,
        string calldata symbol,
        bool isCall,
        uint256 strikeE8,
        uint64 expiry,
        uint256 maxPayoutPerShareE6,
        uint256 initialMarkPriceE8,
        uint256 initialSpotE8,
        bool vaultEnabled
    ) external onlyFactory {
        if (_tranches[trancheId].slipToken != address(0)) revert TrancheAlreadyRegistered();
        if (slipToken == address(0) || underlying == address(0) || creator == address(0)) revert ZeroAddress();

        uint64 nowTs = block.timestamp.toUint64();
        _tranches[trancheId] = TrancheData({
            trancheId: trancheId,
            slipToken: slipToken,
            underlying: underlying,
            creator: creator,
            symbol: symbol,
            isCall: isCall,
            strikeE8: strikeE8,
            expiry: expiry,
            maxPayoutPerShareE6: maxPayoutPerShareE6,
            markPricePerSlipE8: initialMarkPriceE8,
            spotPriceE8: initialSpotE8,
            quoteUpdatedAt: nowTs,
            vaultSoldSlips: 0,
            vaultReservedUsdg: 0,
            writerMintedSlips: 0,
            settled: false,
            settlementSpotE8: 0,
            payoutPerShareE6: 0,
            exercisePoolUsdg: 0,
            vaultEnabled: vaultEnabled
        });

        emit TrancheRegistered(
            trancheId,
            slipToken,
            underlying,
            creator,
            symbol,
            isCall,
            strikeE8,
            expiry,
            maxPayoutPerShareE6,
            vaultEnabled
        );
        emit QuoteUpdated(trancheId, initialMarkPriceE8, initialSpotE8, nowTs);
    }

    function updateQuotes(
        bytes32[] calldata ids,
        uint256[] calldata markPricesE8,
        uint256[] calldata spotsE8
    ) external onlyKeeperOrOwner {
        uint256 len = ids.length;
        if (len != markPricesE8.length || len != spotsE8.length) revert ArrayLengthMismatch();

        uint64 nowTs = block.timestamp.toUint64();
        for (uint256 i = 0; i < len; i++) {
            TrancheData storage t = _tranches[ids[i]];
            if (t.slipToken == address(0)) revert TrancheNotFound();
            if (t.settled) revert TrancheAlreadySettled();

            uint256 maxSlipPriceE8 = (t.maxPayoutPerShareE6 * 100) / 1_000;
            uint256 mark = markPricesE8[i];
            uint256 spot = spotsE8[i];
            if (mark == 0 || mark > maxSlipPriceE8 || spot == 0) revert InvalidQuote();

            t.markPricePerSlipE8 = mark;
            t.spotPriceE8 = spot;
            t.quoteUpdatedAt = nowTs;

            emit QuoteUpdated(ids[i], mark, spot, nowTs);
        }
    }

    // -------------------------------------------------------------------------
    // LP Liquidity (ERC-4626-style shares over vaultBackingUsdg)
    // -------------------------------------------------------------------------

    function depositLiquidity(uint256 usdgAmount) external nonReentrant whenNotPaused returns (uint256 shares) {
        if (usdgAmount == 0) revert ZeroAmount();

        if (totalLpShares == 0) {
            shares = Math.mulDiv(usdgAmount, 1, vaultBackingUsdg == 0 ? 1 : vaultBackingUsdg + 1);
            if (vaultBackingUsdg == 0) {
                shares = usdgAmount;
            }
        } else {
            shares = Math.mulDiv(usdgAmount, totalLpShares + 1, vaultBackingUsdg + 1);
        }
        if (shares == 0) revert ZeroAmount();

        usdg.safeTransferFrom(msg.sender, address(this), usdgAmount);
        vaultBackingUsdg += usdgAmount;
        totalLpShares += shares;
        lpShares[msg.sender] += shares;

        emit LiquidityDeposited(msg.sender, usdgAmount, shares);
    }

    /// @notice Withdraws LP USDG liquidity up to `availableLiquidity()`. Enabled even when paused.
    function withdrawLiquidity(uint256 shares) external nonReentrant returns (uint256 usdgOut) {
        if (shares == 0) revert ZeroAmount();
        if (lpShares[msg.sender] < shares) revert InsufficientShares();

        usdgOut = Math.mulDiv(shares, vaultBackingUsdg, totalLpShares);
        if (usdgOut == 0) revert ZeroAmount();
        if (usdgOut > availableLiquidity()) revert InsufficientAvailableLiquidity();

        lpShares[msg.sender] -= shares;
        totalLpShares -= shares;
        vaultBackingUsdg -= usdgOut;

        usdg.safeTransfer(msg.sender, usdgOut);
        emit LiquidityWithdrawn(msg.sender, shares, usdgOut);
    }

    // -------------------------------------------------------------------------
    // Mode A — 1-Click Retail Buy (USDG or Native ETH via SwapRouter02)
    // -------------------------------------------------------------------------

    function buySlips(bytes32 trancheId, uint256 usdgAmount, uint256 minSlipsOut)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 slipsOut)
    {
        if (usdgAmount == 0) revert ZeroAmount();
        if (usdgAmount > maxSingleBuyUsdg) revert OrderExceedsMaxBuy();
        usdg.safeTransferFrom(msg.sender, address(this), usdgAmount);
        slipsOut = _executeBuy(trancheId, msg.sender, usdgAmount, minSlipsOut, false);
    }

    function buySlipsWithEth(bytes32 trancheId, uint256 minUsdgOut, uint256 minSlipsOut)
        external
        payable
        nonReentrant
        whenNotPaused
        returns (uint256 slipsOut)
    {
        if (msg.value == 0) revert ZeroAmount();

        // Validate tranche state before paying swap gas.
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (!t.vaultEnabled) revert TrancheVaultDisabled();
        if (t.settled) revert TrancheAlreadySettled();
        if (block.timestamp >= t.expiry) revert TrancheExpired();
        if (block.timestamp - t.quoteUpdatedAt > maxQuoteAge) revert StaleQuote();

        // Wrap native ETH into WETH and swap WETH -> USDG on Robinhood Chain SwapRouter02.
        IWETH(weth).deposit{value: msg.value}();
        IERC20(weth).forceApprove(swapRouter02, msg.value);

        uint256 usdgBefore = usdg.balanceOf(address(this));
        uint256 routerAmountOut = ISwapRouter02(swapRouter02).exactInputSingle(
            ISwapRouter02.ExactInputSingleParams({
                tokenIn: weth,
                tokenOut: address(usdg),
                fee: wethUsdgPoolFee,
                recipient: address(this),
                amountIn: msg.value,
                amountOutMinimum: minUsdgOut,
                sqrtPriceLimitX96: 0
            })
        );
        uint256 usdgReceived = usdg.balanceOf(address(this)) - usdgBefore;
        if (routerAmountOut < minUsdgOut || usdgReceived < minUsdgOut || usdgReceived == 0) {
            revert SlippageExceeded();
        }
        if (usdgReceived > maxSingleBuyUsdg) revert OrderExceedsMaxBuy();

        slipsOut = _executeBuy(trancheId, msg.sender, usdgReceived, minSlipsOut, true);
    }

    // -------------------------------------------------------------------------
    // Mode B — Writer Mint (100% Isolated Collateral)
    // -------------------------------------------------------------------------

    function mintSlips(bytes32 trancheId, uint256 shareAmountE18)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 slipsMinted)
    {
        if (shareAmountE18 == 0) revert ZeroAmount();

        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (t.settled) revert TrancheAlreadySettled();
        if (block.timestamp >= t.expiry) revert TrancheExpired();

        slipsMinted = shareAmountE18 * 1_000;
        uint256 collateral = Math.mulDiv(shareAmountE18, t.maxPayoutPerShareE6, 1e18, Math.Rounding.Ceil);

        uint256 fee = _computeDiscountedFee(collateral, msg.sender);
        usdg.safeTransferFrom(msg.sender, address(this), collateral + fee);

        // Writer collateral is strictly isolated from LP vaultBackingUsdg.
        writerCollateralShares[trancheId][msg.sender] += shareAmountE18;
        trancheWriterCollateralUsdg[trancheId] += collateral;
        totalWriterCollateralUsdg += collateral;
        t.writerMintedSlips += slipsMinted;

        emit SlipsMintedByWriter(trancheId, msg.sender, shareAmountE18, slipsMinted, collateral, fee);

        _routeFee(t.creator, fee);
        IOptionSlipERC20(t.slipToken).mint(msg.sender, slipsMinted);
    }

    // -------------------------------------------------------------------------
    // Mode C — Early Cash-Out, Settlement, Exercise & Writer Reclaim
    // -------------------------------------------------------------------------

    function cashOutSlips(bytes32 trancheId, uint256 slipAmount, uint256 minUsdgOut)
        external
        nonReentrant
        whenNotPaused
        returns (uint256 usdgOut)
    {
        if (slipAmount == 0) revert ZeroAmount();

        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (!t.vaultEnabled) revert TrancheVaultDisabled();
        if (t.settled) revert TrancheAlreadySettled();
        if (block.timestamp >= t.expiry) revert TrancheExpired();
        if (block.timestamp - t.quoteUpdatedAt > maxQuoteAge) revert StaleQuote();
        if (block.timestamp < uint256(lastBuyTimestamp[trancheId][msg.sender]) + uint256(cashOutCooldown)) {
            revert CashOutCooldownActive();
        }
        if (slipAmount > t.vaultSoldSlips) revert ExceedsVaultSoldSlips();

        uint256 grossUsdg = Math.mulDiv(slipAmount, t.markPricePerSlipE8, 1e20);
        uint256 spreadUsdg = Math.mulDiv(grossUsdg, cashOutSpreadBps, BPS_DENOMINATOR, Math.Rounding.Ceil);
        uint256 afterSpread = grossUsdg > spreadUsdg ? grossUsdg - spreadUsdg : 0;

        uint256 fee = _computeDiscountedFee(afterSpread, msg.sender);
        usdgOut = afterSpread - fee;
        if (usdgOut == 0 || usdgOut < minUsdgOut) revert SlippageExceeded();

        // Update vault sold slips and release exact excess reserve without introducing rounding drift.
        uint256 newSoldSlips = t.vaultSoldSlips - slipAmount;
        t.vaultSoldSlips = newSoldSlips;

        uint256 newRequiredReserve =
            Math.mulDiv(newSoldSlips, t.maxPayoutPerShareE6, SLIPS_PER_SHARE, Math.Rounding.Ceil);
        if (t.vaultReservedUsdg > newRequiredReserve) {
            uint256 release = t.vaultReservedUsdg - newRequiredReserve;
            t.vaultReservedUsdg = newRequiredReserve;
            totalVaultReservedUsdg -= release;
        }

        // Enforce strict post-cashout vault solvency.
        if (vaultBackingUsdg < afterSpread || vaultBackingUsdg - afterSpread < totalVaultReservedUsdg) {
            revert InsufficientVaultSolvency();
        }
        vaultBackingUsdg -= afterSpread;

        emit SlipsCashedOut(trancheId, msg.sender, slipAmount, usdgOut, spreadUsdg, fee);

        IOptionSlipERC20(t.slipToken).burnFromVault(msg.sender, slipAmount);
        _routeFee(t.creator, fee);
        usdg.safeTransfer(msg.sender, usdgOut);
    }

    function settleTranche(bytes32 trancheId, uint256 settlementSpotE8) external nonReentrant onlyKeeperOrOwner {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (t.settled) revert TrancheAlreadySettled();
        if (block.timestamp < t.expiry) revert TrancheNotExpired();

        uint256 intrinsicE8 = t.isCall
            ? (settlementSpotE8 > t.strikeE8 ? settlementSpotE8 - t.strikeE8 : 0)
            : (t.strikeE8 > settlementSpotE8 ? t.strikeE8 - settlementSpotE8 : 0);

        uint256 payoutPerShareE6 = Math.min(intrinsicE8 / 100, t.maxPayoutPerShareE6);

        t.settled = true;
        t.settlementSpotE8 = settlementSpotE8;
        t.payoutPerShareE6 = payoutPerShareE6;

        // Move vault's exact owed payout from vaultBackingUsdg to exercisePoolUsdg & release all reserves.
        uint256 vaultOwed = Math.mulDiv(t.vaultSoldSlips, payoutPerShareE6, SLIPS_PER_SHARE, Math.Rounding.Ceil);
        uint256 oldReserved = t.vaultReservedUsdg;
        t.vaultReservedUsdg = 0;
        totalVaultReservedUsdg -= oldReserved;
        vaultBackingUsdg -= vaultOwed;

        // Move writers' exact owed payout from isolated writer collateral into exercisePoolUsdg.
        uint256 writerOwed = Math.mulDiv(t.writerMintedSlips, payoutPerShareE6, SLIPS_PER_SHARE, Math.Rounding.Ceil);
        trancheWriterCollateralUsdg[trancheId] -= writerOwed;
        totalWriterCollateralUsdg -= writerOwed;

        uint256 totalOwed = vaultOwed + writerOwed;
        t.exercisePoolUsdg = totalOwed;
        totalExercisePoolsUsdg += totalOwed;

        emit TrancheSettled(trancheId, settlementSpotE8, payoutPerShareE6, vaultOwed, writerOwed);
    }

    function exercise(bytes32 trancheId, uint256 slipAmount) external nonReentrant returns (uint256 usdgPayout) {
        if (slipAmount == 0) revert ZeroAmount();

        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (!t.settled) revert TrancheNotSettled();

        uint256 grossPayout = Math.mulDiv(slipAmount, t.payoutPerShareE6, SLIPS_PER_SHARE);
        if (grossPayout == 0) revert NothingToExercise();

        uint256 fee = _computeDiscountedFee(grossPayout, msg.sender);
        usdgPayout = grossPayout - fee;

        t.exercisePoolUsdg -= grossPayout;
        totalExercisePoolsUsdg -= grossPayout;

        emit SlipsExercised(trancheId, msg.sender, slipAmount, grossPayout, fee, usdgPayout);

        IOptionSlipERC20(t.slipToken).burnFromVault(msg.sender, slipAmount);
        _routeFee(t.creator, fee);
        usdg.safeTransfer(msg.sender, usdgPayout);
    }

    function reclaimWriterCollateral(bytes32 trancheId) external nonReentrant returns (uint256 usdgReturned) {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (!t.settled) revert TrancheNotSettled();

        uint256 shares = writerCollateralShares[trancheId][msg.sender];
        if (shares == 0) revert NothingToReclaim();

        writerCollateralShares[trancheId][msg.sender] = 0;

        uint256 residualPerShareE6 = t.maxPayoutPerShareE6 - t.payoutPerShareE6;
        usdgReturned = Math.mulDiv(shares, residualPerShareE6, 1e18);

        if (usdgReturned > 0) {
            trancheWriterCollateralUsdg[trancheId] -= usdgReturned;
            totalWriterCollateralUsdg -= usdgReturned;
            usdg.safeTransfer(msg.sender, usdgReturned);
        }

        emit WriterCollateralReclaimed(trancheId, msg.sender, usdgReturned);
    }

    function claimCreatorFees() external nonReentrant returns (uint256 amount) {
        amount = claimableCreatorFees[msg.sender];
        if (amount == 0) revert NothingToClaim();

        claimableCreatorFees[msg.sender] = 0;
        totalUnclaimedCreatorFees -= amount;

        usdg.safeTransfer(msg.sender, amount);
        emit CreatorFeesClaimed(msg.sender, amount);
    }

    // -------------------------------------------------------------------------
    // Frontend View Helpers
    // -------------------------------------------------------------------------

    function getTranche(bytes32 trancheId) external view returns (TrancheData memory) {
        return _tranches[trancheId];
    }

    function availableLiquidity() public view returns (uint256) {
        return vaultBackingUsdg > totalVaultReservedUsdg ? vaultBackingUsdg - totalVaultReservedUsdg : 0;
    }

    function totalVaultUsdg() external view returns (uint256) {
        return vaultBackingUsdg;
    }

    /// @notice Returns the conservative maximum USDG order size currently buyable on `trancheId`
    ///         respecting vault isolation, free LP solvency, per-tranche utilization cap, and `maxSingleBuyUsdg`.
    function maxBuyableUsdg(bytes32 trancheId) external view returns (uint256) {
        if (paused()) return 0;

        TrancheData storage t = _tranches[trancheId];
        if (
            t.slipToken == address(0) || !t.vaultEnabled || t.settled || block.timestamp >= t.expiry
                || t.quoteUpdatedAt > block.timestamp || block.timestamp - t.quoteUpdatedAt > maxQuoteAge
                || t.markPricePerSlipE8 == 0 || vaultBackingUsdg == 0
        ) {
            return 0;
        }

        uint256 freeVault = vaultBackingUsdg > totalVaultReservedUsdg ? vaultBackingUsdg - totalVaultReservedUsdg : 0;
        uint256 trancheCap = Math.mulDiv(vaultBackingUsdg, maxTrancheUtilizationBps, BPS_DENOMINATOR);
        uint256 freeTranche = trancheCap > t.vaultReservedUsdg ? trancheCap - t.vaultReservedUsdg : 0;
        uint256 usableReserve = Math.min(freeVault, freeTranche);
        if (usableReserve == 0) return 0;

        uint256 rawUsdg = Math.mulDiv(usableReserve, t.markPricePerSlipE8 * 10, t.maxPayoutPerShareE6);
        uint256 safeUsdg = Math.mulDiv(rawUsdg, 9_950, BPS_DENOMINATOR);
        return safeUsdg > maxSingleBuyUsdg ? maxSingleBuyUsdg : safeUsdg;
    }

    function quoteBuySlips(bytes32 trancheId, uint256 usdgAmount, address buyer)
        external
        view
        returns (
            uint256 slipsOut,
            uint256 feeUsdg,
            uint256 netUsdg,
            uint256 reserveNeeded,
            uint8 discountPct
        )
    {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();

        discountPct = _getDiscountPct(buyer);
        uint256 baseFee = Math.mulDiv(usdgAmount, protocolFeeBps, BPS_DENOMINATOR);
        feeUsdg = baseFee - Math.mulDiv(baseFee, discountPct, 100);
        netUsdg = usdgAmount - feeUsdg;
        slipsOut = Math.mulDiv(netUsdg, 1e20, t.markPricePerSlipE8);
        reserveNeeded = Math.mulDiv(slipsOut, t.maxPayoutPerShareE6, SLIPS_PER_SHARE, Math.Rounding.Ceil);
    }

    function quoteCashOut(bytes32 trancheId, uint256 slipAmount, address seller)
        external
        view
        returns (uint256 usdgOut, uint256 spreadUsdg, uint256 feeUsdg, uint8 discountPct)
    {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();

        uint256 grossUsdg = Math.mulDiv(slipAmount, t.markPricePerSlipE8, 1e20);
        spreadUsdg = Math.mulDiv(grossUsdg, cashOutSpreadBps, BPS_DENOMINATOR, Math.Rounding.Ceil);
        uint256 afterSpread = grossUsdg > spreadUsdg ? grossUsdg - spreadUsdg : 0;

        discountPct = _getDiscountPct(seller);
        uint256 baseFee = Math.mulDiv(afterSpread, protocolFeeBps, BPS_DENOMINATOR);
        feeUsdg = baseFee - Math.mulDiv(baseFee, discountPct, 100);
        usdgOut = afterSpread - feeUsdg;
    }

    // -------------------------------------------------------------------------
    // Internal Helpers
    // -------------------------------------------------------------------------

    function _executeBuy(
        bytes32 trancheId,
        address buyer,
        uint256 usdgAmount,
        uint256 minSlipsOut,
        bool paidInEth
    ) internal returns (uint256 slipsOut) {
        TrancheData storage t = _tranches[trancheId];
        if (t.slipToken == address(0)) revert TrancheNotFound();
        if (!t.vaultEnabled) revert TrancheVaultDisabled();
        if (t.settled) revert TrancheAlreadySettled();
        if (block.timestamp >= t.expiry) revert TrancheExpired();
        if (block.timestamp - t.quoteUpdatedAt > maxQuoteAge) revert StaleQuote();
        if (usdgAmount > maxSingleBuyUsdg) revert OrderExceedsMaxBuy();

        uint256 fee = _computeDiscountedFee(usdgAmount, buyer);
        uint256 netUsdg = usdgAmount - fee;

        slipsOut = Math.mulDiv(netUsdg, 1e20, t.markPricePerSlipE8);
        if (slipsOut == 0 || slipsOut < minSlipsOut) revert SlippageExceeded();

        uint256 reserveNeeded = Math.mulDiv(slipsOut, t.maxPayoutPerShareE6, SLIPS_PER_SHARE, Math.Rounding.Ceil);

        vaultBackingUsdg += netUsdg;
        if (totalVaultReservedUsdg + reserveNeeded > vaultBackingUsdg) revert InsufficientVaultSolvency();

        uint256 trancheCapUsdg = Math.mulDiv(vaultBackingUsdg, maxTrancheUtilizationBps, BPS_DENOMINATOR);
        if (t.vaultReservedUsdg + reserveNeeded > trancheCapUsdg) revert TrancheUtilizationExceeded();

        t.vaultReservedUsdg += reserveNeeded;
        totalVaultReservedUsdg += reserveNeeded;
        t.vaultSoldSlips += slipsOut;
        lastBuyTimestamp[trancheId][buyer] = block.timestamp.toUint64();

        // Protected by nonReentrant on all public entry points (buySlips / buySlipsWithEth).
        // forge-lint: disable-next-line(reentrancy-events)
        emit SlipsPurchased(trancheId, buyer, usdgAmount, fee, slipsOut, reserveNeeded, paidInEth);

        _routeFee(t.creator, fee);
        IOptionSlipERC20(t.slipToken).mint(buyer, slipsOut);
    }

    function _getDiscountPct(address user) internal view returns (uint8 discountPct) {
        if (user == address(0)) return 0;
        discountPct = staking.getFeeDiscountPct(user);
        if (discountPct > MAX_DISCOUNT_PCT) {
            discountPct = MAX_DISCOUNT_PCT;
        }
    }

    function _computeDiscountedFee(uint256 amount, address user) internal view returns (uint256) {
        uint256 baseFee = Math.mulDiv(amount, protocolFeeBps, BPS_DENOMINATOR);
        uint8 discountPct = _getDiscountPct(user);
        return baseFee - Math.mulDiv(baseFee, discountPct, 100);
    }

    function _routeFee(address creator, uint256 fee) internal {
        if (fee == 0) return;

        uint256 creatorCut = Math.mulDiv(fee, creatorFeeShareBps, BPS_DENOMINATOR);
        uint256 stakingCut = fee - creatorCut;

        if (creatorCut > 0) {
            claimableCreatorFees[creator] += creatorCut;
            totalUnclaimedCreatorFees += creatorCut;
        }

        // Protected by nonReentrant on all callers; staking.notifyReward is called immediately after.
        // forge-lint: disable-next-line(reentrancy-events)
        emit FeesRouted(creator, creatorCut, stakingCut);

        if (stakingCut > 0) {
            usdg.forceApprove(address(staking), stakingCut);
            staking.notifyReward(stakingCut);
        }
    }
}
