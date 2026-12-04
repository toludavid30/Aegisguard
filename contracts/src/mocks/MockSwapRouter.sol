// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ISwapRouter} from "../interfaces/ISwapRouter.sol";

/// @title MockSwapRouter
/// @notice Deterministic fixed-rate swap router for Base Sepolia demos and tests.
/// @dev Holds its own `tokenOut` liquidity (seed it by minting or transferring). NEVER deploy to mainnet.
contract MockSwapRouter is ISwapRouter, Ownable {
    using SafeERC20 for IERC20;

    /// @dev amountOut = amountIn * numerator / denominator. Encode any decimal difference in the ratio.
    struct Rate {
        uint256 numerator;
        uint256 denominator;
    }

    /// @notice Configured rate per (tokenIn, tokenOut) pair. Zero denominator means "not set".
    mapping(address tokenIn => mapping(address tokenOut => Rate)) public rates;

    /// @notice Emitted when a pair's rate is configured.
    event RateSet(address indexed tokenIn, address indexed tokenOut, uint256 numerator, uint256 denominator);
    /// @notice Emitted on every executed swap.
    event Swapped(
        address indexed tokenIn,
        address indexed tokenOut,
        address indexed recipient,
        uint256 amountIn,
        uint256 amountOut
    );

    error DeadlineExpired(uint256 deadline, uint256 currentTimestamp);
    error RateNotSet(address tokenIn, address tokenOut);
    error InvalidRate();
    error InsufficientOutput(uint256 amountOut, uint256 minAmountOut);
    error InsufficientLiquidity(uint256 available, uint256 required);

    /// @param initialOwner Account allowed to configure rates.
    constructor(address initialOwner) Ownable(initialOwner) {}

    /// @notice Sets the fixed rate for a pair.
    /// @param tokenIn Token sold.
    /// @param tokenOut Token bought.
    /// @param numerator Rate numerator (must be non-zero).
    /// @param denominator Rate denominator (must be non-zero).
    function setRate(address tokenIn, address tokenOut, uint256 numerator, uint256 denominator) external onlyOwner {
        if (numerator == 0 || denominator == 0) revert InvalidRate();
        rates[tokenIn][tokenOut] = Rate(numerator, denominator);
        emit RateSet(tokenIn, tokenOut, numerator, denominator);
    }

    /// @notice Quotes the output for `amountIn` at the configured rate.
    /// @param tokenIn Token sold.
    /// @param tokenOut Token bought.
    /// @param amountIn Amount sold, in base units.
    /// @return amountOut Amount that a swap would currently deliver.
    function quote(address tokenIn, address tokenOut, uint256 amountIn) public view returns (uint256 amountOut) {
        Rate memory rate = rates[tokenIn][tokenOut];
        if (rate.denominator == 0) revert RateNotSet(tokenIn, tokenOut);
        amountOut = (amountIn * rate.numerator) / rate.denominator;
    }

    /// @inheritdoc ISwapRouter
    function swapExactTokensForTokens(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256 minAmountOut,
        address recipient,
        uint256 deadline
    ) external returns (uint256 amountOut) {
        if (block.timestamp > deadline) revert DeadlineExpired(deadline, block.timestamp);
        amountOut = quote(tokenIn, tokenOut, amountIn);
        if (amountOut < minAmountOut) revert InsufficientOutput(amountOut, minAmountOut);
        uint256 available = IERC20(tokenOut).balanceOf(address(this));
        if (available < amountOut) revert InsufficientLiquidity(available, amountOut);

        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        IERC20(tokenOut).safeTransfer(recipient, amountOut);
        emit Swapped(tokenIn, tokenOut, recipient, amountIn, amountOut);
    }
}
