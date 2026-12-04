// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";
import {VaultBase} from "./helpers/VaultBase.sol";
import {ConfigurableRouter, HookedToken} from "./helpers/AttackMocks.sol";

/// @dev Reentrancy, attestation-binding and agent-guard access tests.
contract AegisGuardVaultSecurityTest is VaultBase {
    // ---------------------------------------------------------- reentrancy

    function _useRouterReentering(bytes memory data) internal {
        ConfigurableRouter r = new ConfigurableRouter();
        r.configure(10_000, 1e18);
        r.setReenter(address(vault), data);
        vm.prank(owner);
        vault.setSwapRouter(address(r));
    }

    function test_routerCannotReenterWithdraw() public {
        _useRouterReentering(abi.encodeCall(AegisGuardVault.withdraw, (address(usdc), 1)));
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        _swap(user, p, a);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT);
    }

    function test_routerCannotReenterDeposit() public {
        _useRouterReentering(abi.encodeCall(AegisGuardVault.deposit, (address(usdc), 1)));
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        _swap(user, p, a);
    }

    function test_routerCannotReenterSwap() public {
        RiskTypes.SwapParams memory inner = _params(1e6);
        RiskTypes.RiskAttestation memory innerAtt = _att(user, address(tokenX));
        innerAtt.nonce = 1;
        bytes memory innerSig = _sign(innerAtt);
        _useRouterReentering(abi.encodeCall(AegisGuardVault.executeProtectedSwap, (inner, innerAtt, innerSig)));

        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        _swap(user, p, a);
    }

    function test_tokenCannotReenterDepositDuringTransfer() public {
        HookedToken hook = new HookedToken();
        hook.mint(stranger, 100e18);
        vm.startPrank(stranger);
        hook.approve(address(vault), type(uint256).max);
        vm.stopPrank();
        hook.arm(address(vault), abi.encodeCall(AegisGuardVault.deposit, (address(hook), 1)));

        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        vm.prank(stranger);
        vault.deposit(address(hook), 10e18);
    }

    function test_tokenCannotReenterWithdrawDuringTransfer() public {
        HookedToken hook = new HookedToken();
        hook.mint(stranger, 100e18);
        vm.startPrank(stranger);
        hook.approve(address(vault), type(uint256).max);
        vault.deposit(address(hook), 50e18);
        vm.stopPrank();
        hook.arm(address(vault), abi.encodeCall(AegisGuardVault.withdraw, (address(hook), 1)));

        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        vm.prank(stranger);
        vault.withdraw(address(hook), 10e18);
        assertEq(vault.balances(stranger, address(hook)), 50e18);
    }

    // ------------------------------------------------------------- binding

    function test_attestationForOneTokenCannotBuyAnother() public {
        // Clean attestation issued for tokenY ...
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenY));
        bytes memory sig = _sign(a);
        // ... cannot be replayed to buy tokenX.
        RiskTypes.SwapParams memory p = _params(5e6);
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swapSig(user, p, a, sig);
        assertEq(verifier.nonces(user), 0);
    }

    function test_attestationForOneUserCannotBeUsedByAnother() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        RiskTypes.SwapParams memory p = _params(5e6);
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swapSig(other, p, a, sig);
    }

    function test_strangerCannotSpendAnotherUsersFundsViaOwnAttestation() public {
        // A stranger with no balance and no policy cannot move `user`'s vault funds.
        RiskTypes.SwapParams memory p = _params(5e6);
        RiskTypes.RiskAttestation memory a = _att(stranger, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SwapAmountExceedsCap.selector, 5e6, 0));
        _swap(stranger, p, a);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT);
    }

    // --------------------------------------------------------- agent guard

    function _swapFor(address caller, address who, RiskTypes.SwapParams memory p, RiskTypes.RiskAttestation memory a)
        internal
        returns (uint256)
    {
        bytes memory sig = _sign(a);
        vm.prank(caller);
        return vault.executeProtectedSwapFor(who, p, a, sig);
    }

    function test_strangerCannotCallExecuteProtectedSwapFor() public {
        RiskTypes.SwapParams memory p = _params(5e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
        _swapFor(stranger, user, p, a);
    }

    function test_ownerAndUserCannotCallExecuteProtectedSwapFor() public {
        RiskTypes.SwapParams memory p = _params(5e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
        _swapFor(owner, user, p, a);
        vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
        _swapFor(user, user, p, a);
    }

    function test_trustedGuardSwapsOwnersFundsUnderOwnersPolicy() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        uint256 out = _swapFor(guard, user, p, a);
        assertEq(out, 20e18);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - 10e6);
        assertEq(vault.balances(user, address(tokenX)), 20e18);
        assertEq(vault.balances(guard, address(tokenX)), 0);
        assertEq(verifier.nonces(user), 1);
    }

    function test_guardPathAppliesOwnersPolicy() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.devSniperBps = 2000; // above user's 1500 cap
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.DevSniperThresholdBreached.selector, 2000, 1500));
        _swapFor(guard, user, p, a);
    }

    function test_guardPathRequiresAttestationUserToMatchOwner() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(guard, address(tokenX)); // attests the guard, not the owner
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swapFor(guard, user, p, a);
    }

    function test_guardPathCannotBeUsedOnceGuardRemoved() public {
        vm.prank(owner);
        vault.setTrustedAgentGuard(address(0));
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
        _swapFor(guard, user, p, a);
    }

    function test_guardPathRespectsInsufficientBalance() public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxSingleSwapUsd = type(uint256).max;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(USER_DEPOSIT + 1);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.InsufficientBalance.selector, USER_DEPOSIT, USER_DEPOSIT + 1)
        );
        _swapFor(guard, user, p, a);
    }
}
