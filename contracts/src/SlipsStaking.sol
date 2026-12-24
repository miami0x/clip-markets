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

/// @title SlipsStaking
/// @notice Streams real USDG (6-decimal) protocol fees to stakers via an O(1) 1e36-scaled accumulator
///         and provides configurable staking fee-discount tiers (capped at 50%).
/// @dev Day-1 safe: fees arriving while `totalStaked == 0` (including before `bindStakingToken`)
///      park in `undistributedRewards` and drip smoothly over `dripDuration` once `totalStaked > 0`,
///      eliminating flash-stake theft and dust-wei reward trapping.
contract SlipsStaking is Ownable2Step, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;

    uint256 public constant PRECISION = 1e36;
    uint8 public constant MAX_DISCOUNT_PCT = 50;
    uint64 public constant MIN_DRIP_DURATION = 1 hours;
    uint64 public constant MAX_DRIP_DURATION = 30 days;

    struct DiscountTier {
        uint256 minStake;
        uint8 discountPct;
    }

    IERC20 public immutable usdg;
    IERC20 public stakingToken;
    address public vault;

    uint256 public totalStaked;
    mapping(address => uint256) public stakedBalance;

    uint256 public rewardPerTokenStored;
    mapping(address => uint256) public userRewardPerTokenPaid;
    mapping(address => uint256) public rewards;

    uint256 public undistributedRewards;
    uint256 public totalFeesDistributed;

    uint64 public dripDuration = 7 days;
    uint64 public dripLastUpdate;
    uint64 public dripEnd;

    DiscountTier[] private _discountTiers;

    event VaultUpdated(address indexed oldVault, address indexed newVault);
    event StakingTokenBound(address indexed token);
    event RewardNotified(address indexed caller, uint256 amount, bool parked);
    event Staked(address indexed user, uint256 amount);
    event Unstaked(address indexed user, uint256 amount);
    event YieldClaimed(address indexed user, uint256 amount);
    event DiscountTiersUpdated(uint256 count);
    event DripDurationUpdated(uint64 oldDuration, uint64 newDuration);

    error ZeroAddress();
    error ZeroAmount();
    error OnlyVaultOrOwner();
    error StakingTokenAlreadyBound();
    error StakingTokenNotBound();
    error NotAContract();
    error InvalidStakingToken();
    error InsufficientStakedBalance();
    error InvalidDiscountTiers();
    error InvalidDripDuration();

    modifier onlyVaultOrOwner() {
        if (msg.sender != vault && msg.sender != owner()) revert OnlyVaultOrOwner();
        _;
    }

    constructor(address usdg_, address initialOwner_) Ownable(initialOwner_) {
        if (usdg_ == address(0) || initialOwner_ == address(0)) revert ZeroAddress();
        usdg = IERC20(usdg_);

        // Default discount tiers (capped at 50% max).
        _discountTiers.push(DiscountTier({minStake: 1_000_000e18, discountPct: 15}));
        _discountTiers.push(DiscountTier({minStake: 5_000_000e18, discountPct: 30}));
        _discountTiers.push(DiscountTier({minStake: 10_000_000e18, discountPct: 50}));
    }

    // -------------------------------------------------------------------------
    // Admin Configuration
    // -------------------------------------------------------------------------

    function setVault(address newVault) external onlyOwner {
        if (newVault == address(0)) revert ZeroAddress();
        address oldVault = vault;
        vault = newVault;
        emit VaultUpdated(oldVault, newVault);
    }

    /// @notice One-time irreversible binding of the staking ERC20 token.
    function bindStakingToken(address token) external onlyOwner {
        if (address(stakingToken) != address(0)) revert StakingTokenAlreadyBound();
        if (token == address(0)) revert ZeroAddress();
        if (token == address(usdg)) revert InvalidStakingToken();
        if (token.code.length == 0) revert NotAContract();

        stakingToken = IERC20(token);
        emit StakingTokenBound(token);
    }

    function setDiscountTiers(uint256[] calldata minStakes, uint8[] calldata discountPcts) external onlyOwner {
        uint256 len = minStakes.length;
        if (len != discountPcts.length) revert InvalidDiscountTiers();

        delete _discountTiers;
        uint256 prevStake = 0;
        uint8 prevDiscount = 0;

        for (uint256 i = 0; i < len; i++) {
            uint256 minStake = minStakes[i];
            uint8 pct = discountPcts[i];
            if (minStake == 0 || minStake <= prevStake) revert InvalidDiscountTiers();
            if (pct == 0 || pct > MAX_DISCOUNT_PCT || pct < prevDiscount) revert InvalidDiscountTiers();

            _discountTiers.push(DiscountTier({minStake: minStake, discountPct: pct}));
            prevStake = minStake;
            prevDiscount = pct;
        }

        emit DiscountTiersUpdated(len);
    }

    function setDripDuration(uint64 newDuration) external onlyOwner {
        if (newDuration < MIN_DRIP_DURATION || newDuration > MAX_DRIP_DURATION) {
            revert InvalidDripDuration();
        }
        _syncDrip();
        uint64 oldDuration = dripDuration;
        dripDuration = newDuration;
        emit DripDurationUpdated(oldDuration, newDuration);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    // -------------------------------------------------------------------------
    // Fee Distribution
    // -------------------------------------------------------------------------

    /// @notice Pulls `amount` USDG from caller and streams it to stakers.
    ///         If `totalStaked == 0` (including pre-bind Day-1), parks in `undistributedRewards` without reverting.
    function notifyReward(uint256 amount) external nonReentrant onlyVaultOrOwner {
        if (amount == 0) revert ZeroAmount();

        usdg.safeTransferFrom(msg.sender, address(this), amount);
        totalFeesDistributed += amount;

        if (totalStaked == 0) {
            undistributedRewards += amount;
            emit RewardNotified(msg.sender, amount, true);
            return;
        }

        _syncDrip();

        uint256 delta = Math.mulDiv(amount, PRECISION, totalStaked);
        if (delta == 0) {
            // Protect against sub-1-wei truncation on extreme totalStaked by parking into undistributed.
            undistributedRewards += amount;
            if (dripEnd == 0) {
                uint64 nowTs = block.timestamp.toUint64();
                dripLastUpdate = nowTs;
                dripEnd = nowTs + dripDuration;
            }
            emit RewardNotified(msg.sender, amount, true);
            return;
        }

        rewardPerTokenStored += delta;
        emit RewardNotified(msg.sender, amount, false);
    }

    // -------------------------------------------------------------------------
    // Staking & Claiming
    // -------------------------------------------------------------------------

    function stake(uint256 amount) external nonReentrant whenNotPaused {
        if (address(stakingToken) == address(0)) revert StakingTokenNotBound();
        if (amount == 0) revert ZeroAmount();

        _updateReward(msg.sender);

        uint256 prevTotalStaked = totalStaked;
        stakingToken.safeTransferFrom(msg.sender, address(this), amount);

        totalStaked = prevTotalStaked + amount;
        stakedBalance[msg.sender] += amount;

        // When totalStaked transitions 0 -> >0 and parked rewards exist, start the linear drip window.
        if (prevTotalStaked == 0 && undistributedRewards > 0 && dripEnd == 0) {
            uint64 nowTs = block.timestamp.toUint64();
            dripLastUpdate = nowTs;
            dripEnd = nowTs + dripDuration;
        }

        emit Staked(msg.sender, amount);
    }

    /// @notice Zero-lockup unstake. Always enabled even when paused so user funds are never trapped.
    function unstake(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (stakedBalance[msg.sender] < amount) revert InsufficientStakedBalance();

        _updateReward(msg.sender);

        stakedBalance[msg.sender] -= amount;
        totalStaked -= amount;

        // Pause any active drip cleanly if all stakers exit.
        if (totalStaked == 0) {
            dripLastUpdate = 0;
            dripEnd = 0;
        }

        stakingToken.safeTransfer(msg.sender, amount);
        emit Unstaked(msg.sender, amount);
    }

    /// @notice Claims accrued real USDG yield. Always enabled even when paused.
    function claimYield() external nonReentrant returns (uint256 claimed) {
        _updateReward(msg.sender);

        claimed = rewards[msg.sender];
        if (claimed > 0) {
            rewards[msg.sender] = 0;
            usdg.safeTransfer(msg.sender, claimed);
            emit YieldClaimed(msg.sender, claimed);
        }
    }

    // -------------------------------------------------------------------------
    // Views
    // -------------------------------------------------------------------------

    function earned(address account) public view returns (uint256) {
        uint256 currentRpt = _currentRewardPerToken();
        return rewards[account] + Math.mulDiv(stakedBalance[account], currentRpt - userRewardPerTokenPaid[account], PRECISION);
    }

    function getFeeDiscountPct(address user) external view returns (uint8 discountPct) {
        uint256 bal = stakedBalance[user];
        uint256 len = _discountTiers.length;
        for (uint256 i = 0; i < len; i++) {
            if (bal >= _discountTiers[i].minStake) {
                discountPct = _discountTiers[i].discountPct;
            } else {
                break;
            }
        }
        if (discountPct > MAX_DISCOUNT_PCT) {
            discountPct = MAX_DISCOUNT_PCT;
        }
    }

    function getDiscountTiers() external view returns (DiscountTier[] memory) {
        return _discountTiers;
    }

    // -------------------------------------------------------------------------
    // Internal Accumulator & Drip Logic
    // -------------------------------------------------------------------------

    function _updateReward(address account) internal {
        _syncDrip();
        if (account != address(0)) {
            uint256 bal = stakedBalance[account];
            if (bal > 0) {
                rewards[account] += Math.mulDiv(bal, rewardPerTokenStored - userRewardPerTokenPaid[account], PRECISION);
            }
            userRewardPerTokenPaid[account] = rewardPerTokenStored;
        }
    }

    function _syncDrip() internal {
        uint256 parked = undistributedRewards;
        if (parked == 0) return;

        if (totalStaked == 0) {
            dripLastUpdate = 0;
            dripEnd = 0;
            return;
        }

        uint64 end = dripEnd;
        uint64 nowTs = block.timestamp.toUint64();
        if (end == 0) {
            dripLastUpdate = nowTs;
            dripEnd = nowTs + dripDuration;
            return;
        }

        uint64 last = dripLastUpdate;
        if (nowTs <= last) return;

        uint256 toDistribute;
        if (nowTs >= end) {
            toDistribute = parked;
        } else {
            uint256 elapsed = uint256(nowTs - last);
            uint256 remainingWindow = uint256(end - last);
            toDistribute = Math.mulDiv(parked, elapsed, remainingWindow);
        }

        if (toDistribute > 0) {
            uint256 delta = Math.mulDiv(toDistribute, PRECISION, totalStaked);
            if (delta > 0) {
                undistributedRewards = parked - toDistribute;
                rewardPerTokenStored += delta;
            }
        }

        if (undistributedRewards == 0) {
            dripLastUpdate = 0;
            dripEnd = 0;
        } else if (nowTs >= end) {
            // Only reachable if delta == 0 due to extreme totalStaked; roll window forward cleanly.
            dripLastUpdate = nowTs;
            dripEnd = nowTs + dripDuration;
        } else {
            dripLastUpdate = nowTs;
        }
    }

    function _currentRewardPerToken() internal view returns (uint256) {
        uint256 rpt = rewardPerTokenStored;
        uint256 parked = undistributedRewards;
        if (parked == 0 || totalStaked == 0 || dripEnd == 0) {
            return rpt;
        }

        uint64 nowTs = block.timestamp.toUint64();
        uint64 last = dripLastUpdate;
        if (nowTs <= last) {
            return rpt;
        }

        uint256 toDistribute;
        if (nowTs >= dripEnd) {
            toDistribute = parked;
        } else {
            toDistribute = Math.mulDiv(parked, uint256(nowTs - last), uint256(dripEnd - last));
        }

        return rpt + Math.mulDiv(toDistribute, PRECISION, totalStaked);
    }
}
