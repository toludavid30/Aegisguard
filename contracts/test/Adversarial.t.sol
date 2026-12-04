// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AegisGuardVault} from "../src/AegisGuardVault.sol";
import {AgentBudgetGuard} from "../src/AgentBudgetGuard.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {ICMCRiskVerifier} from "../src/interfaces/ICMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";
import {VaultBase} from "./helpers/VaultBase.sol";

/// @dev Task 4.1 re-verification: each attack an adversary would actually try against the signed-attestation flow.
contract AdversarialTest is VaultBase {
    AgentBudgetGuard internal guardContract;
    address internal agent = makeAddr("agent");

    // secp256k1 group order, used to build the malleated twin of a valid signature.
    uint256 internal constant N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141;

    function setUp() public override {
        super.setUp();
        guardContract = new AgentBudgetGuard(vault);
        vm.prank(owner);
        vault.setTrustedAgentGuard(address(guardContract));
    }

    // ----------------------------------------------------------- replay

    function test_replay_sameSignatureCannotBeUsedTwice() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        _swapSig(user, _params(10e6), a, sig);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 1, 0));
        _swapSig(user, _params(10e6), a, sig);
    }

    function test_replay_viaAgentGuardAfterDirectUse() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        _swapSig(user, _params(10e6), a, sig);
        vm.prank(user);
        guardContract.grantAgentBudget(agent, address(usdc), 100e6, 50e6, 1 hours);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 1, 0));
        vm.prank(agent);
        guardContract.executeAgentSwap(user, _params(10e6), a, sig);
    }

    // --------------------------------------------- front-running and theft

    function test_stolenAttestationIsUselessToAnotherAccount() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        // The attacker saw `a` and `sig` in the mempool and calls first, spending from their OWN balance.
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swapSig(other, _params(10e6), a, sig);
        // The victim's own call still works, so the attacker cannot even grief the nonce.
        _swapSig(user, _params(10e6), a, sig);
    }

    function test_stolenAttestationCannotDrainTheVictimThroughTheGuardPath() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        vm.prank(other);
        guardContract.grantAgentBudget(agent, address(usdc), 100e6, 50e6, 1 hours);
        // `agent` holds a grant from `other`, then tries to spend the VICTIM's funds with the victim's attestation.
        vm.expectRevert(AgentBudgetGuard.NoActiveGrant.selector);
        vm.prank(agent);
        guardContract.executeAgentSwap(user, _params(10e6), a, sig);
        // And a grant from `other` cannot be paired with an attestation for `user`.
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        vm.prank(agent);
        guardContract.executeAgentSwap(other, _params(10e6), a, sig);
    }

    function test_nobodyButTheGuardCanSpendAnotherUsersBalance() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        for (uint256 i = 0; i < 3; i++) {
            address who = i == 0 ? other : i == 1 ? user : owner;
            vm.expectRevert(AegisGuardVault.NotTrustedAgentGuard.selector);
            vm.prank(who);
            vault.executeProtectedSwapFor(user, _params(10e6), a, sig);
        }
    }

    // ------------------------------------------------------ cross-token

    function test_attestationForOneTokenCannotBuyAnother() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        RiskTypes.SwapParams memory p = _params(10e6);
        p.tokenOut = address(tokenY);
        vm.expectRevert(AegisGuardVault.AttestationBindingMismatch.selector);
        _swap(user, p, a);
    }

    // ------------------------------------------------- signature forgery

    function test_highSMalleatedTwinOfAValidSignatureIsRejected() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(relayerKey, _digest(a));
        bytes memory twin = abi.encodePacked(r, bytes32(N - uint256(s)), v == 27 ? uint8(28) : uint8(27));
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _swapSig(user, _params(10e6), a, twin);
    }

    function test_signatureFromAnyoneButTheRelayerIsRejected() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBADBAD, _digest(a));
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _swapSig(user, _params(10e6), a, abi.encodePacked(r, s, v));
    }

    function test_signatureMadeForAnotherVerifierDeploymentDoesNotWorkHere() public {
        CMCRiskVerifier twin = new CMCRiskVerifier(owner, relayer);
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes32 domain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("AegisGuard"),
                keccak256("1"),
                block.chainid,
                address(twin)
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domain, keccak256(abi.encode(TYPEHASH, a))));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(relayerKey, digest);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _swapSig(user, _params(10e6), a, abi.encodePacked(r, s, v));
    }

    function testFuzz_garbageSignaturesNeverVerify(bytes calldata junk) public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _swapSig(user, _params(10e6), a, junk);
    }

    // ------------------------------------------------------ nonce games

    function test_aFailedSwapDoesNotBurnTheNonce_andNonceCannotBeSkipped() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        RiskTypes.SwapParams memory p = _params(10e6);
        p.tokenIn = address(tokenY); // not an allowed input token, so the swap reverts
        vm.expectRevert(abi.encodeWithSelector(AegisGuardVault.InputTokenNotAllowed.selector, address(tokenY)));
        _swap(user, p, a);
        assertEq(verifier.nonces(user), 0);
        RiskTypes.RiskAttestation memory skip = _att(user, address(tokenX));
        skip.nonce = 5;
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 0, 5));
        _swap(user, _params(10e6), skip);
    }

    function test_nobodyCanBurnAUsersNonceThroughTheVerifierDirectly() public {
        RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
        bytes memory sig = _sign(a);
        vm.expectRevert(CMCRiskVerifier.UnauthorizedConsumer.selector);
        vm.prank(stranger);
        ICMCRiskVerifier(address(verifier)).verifyAndConsume(a, sig);
        assertEq(verifier.nonces(user), 0);
    }

    // ------------------------------------------------------ time windows

    function test_expiredAndFutureAttestationsFailAtTheVault() public {
        RiskTypes.RiskAttestation memory old = _att(user, address(tokenX));
        bytes memory oldSig = _sign(old);
        vm.warp(block.timestamp + 61);
        vm.expectRevert();
        _swapSig(user, _params(10e6), old, oldSig);

        RiskTypes.RiskAttestation memory future = _att(user, address(tokenX));
        future.issuedAt = uint64(block.timestamp + 5);
        vm.expectRevert(CMCRiskVerifier.AttestationFromFuture.selector);
        _swap(user, _params(10e6), future);
    }

    // -------------------------------------------- the guard cannot overspend

    function testFuzz_agentSpendNeverExceedsGrantOrOwnerCap(uint256 budget, uint256 perTx, uint8 tries) public {
        budget = bound(budget, 1e6, 5_000e6);
        perTx = bound(perTx, 1e6, budget);
        vm.prank(user);
        guardContract.grantAgentBudget(agent, address(usdc), budget, perTx, 1 hours);
        uint256 spent;
        for (uint256 i = 0; i < bound(tries, 1, 12); i++) {
            uint256 amount = bound(uint256(keccak256(abi.encode(budget, perTx, i))), 1e6, 1_500e6);
            RiskTypes.RiskAttestation memory a = _att(user, address(tokenX));
            bytes memory sig = _sign(a);
            vm.prank(agent);
            try guardContract.executeAgentSwap(user, _params(amount), a, sig) {
                spent += amount;
            } catch {}
            assertLe(spent, budget, "agent exceeded its budget");
            assertLe(spent, USER_DEPOSIT, "agent exceeded the owner's funds");
        }
        assertEq(guardContract.getGrant(user, agent).spentAmount, spent);
    }
}
