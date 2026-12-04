// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AgentBudgetGuard} from "../src/AgentBudgetGuard.sol";
import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";
import {VaultBase} from "./helpers/VaultBase.sol";
import {ConfigurableRouter} from "./helpers/AttackMocks.sol";

/// @dev NOTE: build attestations (they read verifier nonces) BEFORE `vm.expectRevert`.
contract AgentBudgetGuardTest is VaultBase {
    AgentBudgetGuard internal guardC;
    address internal agent = makeAddr("agent");

    uint256 internal constant TOTAL = 500e6;
    uint256 internal constant PER_TX = 100e6;
    uint64 internal constant DURATION = 1 days;

    event AgentBudgetGranted(
        address indexed owner,
        address indexed agent,
        address indexed token,
        uint256 totalBudget,
        uint256 maxPerTxAmount,
        uint64 expiresAt
    );
    event AgentBudgetRevoked(address indexed owner, address indexed agent);
    event AgentSwapExecuted(
        address indexed owner,
        address indexed agent,
        address indexed token,
        uint256 amountIn,
        uint256 spentAmount,
        uint256 amountOut
    );

    function setUp() public override {
        super.setUp();
        guardC = new AgentBudgetGuard(vault);
        vm.prank(owner);
        vault.setTrustedAgentGuard(address(guardC));
        _grant(user, agent, TOTAL, PER_TX, DURATION);
    }

    // ---------------------------------------------------------------- helpers

    function _grant(address who, address agent_, uint256 total, uint256 perTx, uint64 duration) internal {
        vm.prank(who);
        guardC.grantAgentBudget(agent_, address(usdc), total, perTx, duration);
    }

    function _agentSwap(
        address caller,
        address fundOwner,
        RiskTypes.SwapParams memory p,
        RiskTypes.RiskAttestation memory a
    ) internal returns (uint256) {
        bytes memory sig = _sign(a);
        vm.prank(caller);
        return guardC.executeAgentSwap(fundOwner, p, a, sig);
    }

    function _spent(address fundOwner, address agent_) internal view returns (uint256) {
        return guardC.getGrant(fundOwner, agent_).spentAmount;
    }

    // ------------------------------------------------------------ construction

    function test_constructorSetsVault() public view {
        assertEq(address(guardC.VAULT()), address(vault));
        assertEq(guardC.MAX_GRANT_DURATION(), 30 days);
    }

    function test_constructorRevertsOnZeroVault() public {
        vm.expectRevert(AgentBudgetGuard.ZeroAddress.selector);
        new AgentBudgetGuard(AegisGuardVault(address(0)));
    }

    // ------------------------------------------------------------------ grants

    function test_grantStoresFieldsAndEmits() public {
        vm.expectEmit(true, true, true, true, address(guardC));
        emit AgentBudgetGranted(other, agent, address(usdc), TOTAL, PER_TX, uint64(T0 + DURATION));
        _grant(other, agent, TOTAL, PER_TX, DURATION);

        AgentBudgetGuard.AgentGrant memory g = guardC.getGrant(other, agent);
        assertEq(g.owner, other);
        assertEq(g.token, address(usdc));
        assertEq(g.totalBudget, TOTAL);
        assertEq(g.spentAmount, 0);
        assertEq(g.maxPerTxAmount, PER_TX);
        assertEq(g.expiresAt, T0 + DURATION);
        assertTrue(g.active);
    }

    function test_grantAtMaximumDurationIsAccepted() public {
        _grant(other, agent, TOTAL, PER_TX, 30 days);
        assertEq(guardC.getGrant(other, agent).expiresAt, T0 + 30 days);
    }

    function test_regrantOverwritesAndResetsSpent() public {
        RiskTypes.SwapParams memory p = _params(60e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 60e6);

        _grant(user, agent, 900e6, 200e6, 2 days);
        AgentBudgetGuard.AgentGrant memory g = guardC.getGrant(user, agent);
        assertEq(g.spentAmount, 0);
        assertEq(g.totalBudget, 900e6);
        assertEq(g.maxPerTxAmount, 200e6);
        assertEq(g.expiresAt, T0 + 2 days);
    }

    function test_regrantReactivatesRevokedGrant() public {
        vm.prank(user);
        guardC.revokeAgentBudget(agent);
        _grant(user, agent, TOTAL, PER_TX, DURATION);
        assertTrue(guardC.getGrant(user, agent).active);
    }

    function test_grantRevertsOnInvalidParams() public {
        vm.startPrank(user);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(address(0), address(usdc), TOTAL, PER_TX, DURATION);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(0), TOTAL, PER_TX, DURATION);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(usdc), 0, PER_TX, DURATION);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(usdc), TOTAL, 0, DURATION);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(usdc), TOTAL, TOTAL + 1, DURATION);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(usdc), TOTAL, PER_TX, 0);
        vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        guardC.grantAgentBudget(agent, address(usdc), TOTAL, PER_TX, 30 days + 1);
        vm.stopPrank();
    }

    function test_grantsAreKeyedByOwnerAndAgent() public {
        address agent2 = makeAddr("agent2");
        _grant(other, agent, 10e6, 5e6, 1 days);
        _grant(user, agent2, 20e6, 10e6, 1 days);
        assertEq(guardC.getGrant(user, agent).totalBudget, TOTAL);
        assertEq(guardC.getGrant(other, agent).totalBudget, 10e6);
        assertEq(guardC.getGrant(user, agent2).totalBudget, 20e6);
    }

    // ----------------------------------------------------------------- revoke

    function test_revokeDeactivatesAndEmits() public {
        vm.expectEmit(true, true, false, false, address(guardC));
        emit AgentBudgetRevoked(user, agent);
        vm.prank(user);
        guardC.revokeAgentBudget(agent);
        assertFalse(guardC.getGrant(user, agent).active);
    }

    function test_revokeRevertsWithoutActiveGrant() public {
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        vm.prank(user);
        guardC.revokeAgentBudget(makeAddr("nobody"));

        vm.startPrank(user);
        guardC.revokeAgentBudget(agent);
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        guardC.revokeAgentBudget(agent);
        vm.stopPrank();
    }

    function test_revokeMidSessionBlocksFurtherSpend() public {
        RiskTypes.SwapParams memory p = _params(40e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _agentSwap(agent, user, p, a);

        vm.prank(user);
        guardC.revokeAgentBudget(agent);

        RiskTypes.RiskAttestation memory a2 = _att(user, address(tokenX));
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        _agentSwap(agent, user, p, a2);
        assertEq(_spent(user, agent), 40e6);
    }

    function test_onlyOwnerCanRevokeTheirGrant() public {
        // A stranger revoking `agent` only touches the stranger's own (nonexistent) grant.
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        vm.prank(stranger);
        guardC.revokeAgentBudget(agent);
        assertTrue(guardC.getGrant(user, agent).active);
    }

    // ------------------------------------------------------------- agent swaps

    function test_agentSwapHappyPathAgainstRealVault() public {
        RiskTypes.SwapParams memory p = _params(50e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));

        vm.expectEmit(true, true, true, true, address(guardC));
        emit AgentSwapExecuted(user, agent, address(usdc), 50e6, 50e6, 100e18);
        uint256 out = _agentSwap(agent, user, p, a);

        assertEq(out, 100e18);
        assertEq(_spent(user, agent), 50e6);
        assertEq(vault.balances(user, address(usdc)), USER_DEPOSIT - 50e6);
        assertEq(vault.balances(user, address(tokenX)), 100e18);
        assertEq(vault.balances(agent, address(tokenX)), 0);
        assertEq(verifier.nonces(user), 1);
    }

    function test_agentSwapRevertsWithoutGrant() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        _agentSwap(stranger, user, p, a);
    }

    function test_agentCannotSpendAnotherOwnersGrant() public {
        // `other` never granted `agent`; the grant from `user` must not apply.
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(other, address(tokenX));
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        _agentSwap(agent, other, p, a);
        assertEq(vault.balances(other, address(usdc)), USER_DEPOSIT);
    }

    function test_otherAgentCannotUseGrant() public {
        address agent2 = makeAddr("agent2");
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        _agentSwap(agent2, user, p, a);
    }

    function test_agentSwapRevertsAfterExpiry() public {
        vm.warp(T0 + DURATION + 1);
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(
            abi.encodeWithSelector(AgentBudgetGuard.GrantExpired.selector, uint64(T0 + DURATION), T0 + DURATION + 1)
        );
        _agentSwap(agent, user, p, a);
    }

    function test_agentSwapStillWorksAtExactExpiry() public {
        vm.warp(T0 + DURATION);
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 10e6);
    }

    function test_agentSwapRevertsOnTokenMismatch() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        p.tokenIn = address(tokenY);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AgentBudgetGuard.TokenMismatch.selector, address(usdc), address(tokenY)));
        _agentSwap(agent, user, p, a);
    }

    function test_agentSwapRevertsAbovePerTxCap() public {
        RiskTypes.SwapParams memory p = _params(PER_TX + 1);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AgentBudgetGuard.PerTxCapExceeded.selector, PER_TX + 1, PER_TX));
        _agentSwap(agent, user, p, a);
    }

    function test_agentSwapRevertsWhenBudgetExhausted() public {
        for (uint256 i; i < 5; ++i) {
            RiskTypes.SwapParams memory p = _params(PER_TX);
            RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
            _agentSwap(agent, user, p, a);
        }
        assertEq(_spent(user, agent), TOTAL);

        RiskTypes.SwapParams memory p2 = _params(1);
        RiskTypes.RiskAttestation memory a2 = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AgentBudgetGuard.BudgetExceeded.selector, 1, 0));
        _agentSwap(agent, user, p2, a2);
    }

    function test_budgetExceededReportsRemaining() public {
        _grant(user, agent, 150e6, 100e6, DURATION);
        RiskTypes.SwapParams memory p = _params(100e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        _agentSwap(agent, user, p, a);

        RiskTypes.SwapParams memory p2 = _params(60e6);
        RiskTypes.RiskAttestation memory a2 = _att(user, address(tokenX));
        vm.expectRevert(abi.encodeWithSelector(AgentBudgetGuard.BudgetExceeded.selector, 60e6, 50e6));
        _agentSwap(agent, user, p2, a2);
    }

    // ------------------------------------------- vault rules still apply

    function test_vaultRevertLeavesSpentUnchanged() public {
        RiskTypes.SwapParams memory p = _params(50e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.devSniperBps = 2840; // breaches the owner's 15% cap
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.DevSniperThresholdBreached.selector, 2840, 1500));
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 0);
        assertEq(verifier.nonces(user), 0);
    }

    function test_agentCannotBypassOwnersMacroHalt() public {
        RiskTypes.SwapParams memory p = _params(50e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        a.macroLiq1hUsd = 200_000_000;
        vm.expectRevert(
            abi.encodeWithSelector(AegisGuardVault.MacroCascadeHaltActive.selector, 200_000_000, 150_000_000)
        );
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 0);
    }

    function test_revertsWhenGuardIsNotTheVaultsTrustedGuard() public {
        vm.prank(owner);
        vault.setTrustedAgentGuard(address(0));
        RiskTypes.SwapParams memory p = _params(50e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 0);
    }

    function test_agentCannotSwapWhenAttestationIsForAnotherUser() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(other, address(tokenX));
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 0);
    }

    function test_replayedAttestationRevertsAndSpendIsNotDoubleBooked() public {
        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        vm.prank(agent);
        guardC.executeAgentSwap(user, p, a, sig);

        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 1, 0));
        vm.prank(agent);
        guardC.executeAgentSwap(user, p, a, sig);
        assertEq(_spent(user, agent), 10e6);
    }

    function test_routerCannotReenterGuard() public {
        ConfigurableRouter r = new ConfigurableRouter();
        r.configure(10_000, 1e18);
        RiskTypes.SwapParams memory inner = _params(1e6);
        RiskTypes.RiskAttestation memory innerAtt = _att(user, address(tokenX));
        innerAtt.nonce = 1;
        r.setReenter(
            address(guardC), abi.encodeCall(AgentBudgetGuard.executeAgentSwap, (user, inner, innerAtt, _sign(innerAtt)))
        );
        vm.prank(owner);
        vault.setSwapRouter(address(r));

        RiskTypes.SwapParams memory p = _params(10e6);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        _agentSwap(agent, user, p, a);
        assertEq(_spent(user, agent), 0);
    }

    // ------------------------------------------------------------------- fuzz

    /// @dev Any sequence of agent spends keeps spent <= total and <= what actually succeeded.
    function testFuzz_budgetNeverExceeded(uint256 total, uint256 perTx, uint256 seed) public {
        total = bound(total, 1e6, 5_000e6);
        perTx = bound(perTx, 1e6, total);
        _grant(user, agent, total, perTx, DURATION);

        // Owner policy cap is $1,000; keep deposits ample.
        uint256 expectedSpent;
        for (uint256 i; i < 8; ++i) {
            uint256 amount = bound(uint256(keccak256(abi.encode(seed, i))), 1, 1_500e6);
            RiskTypes.SwapParams memory p = _params(amount);
            RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
            bytes memory sig = _sign(a);

            bool shouldPass = amount <= perTx && amount <= total - expectedSpent && amount <= 1_000e6;
            vm.prank(agent);
            try guardC.executeAgentSwap(user, p, a, sig) {
                assertTrue(shouldPass, "swap succeeded but should have reverted");
                expectedSpent += amount;
            } catch {
                assertFalse(shouldPass, "swap reverted but should have succeeded");
            }
            assertLe(_spent(user, agent), total);
            assertEq(_spent(user, agent), expectedSpent);
        }
    }

    function testFuzz_perTxAndBudgetBoundaries(uint256 amount) public {
        amount = bound(amount, 1, 2 * TOTAL);
        RiskTypes.SwapParams memory p = _params(amount);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        if (amount > PER_TX) {
            vm.expectRevert(abi.encodeWithSelector(AgentBudgetGuard.PerTxCapExceeded.selector, amount, PER_TX));
        }
        _agentSwap(agent, user, p, a);
    }

    function testFuzz_grantParamValidation(uint256 total, uint256 perTx, uint64 duration) public {
        bool valid = total != 0 && perTx != 0 && perTx <= total && duration != 0 && duration <= 30 days;
        if (!valid) vm.expectRevert(AgentBudgetGuard.InvalidGrantParams.selector);
        vm.prank(other);
        guardC.grantAgentBudget(agent, address(usdc), total, perTx, duration);
    }
}
