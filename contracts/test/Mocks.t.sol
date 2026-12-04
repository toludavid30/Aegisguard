// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwapRouter} from "../src/mocks/MockSwapRouter.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";

contract MockERC20Test is Test {
    function test_decimalsAreConfigurable() public {
        assertEq(new MockERC20("Mock USDC", "mUSDC", 6).decimals(), 6);
        assertEq(new MockERC20("Mock WETH", "mWETH", 18).decimals(), 18);
    }

    function testFuzz_mintCreditsRecipient(address to, uint96 amount) public {
        vm.assume(to != address(0));
        MockERC20 token = new MockERC20("Mock", "MCK", 6);
        token.mint(to, amount);
        assertEq(token.balanceOf(to), amount);
        assertEq(token.totalSupply(), amount);
    }
}

contract MockSwapRouterTest is Test {
    MockERC20 internal usdc;
    MockERC20 internal tokenX;
    MockSwapRouter internal router;

    address internal owner = makeAddr("owner");
    address internal trader = makeAddr("trader");
    address internal recipient = makeAddr("recipient");

    function setUp() public {
        usdc = new MockERC20("Mock USDC", "mUSDC", 6);
        tokenX = new MockERC20("Mock X", "mX", 18);
        router = new MockSwapRouter(owner);

        // 1 USDC (1e6) -> 2 X (2e18): ratio 2e12 / 1
        vm.prank(owner);
        router.setRate(address(usdc), address(tokenX), 2e12, 1);

        tokenX.mint(address(router), 1_000_000e18);
        usdc.mint(trader, 1_000e6);
        vm.prank(trader);
        usdc.approve(address(router), type(uint256).max);
    }

    function _swap(uint256 amountIn, uint256 minOut, uint256 deadline) internal returns (uint256) {
        vm.prank(trader);
        return router.swapExactTokensForTokens(address(usdc), address(tokenX), amountIn, minOut, recipient, deadline);
    }

    function test_swapPullsInputAndPaysOutput() public {
        uint256 out = _swap(10e6, 20e18, block.timestamp);
        assertEq(out, 20e18);
        assertEq(usdc.balanceOf(trader), 990e6);
        assertEq(usdc.balanceOf(address(router)), 10e6);
        assertEq(tokenX.balanceOf(recipient), 20e18);
    }

    function test_swapEmitsEvent() public {
        vm.expectEmit(true, true, true, true, address(router));
        emit MockSwapRouter.Swapped(address(usdc), address(tokenX), recipient, 5e6, 10e18);
        _swap(5e6, 0, block.timestamp);
    }

    function test_quoteMatchesSwap() public view {
        assertEq(router.quote(address(usdc), address(tokenX), 7e6), 14e18);
    }

    function test_revertsWhenDeadlineExpired() public {
        uint256 deadline = block.timestamp;
        vm.warp(deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(MockSwapRouter.DeadlineExpired.selector, deadline, deadline + 1));
        _swap(1e6, 0, deadline);
    }

    function test_revertsWhenRateNotSet() public {
        vm.expectRevert(abi.encodeWithSelector(MockSwapRouter.RateNotSet.selector, address(tokenX), address(usdc)));
        router.quote(address(tokenX), address(usdc), 1);
    }

    function test_revertsWhenBelowMinAmountOut() public {
        vm.expectRevert(abi.encodeWithSelector(MockSwapRouter.InsufficientOutput.selector, 20e18, 20e18 + 1));
        _swap(10e6, 20e18 + 1, block.timestamp);
    }

    function test_revertsWhenLiquidityTooLow() public {
        MockSwapRouter poor = new MockSwapRouter(owner);
        vm.prank(owner);
        poor.setRate(address(usdc), address(tokenX), 2e12, 1);
        tokenX.mint(address(poor), 1e18);
        vm.prank(trader);
        usdc.approve(address(poor), type(uint256).max);

        vm.expectRevert(abi.encodeWithSelector(MockSwapRouter.InsufficientLiquidity.selector, 1e18, 20e18));
        vm.prank(trader);
        poor.swapExactTokensForTokens(address(usdc), address(tokenX), 10e6, 0, recipient, block.timestamp);
    }

    function test_setRateRevertsOnZeroRatio() public {
        vm.startPrank(owner);
        vm.expectRevert(MockSwapRouter.InvalidRate.selector);
        router.setRate(address(usdc), address(tokenX), 0, 1);
        vm.expectRevert(MockSwapRouter.InvalidRate.selector);
        router.setRate(address(usdc), address(tokenX), 1, 0);
        vm.stopPrank();
    }

    function test_setRateIsOwnerOnly() public {
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, trader));
        vm.prank(trader);
        router.setRate(address(usdc), address(tokenX), 1, 1);
    }

    function test_setRateEmitsEvent() public {
        vm.expectEmit(true, true, false, true, address(router));
        emit MockSwapRouter.RateSet(address(tokenX), address(usdc), 3, 7);
        vm.prank(owner);
        router.setRate(address(tokenX), address(usdc), 3, 7);
    }

    function testFuzz_outputNeverBelowMinAmountOut(uint64 amountIn, uint128 minOut) public {
        amountIn = uint64(bound(amountIn, 1, 1_000e6));
        usdc.mint(trader, amountIn);
        uint256 expected = router.quote(address(usdc), address(tokenX), amountIn);
        if (minOut > expected) {
            vm.expectRevert(abi.encodeWithSelector(MockSwapRouter.InsufficientOutput.selector, expected, minOut));
            _swap(amountIn, minOut, block.timestamp);
        } else {
            assertEq(_swap(amountIn, minOut, block.timestamp), expected);
        }
    }
}

contract RiskTypesTest is Test {
    /// @dev Locks the criticalRiskFlags layout from Locked Decision D6.
    function test_flagLayoutMatchesLockedDecisionD6() public pure {
        assertEq(RiskTypes.FLAG_HONEYPOT, 0x01);
        assertEq(RiskTypes.FLAG_MINTABLE_EXPLOIT, 0x02);
        assertEq(RiskTypes.FLAG_SELL_TAX_OVER_10, 0x04);
        assertEq(RiskTypes.FLAG_HIDDEN_OWNER, 0x08);
        assertEq(RiskTypes.FLAG_PROXY_UPGRADEABLE, 0x10);
        assertEq(RiskTypes.FLAG_HIGH_BUY_TAX, 0x20);
        assertEq(RiskTypes.FLAG_RESERVED, 0x40);
        assertEq(RiskTypes.FLAG_DATA_UNAVAILABLE, 0x80);
    }

    function test_flagsAreDistinctSingleBits() public pure {
        uint8 all = RiskTypes.FLAG_HONEYPOT | RiskTypes.FLAG_MINTABLE_EXPLOIT | RiskTypes.FLAG_SELL_TAX_OVER_10
            | RiskTypes.FLAG_HIDDEN_OWNER | RiskTypes.FLAG_PROXY_UPGRADEABLE | RiskTypes.FLAG_HIGH_BUY_TAX
            | RiskTypes.FLAG_RESERVED | RiskTypes.FLAG_DATA_UNAVAILABLE;
        assertEq(all, 0xFF);
    }
}
