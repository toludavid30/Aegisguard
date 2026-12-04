// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {ICMCRiskVerifier} from "../src/interfaces/ICMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {VaultBase} from "./helpers/VaultBase.sol";
import {ConfigurableRouter, FeeToken} from "./helpers/AttackMocks.sol";

/// @dev NOTE: build attestations (which read verifier nonces) BEFORE `vm.expectRevert`, otherwise the
///      view call would consume the expectation.
contract AegisGuardVaultTest is VaultBase {
    event Deposited(address indexed user, address indexed token, uint256 amount);
    event Withdrawn(address indexed user, address indexed token, uint256 amount);
    event PolicyUpdated(address indexed user, RiskTypes.RiskPolicy policy);
    event ProtectedSwapExecuted(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        uint256 amountIn,
        uint256 amountOut,
        uint256 nonce
    );
    event SwapRouterUpdated(address indexed previousRouter, address indexed newRouter);
    event InputTokenUpdated(address indexed token, bool allowed);
    event TrustedAgentGuardUpdated(address indexed previousGuard, address indexed newGuard);

    // ================================================================= funds

    function test_depositCreditsBalanceAndEmits() public {
        usdc.mint(stranger, 100e6);
        vm.startPrank(stranger);
        usdc.approve(address(vault), 100e6);
        vm.expectEmit(true, true, false, true, address(vault));
        emit Deposited(stranger, address(usdc), 100e6);
        vault.deposit(address(usdc), 100e6);
        vm.stopPrank();
        assertEq(vault.balances(stranger, address(usdc)), 100e6);
        assertEq(usdc.balanceOf(address(vault)), USER_DEPOSIT * 2 + 100e6);
    }

    function test_depositCreditsMeasuredAmountForFeeOnTransferToken() public {
        FeeToken fee = new FeeToken();
        fee.mint(stranger, 1_000e18);
        vm.startPrank(stranger);
        fee.approve(address(vault), 1_000e18);
        vault.deposit(address(fee), 1_000e18);
        vm.stopPrank();
        assertEq(vault.balances(stranger, address(fee)), 900e18);
        assertEq(fee.balanceOf(address(vault)), 900e18);
    }

    function test_depositRevertsOnZeroAmount() public {
        vm.expectRevert(AegisGuardVault.ZeroAmount.selector);
        vm.prank(user);
        vault.deposit(address(usdc), 0);
    }

    function test_withdrawReturnsFundsAndEmits() public {
        uint256 before = usdc.balanceOf(user);
        vm.expectEmit(true, true, false, true, address(vault));
        emit Withdrawn(user, address(usdc), 1_000e6);
        vm.prank(user);
        vault.withdraw(address(usdc), 1_000e6);
        assertEq(usdc.balanceOf(user), before + 1_000e6);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - 1_000e6);
    }

    function test_withdrawRevertsOnZeroAmount() public {
        vm.expectRevert(AegisGuardVault.ZeroAmount.selector);
        vm.prank(user);
        vault.withdraw(address(usdc), 0);
    }

    function test_withdrawRevertsWhenAboveBalance() public {
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.InsufficientBalance.selector, USER_DEPOSIT, USER_DEPOSIT + 1)
        );
        vm.prank(user);
        vault.withdraw(address(usdc), USER_DEPOSIT + 1);
    }

    function test_withdrawCannotTouchAnotherUsersBalance() public {
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InsufficientBalance.selector, 0, 1));
        vm.prank(stranger);
        vault.withdraw(address(usdc), 1);
    }

    function testFuzz_withdrawNeverExceedsBalance(uint256 amount) public {
        amount = bound(amount, 1, type(uint128).max);
        if (amount > USER_DEPOSIT) {
            vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InsufficientBalance.selector, USER_DEPOSIT, amount));
            vm.prank(user);
            vault.withdraw(address(usdc), amount);
        } else {
            vm.prank(user);
            vault.withdraw(address(usdc), amount);
            assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - amount);
        }
    }

    // ================================================================= admin

    function test_constructorRevertsOnZeroVerifier() public {
        vm.expectRevert(AegisGuardVault.ZeroAddress.selector);
        new AegisGuardVault(owner, ICMCRiskVerifier(address(0)));
    }

    function test_constructorSetsState() public view {
        assertEq(vault.owner(), owner);
        assertEq(address(vault.VERIFIER()), address(verifier));
    }

    function test_setSwapRouterUpdatesAndEmits() public {
        address next = makeAddr("nextRouter");
        vm.expectEmit(true, true, false, false, address(vault));
        emit SwapRouterUpdated(address(router), next);
        vm.prank(owner);
        vault.setSwapRouter(next);
        assertEq(vault.swapRouter(), next);
    }

    function test_setSwapRouterRevertsOnZero() public {
        vm.expectRevert(AegisGuardVault.ZeroAddress.selector);
        vm.prank(owner);
        vault.setSwapRouter(address(0));
    }

    function test_setAllowedInputTokenUpdatesAndEmits() public {
        MockERC20 usdt = new MockERC20("Mock USDT", "mUSDT", 6);
        vm.expectEmit(true, false, false, true, address(vault));
        emit InputTokenUpdated(address(usdt), true);
        vm.prank(owner);
        vault.setAllowedInputToken(address(usdt), true);
        assertTrue(vault.allowedInputTokens(address(usdt)));

        vm.prank(owner);
        vault.setAllowedInputToken(address(usdt), false);
        assertFalse(vault.allowedInputTokens(address(usdt)));
    }

    function test_setAllowedInputTokenRevertsOnZero() public {
        vm.expectRevert(AegisGuardVault.ZeroAddress.selector);
        vm.prank(owner);
        vault.setAllowedInputToken(address(0), true);
    }

    function test_setAllowedInputTokenRequiresSixDecimals() public {
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InvalidInputTokenDecimals.selector, 18));
        vm.prank(owner);
        vault.setAllowedInputToken(address(tokenX), true);
    }

    function test_setTrustedAgentGuardUpdatesAndEmits() public {
        address next = makeAddr("nextGuard");
        vm.expectEmit(true, true, false, false, address(vault));
        emit TrustedAgentGuardUpdated(guard, next);
        vm.prank(owner);
        vault.setTrustedAgentGuard(next);
        assertEq(vault.trustedAgentGuard(), next);

        vm.prank(owner);
        vault.setTrustedAgentGuard(address(0));
        assertEq(vault.trustedAgentGuard(), address(0));
    }

    function test_adminFunctionsAreOwnerOnly() public {
        bytes memory err = abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, stranger);
        vm.startPrank(stranger);
        vm.expectRevert(err);
        vault.setSwapRouter(makeAddr("r"));
        vm.expectRevert(err);
        vault.setAllowedInputToken(address(usdc), true);
        vm.expectRevert(err);
        vault.setTrustedAgentGuard(makeAddr("g"));
        vm.stopPrank();
    }

    // =============================================================== policy

    function test_setPolicyStoresAndEmits() public {
        RiskTypes.RiskPolicy memory p = _policy();
        p.maxDevSniperBps = 900;
        vm.expectEmit(true, false, false, true, address(vault));
        emit PolicyUpdated(stranger, p);
        vm.prank(stranger);
        vault.setPolicy(p);

        RiskTypes.RiskPolicy memory got = vault.getPolicy(stranger);
        assertEq(got.maxDevSniperBps, 900);
        assertEq(got.maxTop10Bps, 4500);
        assertTrue(got.blockCriticalGoPlus);
        assertEq(got.minSafetyScore, 60);
        assertEq(got.maxMacroLiq1hUsd, 150_000_000);
        assertEq(got.minPoolLiquidityUsd, 50_000);
        assertEq(got.maxSingleSwapUsd, 1_000e6);
    }

    function test_setPolicyRevertsOnOutOfRangeValues() public {
        RiskTypes.RiskPolicy memory p = _policy();
        p.maxDevSniperBps = 10_001;
        vm.expectRevert(AegisGuardVault.InvalidPolicy.selector);
        vm.prank(user);
        vault.setPolicy(p);

        p = _policy();
        p.maxTop10Bps = 10_001;
        vm.expectRevert(AegisGuardVault.InvalidPolicy.selector);
        vm.prank(user);
        vault.setPolicy(p);

        p = _policy();
        p.minSafetyScore = 101;
        vm.expectRevert(AegisGuardVault.InvalidPolicy.selector);
        vm.prank(user);
        vault.setPolicy(p);
    }

    function testFuzz_setPolicyBounds(uint16 dev, uint16 top10, uint8 score) public {
        RiskTypes.RiskPolicy memory p = _policy();
        p.maxDevSniperBps = dev;
        p.maxTop10Bps = top10;
        p.minSafetyScore = score;
        bool valid = dev <= 10_000 && top10 <= 10_000 && score <= 100;
        if (!valid) vm.expectRevert(AegisGuardVault.InvalidPolicy.selector);
        vm.prank(user);
        vault.setPolicy(p);
    }

    function test_policyIsPerUser() public {
        RiskTypes.RiskPolicy memory p = _policy();
        p.maxDevSniperBps = 100;
        _setPolicy(other, p);
        assertEq(vault.getPolicy(user).maxDevSniperBps, 1500);
        assertEq(vault.getPolicy(other).maxDevSniperBps, 100);
    }

    // ============================================================ happy path

    function test_protectedSwapHappyPath() public {
        RiskTypes.SwapParams memory p = _params(100e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));

        vm.expectEmit(true, true, true, true, address(vault));
        emit ProtectedSwapExecuted(user, address(usdc), address(tokenX), 100e6, 200e18, 0);
        uint256 out = _swap(user, p, a);

        assertEq(out, 200e18);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - 100e6);
        assertEq(vault.balances(user, address(tokenX)), 200e18);
        assertEq(tokenX.balanceOf(address(vault)), 200e18);
        assertEq(usdc.allowance(address(vault), address(router)), 0);
        assertEq(verifier.nonces(user), 1);
        // The other user's funds are untouched.
        assertEq(vault.balances(other, address(usdc)), USER_DEPOSIT);
    }

    function test_unsetPolicyBlocksEverySwap() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(stranger, address(tokenX));
        usdc.mint(stranger, 10e6);
        vm.startPrank(stranger);
        usdc.approve(address(vault), 10e6);
        vault.deposit(address(usdc), 10e6);
        vm.stopPrank();
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SwapAmountExceedsCap.selector, 1e6, 0));
        _swap(stranger, p, a);
    }

    function test_noncesConsumeSequentially() public {
        for (uint256 i; i < 3; ++i) {
            RiskTypes.SwapParams memory p = _params(10e6);
            RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
            assertEq(a.nonce, i);
            _swap(user, p, a);
        }
        assertEq(verifier.nonces(user), 3);
    }

    // ======================================================= request errors

    function test_revertsWhenRouterNotSet() public {
        AegisGuardVault bare = new AegisGuardVault(owner, ICMCRiskVerifier(address(verifier)));
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        vm.expectRevert(AegisGuardVault.RouterNotSet.selector);
        vm.prank(user);
        bare.executeProtectedSwap(p, a, sig);
    }

    function test_revertsWhenInputTokenNotAllowed() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        p.tokenIn = address(tokenY);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InputTokenNotAllowed.selector, address(tokenY)));
        _swap(user, p, a);
    }

    function test_revertsWhenInputTokenDisallowedAfterwards() public {
        vm.prank(owner);
        vault.setAllowedInputToken(address(usdc), false);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InputTokenNotAllowed.selector, address(usdc)));
        _swap(user, p, a);
    }

    function test_revertsOnSameTokenSwap() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        p.tokenOut = address(usdc);
        RiskTypes.RiskAttestation memory a = _att(user, address(usdc));
        vm.expectRevert(AegisGuardVault.InvalidSwapPair.selector);
        _swap(user, p, a);
    }

    function test_revertsOnZeroTokenOut() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        p.tokenOut = address(0);
        RiskTypes.RiskAttestation memory a = _att(user, address(0));
        vm.expectRevert(AegisGuardVault.InvalidSwapPair.selector);
        _swap(user, p, a);
    }

    function test_revertsWhenAttestationTokenDiffersFromParams() public {
        RiskTypes.SwapParams memory p = _params(1e6); // buys tokenX
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenY)); // attests tokenY
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swap(user, p, a);
    }

    function test_revertsWhenAttestationUserDiffersFromCaller() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(other, address(tokenX));
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swap(user, p, a);
    }

    function test_revertsOnZeroAmountSwap() public {
        RiskTypes.SwapParams memory p = _params(0);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AegisGuardVault.ZeroAmount.selector);
        _swap(user, p, a);
    }

    function test_revertsWhenAmountExceedsCap() public {
        RiskTypes.SwapParams memory p = _params(1_000e6 + 1);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SwapAmountExceedsCap.selector, 1_000e6 + 1, 1_000e6));
        _swap(user, p, a);
    }

    function test_revertsWhenDeadlinePassed() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        p.deadline = block.timestamp - 1;
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.DeadlineExpired.selector, T0 - 1, T0));
        _swap(user, p, a);
    }

    function test_revertsWhenBalanceTooLow() public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxSingleSwapUsd = type(uint256).max;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(USER_DEPOSIT + 1);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.InsufficientBalance.selector, USER_DEPOSIT, USER_DEPOSIT + 1)
        );
        _swap(user, p, a);
    }

    // ======================================================== policy errors

    function test_revertsOnDevSniperBreach() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.devSniperBps = 2840;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.DevSniperThresholdBreached.selector, 2840, 1500));
        _swap(user, p, a);
    }

    function test_revertsOnTop10Breach() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.top10Bps = 6000;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.Top10ConcentrationExceeded.selector, 6000, 4500));
        _swap(user, p, a);
    }

    function test_revertsOnCriticalGoPlusFlags() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.criticalRiskFlags = RiskTypes.FLAG_HONEYPOT | RiskTypes.FLAG_HIDDEN_OWNER;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.GoPlusRiskBlocked.selector, uint8(0x09)));
        _swap(user, p, a);
    }

    function test_nonCriticalFlagsPassWhenToggleOff() public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.blockCriticalGoPlus = false;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.criticalRiskFlags = RiskTypes.FLAG_PROXY_UPGRADEABLE;
        _swap(user, p, a);
        assertEq(verifier.nonces(user), 1);
    }

    function test_dataUnavailableFlagAlwaysBlocksEvenWhenToggleOff() public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.blockCriticalGoPlus = false;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.criticalRiskFlags = RiskTypes.FLAG_DATA_UNAVAILABLE;
        a.safetyScore = 0;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.GoPlusRiskBlocked.selector, uint8(0x80)));
        _swap(user, p, a);
    }

    function test_revertsOnLowSafetyScore() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.safetyScore = 59;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SafetyScoreTooLow.selector, 59, 60));
        _swap(user, p, a);
    }

    function test_revertsOnMacroCascadeHalt() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.macroLiq1hUsd = 180_000_000;
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.MacroCascadeHaltActive.selector, 180_000_000, 150_000_000)
        );
        _swap(user, p, a);
    }

    function test_macroHaltTriggersAtExactThreshold() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.macroLiq1hUsd = 150_000_000; // CASCADE_HALT regime starts at exactly $150M
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.MacroCascadeHaltActive.selector, 150_000_000, 150_000_000)
        );
        _swap(user, p, a);

        a.macroLiq1hUsd = 149_999_999;
        _swap(user, p, a);
    }

    function test_revertsOnThinPool() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.poolLiquidityUsd = 49_999;
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.PoolLiquidityTooThin.selector, 49_999, 50_000));
        _swap(user, p, a);
    }

    // ======================================================== verifier errors

    function test_revertsOnExpiredAttestation() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        vm.warp(T0 + 61);
        p.deadline = block.timestamp + 300;
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.AttestationExpired.selector, uint64(T0), T0 + 61));
        _swapSig(user, p, a, sig);
    }

    function test_replayedAttestationReverts() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        _swapSig(user, p, a, sig);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 1, 0));
        _swapSig(user, p, a, sig);
    }

    function test_attestationFromWrongSignerReverts() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, _digest(a));
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _swapSig(user, p, a, abi.encodePacked(r, s, v));
    }

    function test_failedPolicyCheckDoesNotConsumeNonce() public {
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.devSniperBps = 9000;
        vm.expectRevert();
        _swap(user, p, a);
        assertEq(verifier.nonces(user), 0);
    }

    // ============================================================== router

    function test_revertsWhenRouterDeliversLessThanMinimum() public {
        ConfigurableRouter bad = new ConfigurableRouter();
        bad.configure(10_000, 5);
        vm.prank(owner);
        vault.setSwapRouter(address(bad));

        RiskTypes.SwapParams memory p = _params(10e6);
        p.minAmountOut = 10;
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SlippageTooHigh.selector, 5, 10));
        _swap(user, p, a);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT);
    }

    function test_revertsWhenRouterDeliversNothing() public {
        ConfigurableRouter bad = new ConfigurableRouter();
        bad.configure(10_000, 0);
        vm.prank(owner);
        vault.setSwapRouter(address(bad));

        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SlippageTooHigh.selector, 0, 0));
        _swap(user, p, a);
    }

    function test_creditsMeasuredDeltaNotRouterReturnValue() public {
        // Router mints 7 tokenX but reports a different amount; the vault must credit what it received.
        ConfigurableRouter r = new ConfigurableRouter();
        r.configure(10_000, 7);
        vm.prank(owner);
        vault.setSwapRouter(address(r));

        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        assertEq(_swap(user, p, a), 7);
        assertEq(vault.balances(user, address(tokenX)), 7);
    }

    function test_refundsInputTheRouterDidNotPull() public {
        ConfigurableRouter r = new ConfigurableRouter();
        r.configure(5_000, 100); // pulls only half
        vm.prank(owner);
        vault.setSwapRouter(address(r));

        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _swap(user, p, a);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - 5e6);
        assertEq(usdc.balanceOf(address(vault)), USER_DEPOSIT * 2 - 5e6);
        assertEq(usdc.allowance(address(vault), address(r)), 0);
    }

    // ================================================================= fuzz

    function testFuzz_devSniperBoundary(uint16 actual, uint16 maxAllowed) public {
        maxAllowed = uint16(bound(maxAllowed, 0, 10_000));
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxDevSniperBps = maxAllowed;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.devSniperBps = actual;
        if (actual > maxAllowed) {
            vm.expectRevert(
                abi.encodeWithSelector(AegisGuardVault.DevSniperThresholdBreached.selector, actual, maxAllowed)
            );
        }
        _swap(user, p, a);
    }

    function testFuzz_top10Boundary(uint16 actual, uint16 maxAllowed) public {
        maxAllowed = uint16(bound(maxAllowed, 0, 10_000));
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxTop10Bps = maxAllowed;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.top10Bps = actual;
        if (actual > maxAllowed) {
            vm.expectRevert(
                abi.encodeWithSelector(AegisGuardVault.Top10ConcentrationExceeded.selector, actual, maxAllowed)
            );
        }
        _swap(user, p, a);
    }

    function testFuzz_swapCap(uint256 amountIn, uint256 cap) public {
        amountIn = bound(amountIn, 1, USER_DEPOSIT);
        cap = bound(cap, 0, USER_DEPOSIT * 2);
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxSingleSwapUsd = cap;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(amountIn);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        if (amountIn > cap) {
            vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SwapAmountExceedsCap.selector, amountIn, cap));
        }
        _swap(user, p, a);
    }

    function testFuzz_minScore(uint8 actual, uint8 minRequired) public {
        minRequired = uint8(bound(minRequired, 0, 100));
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.minSafetyScore = minRequired;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.safetyScore = actual;
        if (actual < minRequired) {
            vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.SafetyScoreTooLow.selector, actual, minRequired));
        }
        _swap(user, p, a);
    }

    function testFuzz_macroHaltBoundary(uint64 actual, uint64 threshold) public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.maxMacroLiq1hUsd = threshold;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.macroLiq1hUsd = actual;
        if (actual >= threshold) {
            vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.MacroCascadeHaltActive.selector, actual, threshold));
        }
        _swap(user, p, a);
    }

    function testFuzz_poolLiquidityBoundary(uint64 actual, uint64 minRequired) public {
        RiskTypes.RiskPolicy memory pol = _policy();
        pol.minPoolLiquidityUsd = minRequired;
        _setPolicy(user, pol);
        RiskTypes.SwapParams memory p = _params(1e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.poolLiquidityUsd = actual;
        if (actual < minRequired) {
            vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.PoolLiquidityTooThin.selector, actual, minRequired));
        }
        _swap(user, p, a);
    }

    function testFuzz_accountingConservedAcrossSwaps(uint256 amountIn) public {
        amountIn = bound(amountIn, 1, 1_000e6);
        uint256 vaultUsdcBefore = usdc.balanceOf(address(vault));
        RiskTypes.SwapParams memory p = _params(amountIn);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _swap(user, p, a);
        // Input leaves the vault, output enters; user ledger matches real balances.
        assertEq(usdc.balanceOf(address(vault)), vaultUsdcBefore - amountIn);
        assertEq(
            vault.balances(user, address(usdc)) + vault.balances(other, address(usdc)), usdc.balanceOf(address(vault))
        );
        assertEq(vault.balances(user, address(tokenX)), tokenX.balanceOf(address(vault)));
    }
}
