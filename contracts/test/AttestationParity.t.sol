// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CMCRiskVerifier} from "../src/CMCRiskVerifier.sol";
import {RiskTypes} from "../src/libraries/RiskTypes.sol";

/// @notice Solidity half of the EIP-712 parity check (rules.md §4.2). The TypeScript half is
///         `src/lib/risk/eip712.test.ts`. Both assert against `test/fixtures/attestation-parity.json`, which is
///         generated from the TypeScript definition (`bun run parity:generate`). If either struct changes without the
///         other, one of the two tests fails in CI.
contract AttestationParityTest is Test {
    CMCRiskVerifier internal verifier;
    string internal fixture;
    RiskTypes.RiskAttestation internal att;

    function setUp() public {
        fixture = vm.readFile("test/fixtures/attestation-parity.json");
        vm.chainId(vm.parseJsonUint(fixture, ".chainId"));

        address verifyingContract = vm.parseJsonAddress(fixture, ".verifyingContract");
        address relayer = vm.parseJsonAddress(fixture, ".relayer");
        deployCodeTo("CMCRiskVerifier.sol:CMCRiskVerifier", abi.encode(address(this), relayer), verifyingContract);
        verifier = CMCRiskVerifier(verifyingContract);
        verifier.setConsumer(address(this), true);

        att = RiskTypes.RiskAttestation({
            user: vm.parseJsonAddress(fixture, ".message.user"),
            tokenOut: vm.parseJsonAddress(fixture, ".message.tokenOut"),
            devSniperBps: uint16(vm.parseJsonUint(fixture, ".message.devSniperBps")),
            top10Bps: uint16(vm.parseJsonUint(fixture, ".message.top10Bps")),
            criticalRiskFlags: uint8(vm.parseJsonUint(fixture, ".message.criticalRiskFlags")),
            safetyScore: uint8(vm.parseJsonUint(fixture, ".message.safetyScore")),
            macroLiq1hUsd: uint64(vm.parseJsonUint(fixture, ".message.macroLiq1hUsd")),
            poolLiquidityUsd: uint64(vm.parseJsonUint(fixture, ".message.poolLiquidityUsd")),
            issuedAt: uint64(vm.parseJsonUint(fixture, ".message.issuedAt")),
            nonce: vm.parseJsonUint(fixture, ".message.nonce")
        });
    }

    function test_parity_digestMatchesTypeScript() public view {
        bytes32 expected = vm.parseJsonBytes32(fixture, ".digest");
        assertEq(verifier.hashAttestation(att), expected, "Solidity and viem EIP-712 digests diverged");
    }

    function test_parity_typeScriptSignatureIsAccepted() public {
        bytes memory signature = vm.parseJsonBytes(fixture, ".signature");
        vm.warp(att.issuedAt);
        verifier.verifyAndConsume(att, signature);
        assertEq(verifier.nonces(att.user), att.nonce + 1);
    }

    function test_parity_anyFieldChangeBreaksTheDigest() public view {
        bytes32 expected = vm.parseJsonBytes32(fixture, ".digest");
        RiskTypes.RiskAttestation memory tampered = att;
        tampered.safetyScore = att.safetyScore + 1;
        assertTrue(verifier.hashAttestation(tampered) != expected);
    }
}
