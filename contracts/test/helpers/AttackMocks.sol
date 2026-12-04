// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {MockERC20} from "../../src/mocks/MockERC20.sol";
import {ISwapRouter} from "../../src/interfaces/ISwapRouter.sol";

/// @dev Test-only router with configurable misbehaviour. Mints `outAmount` of `tokenOut` (open mint) to the recipient.
contract ConfigurableRouter is ISwapRouter {
    uint256 public pullBps = 10_000; // share of `amountIn` actually pulled
    uint256 public outAmount;
    address public reenterTarget;
    bytes public reenterData;

    function configure(uint256 pullBps_, uint256 outAmount_) external {
        pullBps = pullBps_;
        outAmount = outAmount_;
    }

    function setReenter(address target, bytes calldata data) external {
        reenterTarget = target;
        reenterData = data;
    }

    function swapExactTokensForTokens(
        address tokenIn,
        address tokenOut,
        uint256 amountIn,
        uint256,
        address recipient,
        uint256
    ) external returns (uint256) {
        if (reenterTarget != address(0)) {
            (bool ok, bytes memory ret) = reenterTarget.call(reenterData);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
        uint256 pulled = (amountIn * pullBps) / 10_000;
        if (pulled > 0) IERC20(tokenIn).transferFrom(msg.sender, address(this), pulled);
        if (outAmount > 0) MockERC20(tokenOut).mint(recipient, outAmount);
        return outAmount;
    }
}

/// @dev Test-only ERC-20 that calls an arbitrary target during any transfer (ERC-777-style hook).
contract HookedToken is ERC20 {
    address public hookTarget;
    bytes public hookData;

    constructor() ERC20("Hooked", "HOOK") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target, bytes calldata data) external {
        hookTarget = target;
        hookData = data;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (hookTarget != address(0) && from != address(0)) {
            address target = hookTarget;
            hookTarget = address(0); // single shot
            (bool ok, bytes memory ret) = target.call(hookData);
            if (!ok) {
                assembly ("memory-safe") {
                    revert(add(ret, 0x20), mload(ret))
                }
            }
        }
    }
}

/// @dev Test-only token that takes a 10% fee on every transfer.
contract FeeToken is ERC20 {
    constructor() ERC20("Fee", "FEE") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from != address(0) && to != address(0)) {
            uint256 fee = value / 10;
            super._update(from, address(0xdead), fee);
            super._update(from, to, value - fee);
        } else {
            super._update(from, to, value);
        }
    }
}
