// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

interface IOptionSlipERC20 {
    function mint(address to, uint256 amount) external;
    function burnFromVault(address from, uint256 amount) external;
}

interface ISlipsStaking {
    function notifyReward(uint256 amount) external;
    function getFeeDiscountPct(address user) external view returns (uint8);
}

interface ISlipsVault {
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
    ) external;

    function setTrancheVaultEnabled(bytes32 trancheId, bool enabled) external;
    function setMaxTrancheUtilizationBps(uint16 newBps) external;
    function setMaxSingleBuyUsdg(uint256 newMaxSingleBuyUsdg) external;
    function setCashOutCooldown(uint64 newCooldown) external;
    function maxBuyableUsdg(bytes32 trancheId) external view returns (uint256);
    function lastBuyTimestamp(bytes32 trancheId, address buyer) external view returns (uint64);
    function maxTrancheUtilizationBps() external view returns (uint16);
    function maxSingleBuyUsdg() external view returns (uint256);
    function cashOutCooldown() external view returns (uint64);
}

interface IWETH {
    function deposit() external payable;
}

/// @notice Uniswap V3 SwapRouter02 interface on Robinhood Chain (4663).
/// @dev SwapRouter02 ExactInputSingleParams intentionally omits `deadline`.
interface ISwapRouter02 {
    struct ExactInputSingleParams {
        address tokenIn;
        address tokenOut;
        uint24 fee;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
        uint160 sqrtPriceLimitX96;
    }

    function exactInputSingle(ExactInputSingleParams calldata params) external payable returns (uint256 amountOut);
}
