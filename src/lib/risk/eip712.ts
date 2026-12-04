import { hashTypedData, type Address, type Hex, type TypedDataDomain } from "viem";

/**
 * EIP-712 definition of a risk attestation. It MUST match `CMCRiskVerifier.sol` field for field, type for type and
 * in the same order (rules.md §4.2). `eip712.test.ts` reads the Solidity source and fails if the type strings diverge,
 * and both sides check the same `contracts/test/fixtures/attestation-parity.json` digest. No secrets in this file:
 * the browser may import it.
 */
export const ATTESTATION_DOMAIN_NAME = "AegisGuard";
export const ATTESTATION_DOMAIN_VERSION = "1";

export const RISK_ATTESTATION_TYPES = {
  RiskAttestation: [
    { name: "user", type: "address" },
    { name: "tokenOut", type: "address" },
    { name: "devSniperBps", type: "uint16" },
    { name: "top10Bps", type: "uint16" },
    { name: "criticalRiskFlags", type: "uint8" },
    { name: "safetyScore", type: "uint8" },
    { name: "macroLiq1hUsd", type: "uint64" },
    { name: "poolLiquidityUsd", type: "uint64" },
    { name: "issuedAt", type: "uint64" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export const RISK_ATTESTATION_PRIMARY_TYPE = "RiskAttestation" as const;

/** The canonical EIP-712 type string, identical to the literal hashed by `RISK_ATTESTATION_TYPEHASH` on-chain. */
export const RISK_ATTESTATION_TYPE_STRING = `RiskAttestation(${RISK_ATTESTATION_TYPES.RiskAttestation.map(
  (field) => `${field.type} ${field.name}`,
).join(",")})`;

/** The attestation as signed. Integer widths follow the Solidity struct; 64-bit and 256-bit values are bigint. */
export interface RiskAttestationMessage {
  user: Address;
  tokenOut: Address;
  devSniperBps: number;
  top10Bps: number;
  criticalRiskFlags: number;
  safetyScore: number;
  macroLiq1hUsd: bigint;
  poolLiquidityUsd: bigint;
  issuedAt: bigint;
  nonce: bigint;
}

export interface AttestationDomain extends TypedDataDomain {
  name: typeof ATTESTATION_DOMAIN_NAME;
  version: typeof ATTESTATION_DOMAIN_VERSION;
  chainId: number;
  verifyingContract: Address;
}

export function attestationDomain(chainId: number, verifyingContract: Address): AttestationDomain {
  return { name: ATTESTATION_DOMAIN_NAME, version: ATTESTATION_DOMAIN_VERSION, chainId, verifyingContract };
}

/** Typed data ready for `signTypedData` or `hashTypedData`. */
export function attestationTypedData(domain: AttestationDomain, message: RiskAttestationMessage) {
  return {
    domain,
    types: RISK_ATTESTATION_TYPES,
    primaryType: RISK_ATTESTATION_PRIMARY_TYPE,
    message,
  } as const;
}

/** The EIP-712 digest the relayer signs and `CMCRiskVerifier.hashAttestation` returns. */
export function hashAttestation(domain: AttestationDomain, message: RiskAttestationMessage): Hex {
  return hashTypedData(attestationTypedData(domain, message));
}

/** JSON-safe form of an attestation: every 64-bit and 256-bit value as a decimal string. */
export interface SerializedAttestation {
  user: Address;
  tokenOut: Address;
  devSniperBps: number;
  top10Bps: number;
  criticalRiskFlags: number;
  safetyScore: number;
  macroLiq1hUsd: string;
  poolLiquidityUsd: string;
  issuedAt: string;
  nonce: string;
}

export function serializeAttestation(message: RiskAttestationMessage): SerializedAttestation {
  return {
    user: message.user,
    tokenOut: message.tokenOut,
    devSniperBps: message.devSniperBps,
    top10Bps: message.top10Bps,
    criticalRiskFlags: message.criticalRiskFlags,
    safetyScore: message.safetyScore,
    macroLiq1hUsd: message.macroLiq1hUsd.toString(),
    poolLiquidityUsd: message.poolLiquidityUsd.toString(),
    issuedAt: message.issuedAt.toString(),
    nonce: message.nonce.toString(),
  };
}

export function deserializeAttestation(serialized: SerializedAttestation): RiskAttestationMessage {
  return {
    user: serialized.user,
    tokenOut: serialized.tokenOut,
    devSniperBps: serialized.devSniperBps,
    top10Bps: serialized.top10Bps,
    criticalRiskFlags: serialized.criticalRiskFlags,
    safetyScore: serialized.safetyScore,
    macroLiq1hUsd: BigInt(serialized.macroLiq1hUsd),
    poolLiquidityUsd: BigInt(serialized.poolLiquidityUsd),
    issuedAt: BigInt(serialized.issuedAt),
    nonce: BigInt(serialized.nonce),
  };
}
