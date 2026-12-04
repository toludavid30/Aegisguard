// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ICMCRiskVerifier} from "./interfaces/ICMCRiskVerifier.sol";
import {RiskTypes} from "./libraries/RiskTypes.sol";

/// @title CMCRiskVerifier
/// @notice Verifies short-lived EIP-712 risk attestations signed by the trusted relayer from live
///         CoinMarketCap data, and consumes their per-user sequential nonces.
/// @dev Only owner-allowlisted consumers (the vault) may call `verifyAndConsume`; otherwise anyone
///      could burn a user's nonce. The domain is `{name: "AegisGuard", version: "1", chainId, verifyingContract}`.
contract CMCRiskVerifier is ICMCRiskVerifier, EIP712, Ownable {
    /// @notice Maximum age of an attestation in seconds. Fixed at deploy time; no setter exists.
    uint256 public constant MAX_ATTESTATION_AGE = 60;

    /// @notice EIP-712 typehash over the exact 10 `RiskAttestation` fields, in order.
    bytes32 public constant RISK_ATTESTATION_TYPEHASH = keccak256(
        "RiskAttestation(address user,address tokenOut,uint16 devSniperBps,uint16 top10Bps,uint8 criticalRiskFlags,uint8 safetyScore,uint64 macroLiq1hUsd,uint64 poolLiquidityUsd,uint64 issuedAt,uint256 nonce)"
    );

    /// @notice Address whose signatures are accepted as risk attestations.
    address public trustedRelayer;

    /// @notice Next expected attestation nonce per user.
    mapping(address user => uint256 nonce) public nonces;

    /// @notice Contracts allowed to call `verifyAndConsume`.
    mapping(address consumer => bool allowed) public consumers;

    /// @notice Emitted when the trusted relayer changes.
    event RelayerUpdated(address indexed previousRelayer, address indexed newRelayer);
    /// @notice Emitted when a consumer is added or removed.
    event ConsumerUpdated(address indexed consumer, bool allowed);
    /// @notice Emitted after an attestation passes every check and its nonce is consumed.
    event RiskAttestationVerified(
        address indexed user, address indexed tokenOut, uint8 safetyScore, uint64 macroLiq1hUsd, uint256 nonce
    );

    error AttestationExpired(uint64 issuedAt, uint256 currentTimestamp);
    error AttestationFromFuture();
    error InvalidRelayerSignature();
    error InvalidNonce(uint256 expected, uint256 got);
    error UnauthorizedConsumer();
    error ZeroAddress();

    modifier onlyConsumer() {
        if (!consumers[msg.sender]) revert UnauthorizedConsumer();
        _;
    }

    /// @param initialOwner Account that administers the relayer and consumer allowlist.
    /// @param relayer Initial trusted relayer (signer of attestations).
    constructor(address initialOwner, address relayer) EIP712("AegisGuard", "1") Ownable(initialOwner) {
        if (relayer == address(0)) revert ZeroAddress();
        trustedRelayer = relayer;
        emit RelayerUpdated(address(0), relayer);
    }

    /// @notice Replaces the trusted relayer.
    /// @param relayer New relayer address (non-zero).
    function setRelayer(address relayer) external onlyOwner {
        if (relayer == address(0)) revert ZeroAddress();
        emit RelayerUpdated(trustedRelayer, relayer);
        trustedRelayer = relayer;
    }

    /// @notice Adds or removes a contract allowed to consume attestations.
    /// @param consumer Consumer address (non-zero).
    /// @param allowed Whether the consumer is allowed.
    function setConsumer(address consumer, bool allowed) external onlyOwner {
        if (consumer == address(0)) revert ZeroAddress();
        consumers[consumer] = allowed;
        emit ConsumerUpdated(consumer, allowed);
    }

    /// @notice Returns the EIP-712 digest the relayer must sign for `att`.
    /// @param att The attestation to hash.
    /// @return The typed-data digest, including the domain separator.
    function hashAttestation(RiskTypes.RiskAttestation calldata att) external view returns (bytes32) {
        return _hashAttestation(att);
    }

    /// @inheritdoc ICMCRiskVerifier
    /// @dev Order: freshness, relayer signature, nonce, then state change (checks-effects). Callable only by consumers.
    /// @param att The attestation to verify.
    /// @param sig 65-byte relayer signature over `hashAttestation(att)`.
    function verifyAndConsume(RiskTypes.RiskAttestation calldata att, bytes calldata sig)
        external
        override
        onlyConsumer
    {
        if (att.issuedAt > block.timestamp) revert AttestationFromFuture();
        if (block.timestamp > uint256(att.issuedAt) + MAX_ATTESTATION_AGE) {
            revert AttestationExpired(att.issuedAt, block.timestamp);
        }

        // slither-disable-next-line unused-return
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(_hashAttestation(att), sig);
        if (err != ECDSA.RecoverError.NoError || signer != trustedRelayer) revert InvalidRelayerSignature();

        uint256 expected = nonces[att.user];
        if (att.nonce != expected) revert InvalidNonce(expected, att.nonce);
        nonces[att.user] = expected + 1;

        emit RiskAttestationVerified(att.user, att.tokenOut, att.safetyScore, att.macroLiq1hUsd, att.nonce);
    }

    function _hashAttestation(RiskTypes.RiskAttestation calldata att) internal view returns (bytes32) {
        // All fields are static types, so ABI-encoding the struct inline equals encoding its 10 fields in order.
        return _hashTypedDataV4(keccak256(abi.encode(RISK_ATTESTATION_TYPEHASH, att)));
    }
}
