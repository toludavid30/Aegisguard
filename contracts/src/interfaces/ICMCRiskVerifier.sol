// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {RiskTypes} from "../libraries/RiskTypes.sol";

/// @title ICMCRiskVerifier
/// @notice Surface of `CMCRiskVerifier` used by the vault.
interface ICMCRiskVerifier {
    /// @notice Verifies `att` against `sig` and consumes the user's nonce. Reverts on any failure.
    /// @param att The attestation to verify.
    /// @param sig Relayer signature over the attestation digest.
    function verifyAndConsume(RiskTypes.RiskAttestation calldata att, bytes calldata sig) external;
}
