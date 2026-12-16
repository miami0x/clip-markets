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
        uint256 initialSpotE8
    ) external;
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
