// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";

contract CMCRiskVerifierTest is Test {
    CMCRiskVerifier internal verifier;

    uint256 internal relayerKey = 0xA11CE;
    address internal relayer;
    address internal owner = makeAddr("owner");
    address internal consumer = makeAddr("consumer");
    address internal user = makeAddr("user");
    address internal tokenOut = makeAddr("tokenOut");

    uint256 internal constant T0 = 1_700_000_000;

    // Independent re-statement of the schema (does not read it back from the contract under test).
    bytes32 internal constant TYPEHASH = keccak256(
        "RiskAttestation(address user,address tokenOut,uint16 devSniperBps,uint16 top10Bps,uint8 criticalRiskFlags,uint8 safetyScore,uint64 macroLiq1hUsd,uint64 poolLiquidityUsd,uint64 issuedAt,uint256 nonce)"
    );

    event RiskAttestationVerified(
        address indexed user, address indexed tokenOut, uint8 safetyScore, uint64 macroLiq1hUsd, uint256 nonce
    );
    event RelayerUpdated(address indexed previousRelayer, address indexed newRelayer);
    event ConsumerUpdated(address indexed consumer, bool allowed);

    function setUp() public {
        vm.warp(T0);
        relayer = vm.addr(relayerKey);
        verifier = new CMCRiskVerifier(owner, relayer);
        vm.prank(owner);
        verifier.setConsumer(consumer, true);
    }

    // ---------------------------------------------------------------- helpers

    function _att(uint256 nonce) internal view returns (RiskTypes.RiskAttestation memory) {
        return RiskTypes.RiskAttestation({
            user: user,
            tokenOut: tokenOut,
            devSniperBps: 420,
            top10Bps: 3100,
            criticalRiskFlags: 0,
            safetyScore: 82,
            macroLiq1hUsd: 42_800_000,
            poolLiquidityUsd: 1_250_000,
            issuedAt: uint64(block.timestamp),
            nonce: nonce
        });
    }

    function _domainSeparator() internal view returns (bytes32) {
        return keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("AegisGuard"),
                keccak256("1"),
                block.chainid,
                address(verifier)
            )
        );
    }

    function _digest(RiskTypes.RiskAttestation memory a) internal view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                TYPEHASH,
                a.user,
                a.tokenOut,
                a.devSniperBps,
                a.top10Bps,
                a.criticalRiskFlags,
                a.safetyScore,
                a.macroLiq1hUsd,
                a.poolLiquidityUsd,
                a.issuedAt,
                a.nonce
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", _domainSeparator(), structHash));
    }

    function _sign(RiskTypes.RiskAttestation memory a, uint256 key) internal view returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, _digest(a));
        return abi.encodePacked(r, s, v);
    }

    function _verify(RiskTypes.RiskAttestation memory a, bytes memory sig) internal {
        vm.prank(consumer);
        verifier.verifyAndConsume(a, sig);
    }

    // ------------------------------------------------------------ construction

    function test_constructorSetsState() public view {
        assertEq(verifier.owner(), owner);
        assertEq(verifier.trustedRelayer(), relayer);
        assertEq(verifier.MAX_ATTESTATION_AGE(), 60);
        assertEq(verifier.RISK_ATTESTATION_TYPEHASH(), TYPEHASH);
    }

    function test_constructorRevertsOnZeroRelayer() public {
        vm.expectRevert(CMCRiskVerifier.ZeroAddress.selector);
        new CMCRiskVerifier(owner, address(0));
    }

    function test_domainIsAegisGuardV1() public view {
        (, string memory name, string memory version, uint256 chainId, address verifyingContract,,) =
            verifier.eip712Domain();
        assertEq(name, "AegisGuard");
        assertEq(version, "1");
        assertEq(chainId, block.chainid);
        assertEq(verifyingContract, address(verifier));
    }

    // -------------------------------------------------------------- hashing

    function test_hashAttestationMatchesIndependentDigest() public view {
        RiskTypes.RiskAttestation memory a = _att(0);
        assertEq(verifier.hashAttestation(a), _digest(a));
    }

    // ------------------------------------------------------------ happy path

    function test_verifyAndConsumeHappyPath() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);

        vm.expectEmit(true, true, false, true, address(verifier));
        emit RiskAttestationVerified(user, tokenOut, 82, 42_800_000, 0);
        _verify(a, sig);

        assertEq(verifier.nonces(user), 1);
    }

    function test_sequentialNonces() public {
        for (uint256 i; i < 3; ++i) {
            RiskTypes.RiskAttestation memory a = _att(i);
            _verify(a, _sign(a, relayerKey));
            assertEq(verifier.nonces(user), i + 1);
        }
    }

    function test_noncesAreIndependentPerUser() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        _verify(a, _sign(a, relayerKey));

        RiskTypes.RiskAttestation memory b = _att(0);
        b.user = makeAddr("other");
        _verify(b, _sign(b, relayerKey));

        assertEq(verifier.nonces(user), 1);
        assertEq(verifier.nonces(b.user), 1);
    }

    // ---------------------------------------------------------- custom errors

    function test_revertsUnauthorizedConsumer() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.expectRevert(CMCRiskVerifier.UnauthorizedConsumer.selector);
        verifier.verifyAndConsume(a, sig);
        assertEq(verifier.nonces(user), 0);
    }

    function test_revertsAfterConsumerRemoved() public {
        vm.prank(owner);
        verifier.setConsumer(consumer, false);
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.expectRevert(CMCRiskVerifier.UnauthorizedConsumer.selector);
        _verify(a, sig);
    }

    function test_revertsAttestationExpired() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.warp(T0 + 61);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.AttestationExpired.selector, uint64(T0), T0 + 61));
        _verify(a, sig);
    }

    function test_attestationAtExactly60SecondsPasses() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.warp(T0 + 60);
        _verify(a, sig);
        assertEq(verifier.nonces(user), 1);
    }

    function testFuzz_ageBoundary(uint32 age) public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.warp(T0 + age);
        if (age > 60) {
            vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.AttestationExpired.selector, uint64(T0), T0 + age));
            _verify(a, sig);
        } else {
            _verify(a, sig);
            assertEq(verifier.nonces(user), 1);
        }
    }

    function test_revertsAttestationFromFuture() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        a.issuedAt = uint64(T0 + 1);
        bytes memory sig = _sign(a, relayerKey);
        vm.expectRevert(CMCRiskVerifier.AttestationFromFuture.selector);
        _verify(a, sig);
    }

    function test_revertsSignatureFromNonRelayer() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, 0xBAD);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, sig);
    }

    function test_revertsMalformedSignature() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, hex"1234");
    }

    function test_revertsEmptySignature() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, "");
    }

    function test_revertsInvalidNonceTooHigh() public {
        RiskTypes.RiskAttestation memory a = _att(5);
        bytes memory sig = _sign(a, relayerKey);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 0, 5));
        _verify(a, sig);
    }

    function test_replayOfSameSignatureReverts() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        _verify(a, sig);

        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 1, 0));
        _verify(a, sig);
        assertEq(verifier.nonces(user), 1);
    }

    function test_skippingAheadOfSequenceReverts() public {
        RiskTypes.RiskAttestation memory a1 = _att(1);
        bytes memory sig1 = _sign(a1, relayerKey);
        vm.expectRevert(abi.encodeWithSelector(CMCRiskVerifier.InvalidNonce.selector, 0, 1));
        _verify(a1, sig1);

        // Consuming nonce 0 first unlocks nonce 1.
        RiskTypes.RiskAttestation memory a0 = _att(0);
        _verify(a0, _sign(a0, relayerKey));
        _verify(a1, sig1);
        assertEq(verifier.nonces(user), 2);
    }

    function test_chainIdMismatchInvalidatesSignature() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.chainId(block.chainid + 1);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, sig);
    }

    function test_signatureForOtherVerifierIsRejected() public {
        CMCRiskVerifier other = new CMCRiskVerifier(owner, relayer);
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes32 otherDigest = other.hashAttestation(a);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(relayerKey, otherDigest);
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, abi.encodePacked(r, s, v));
    }

    // ------------------------------------------------------------ tampering

    /// @dev Mutates exactly one of the 10 signed fields (index 0..9) to a different value.
    function _tamper(RiskTypes.RiskAttestation memory a, uint8 which) internal pure {
        unchecked {
            if (which == 0) a.user = address(uint160(a.user) + 1);
            else if (which == 1) a.tokenOut = address(uint160(a.tokenOut) + 1);
            else if (which == 2) a.devSniperBps += 1;
            else if (which == 3) a.top10Bps += 1;
            else if (which == 4) a.criticalRiskFlags += 1;
            else if (which == 5) a.safetyScore += 1;
            else if (which == 6) a.macroLiq1hUsd += 1;
            else if (which == 7) a.poolLiquidityUsd += 1;
            else if (which == 8) a.issuedAt -= 1; // stays inside the freshness window
            else a.nonce += 1;
        }
    }

    function testFuzz_tamperingAnyFieldInvalidatesSignature(uint256 seed, uint8 whichRaw) public {
        RiskTypes.RiskAttestation memory a = RiskTypes.RiskAttestation({
            user: address(uint160(uint256(keccak256(abi.encode(seed, "user"))))),
            tokenOut: address(uint160(uint256(keccak256(abi.encode(seed, "tokenOut"))))),
            devSniperBps: uint16(uint256(keccak256(abi.encode(seed, "dev")))),
            top10Bps: uint16(uint256(keccak256(abi.encode(seed, "top10")))),
            criticalRiskFlags: uint8(uint256(keccak256(abi.encode(seed, "flags")))),
            safetyScore: uint8(uint256(keccak256(abi.encode(seed, "score")))),
            macroLiq1hUsd: uint64(uint256(keccak256(abi.encode(seed, "macro")))),
            poolLiquidityUsd: uint64(uint256(keccak256(abi.encode(seed, "pool")))),
            issuedAt: uint64(T0),
            nonce: 0
        });
        bytes memory sig = _sign(a, relayerKey);

        RiskTypes.RiskAttestation memory t = RiskTypes.RiskAttestation(
            a.user,
            a.tokenOut,
            a.devSniperBps,
            a.top10Bps,
            a.criticalRiskFlags,
            a.safetyScore,
            a.macroLiq1hUsd,
            a.poolLiquidityUsd,
            a.issuedAt,
            a.nonce
        );
        _tamper(t, whichRaw % 10);

        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(t, sig);

        // The untampered attestation is still accepted with the same signature.
        _verify(a, sig);
    }

    // ------------------------------------------------------------ admin

    function test_setRelayerUpdatesAndEmits() public {
        address next = makeAddr("nextRelayer");
        vm.expectEmit(true, true, false, false, address(verifier));
        emit RelayerUpdated(relayer, next);
        vm.prank(owner);
        verifier.setRelayer(next);
        assertEq(verifier.trustedRelayer(), next);
    }

    function test_oldRelayerSignatureRejectedAfterRotation() public {
        RiskTypes.RiskAttestation memory a = _att(0);
        bytes memory sig = _sign(a, relayerKey);
        vm.prank(owner);
        verifier.setRelayer(makeAddr("nextRelayer"));
        vm.expectRevert(CMCRiskVerifier.InvalidRelayerSignature.selector);
        _verify(a, sig);
    }

    function test_setRelayerRevertsOnZeroAddress() public {
        vm.prank(owner);
        vm.expectRevert(CMCRiskVerifier.ZeroAddress.selector);
        verifier.setRelayer(address(0));
    }

    function test_setConsumerRevertsOnZeroAddress() public {
        vm.prank(owner);
        vm.expectRevert(CMCRiskVerifier.ZeroAddress.selector);
        verifier.setConsumer(address(0), true);
    }

    function test_setConsumerEmitsAndUpdates() public {
        address vault = makeAddr("vault");
        vm.expectEmit(true, false, false, true, address(verifier));
        emit ConsumerUpdated(vault, true);
        vm.prank(owner);
        verifier.setConsumer(vault, true);
        assertTrue(verifier.consumers(vault));
    }

    function test_adminFunctionsAreOwnerOnly() public {
        vm.startPrank(user);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        verifier.setRelayer(makeAddr("x"));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        verifier.setConsumer(makeAddr("x"), true);
        vm.stopPrank();
    }
}
