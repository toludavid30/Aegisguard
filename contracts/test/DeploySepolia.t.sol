// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {DeploySepolia} from "../script/DeploySepolia.s.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";

/// @dev Proves the deploy script produces a fully wired, working system (no network needed).
contract DeploySepoliaTest is Test {
    DeploySepolia internal script;
    DeploySepolia.Deployment internal d;
    uint256 internal relayerKey = 0xA11CE;
    address internal relayer;
    address internal trader = makeAddr("trader");

    function setUp() public {
        vm.warp(1_700_000_000);
        relayer = vm.addr(relayerKey);
        script = new DeploySepolia();
        d = script.deploy(address(script), relayer);
    }

    function test_wiringIsComplete() public view {
        assertEq(d.verifier.owner(), address(script));
        assertEq(d.vault.owner(), address(script));
        assertEq(d.router.owner(), address(script));
        assertEq(d.verifier.trustedRelayer(), relayer);
        assertTrue(d.verifier.consumers(address(d.vault)));
        assertEq(d.vault.swapRouter(), address(d.router));
        assertTrue(d.vault.allowedInputTokens(address(d.usdc)));
        assertEq(d.vault.trustedAgentGuard(), address(d.guard));
        assertEq(address(d.guard.VAULT()), address(d.vault));
        assertEq(d.usdc.decimals(), 6);
        assertEq(d.weth.balanceOf(address(d.router)), 1_000_000e18);
        assertEq(d.degen.balanceOf(address(d.router)), 1_000_000e18);
    }

    function test_deployedSystemExecutesAProtectedSwap() public {
        d.usdc.mint(trader, 100e6);
        vm.startPrank(trader);
        d.usdc.approve(address(d.vault), type(uint256).max);
        d.vault.deposit(address(d.usdc), 100e6);
        d.vault
            .setPolicy(
                RiskTypes.RiskPolicy({
                    maxDevSniperBps: 1500,
                    maxTop10Bps: 4500,
                    blockCriticalGoPlus: true,
                    minSafetyScore: 60,
                    maxMacroLiq1hUsd: 150_000_000,
                    minPoolLiquidityUsd: 50_000,
                    maxSingleSwapUsd: 100e6
                })
            );
        vm.stopPrank();

        RiskTypes.RiskAttestation memory a = RiskTypes.RiskAttestation({
            user: trader,
            tokenOut: address(d.degen),
            devSniperBps: 100,
            top10Bps: 1000,
            criticalRiskFlags: 0,
            safetyScore: 90,
            macroLiq1hUsd: 1,
            poolLiquidityUsd: 1_000_000,
            issuedAt: uint64(block.timestamp),
            nonce: 0
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(relayerKey, d.verifier.hashAttestation(a));
        RiskTypes.SwapParams memory p = RiskTypes.SwapParams({
            tokenIn: address(d.usdc),
            tokenOut: address(d.degen),
            amountIn: 10e6,
            minAmountOut: 0,
            deadline: block.timestamp + 300
        });
        vm.prank(trader);
        uint256 out = d.vault.executeProtectedSwap(p, a, abi.encodePacked(r, s, v));
        assertEq(out, 1_000e18); // $10 -> 1,000 mDEGEN at the demo rate
        assertEq(d.vault.balances(trader, address(d.degen)), 1_000e18);
    }

    function test_deployRevertsOnZeroRelayer() public {
        vm.expectRevert(CMCRiskVerifier.ZeroAddress.selector);
        script.deploy(address(script), address(0));
    }

    function test_runRevertsOnWrongChain() public {
        vm.chainId(1);
        vm.expectRevert(abi.encodeWithSelector(DeploySepolia.WrongChain.selector, 1));
        script.run();
    }

    function test_runDeploysOnBaseSepoliaChainId() public {
        vm.chainId(84532);
        vm.setEnv("DEPLOYER_PRIVATE_KEY", vm.toString(bytes32(uint256(0xBEEF))));
        vm.setEnv("RELAYER_ADDRESS", vm.toString(relayer));
        DeploySepolia.Deployment memory live = script.run();
        assertEq(live.verifier.trustedRelayer(), relayer);
        assertEq(live.verifier.owner(), vm.addr(0xBEEF));
        assertTrue(live.verifier.consumers(address(live.vault)));
    }
}
