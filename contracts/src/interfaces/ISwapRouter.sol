// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ISwapRouter
/// @notice Minimal DEX router surface used by `AegisGuardVault`. Real Base routers (Uniswap, Aerodrome)
///         are reached through a thin adapter; on Base Sepolia the `MockSwapRouter` implements it directly.
interface ISwapRouter {
    /// @notice Swaps an exact `amountIn` of `tokenIn` for at least `minAmountOut` of `tokenOut`.
    /// @dev The router pulls `tokenIn` from `msg.sender` via `transferFrom`, so the caller must approve it first.
    /// @param tokenIn ERC-20 being sold.
    /// @param tokenOut ERC-20 being bought.
    /// @param amountIn Exact amount of `tokenIn` to sell, in `tokenIn` base units.
    /// @param minAmountOut Minimum acceptable `tokenOut`; the call must revert if the output is lower.
    /// @param recipient Receiver of `tokenOut`.
    /// @param deadline Unix timestamp after which the swap must revert.
    /// @return amountOut Amount of `tokenOut` sent to `recipient`.
    function swapExactTokensForTokens(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external returns (uint256 amountOut);
}
