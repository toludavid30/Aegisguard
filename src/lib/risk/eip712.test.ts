import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keccak256, recoverTypedDataAddress, toBytes, type Address, type Hex } from "viem";
import {
  attestationDomain,
  attestationTypedData,
  deserializeAttestation,
  hashAttestation,
  RISK_ATTESTATION_TYPE_STRING,
  RISK_ATTESTATION_TYPES,
  serializeAttestation,
  type SerializedAttestation,
} from "./eip712";
import { createAttestationSigner, epochSeconds } from "./signer";

interface ParityFixture {
  chainId: number;
  verifyingContract: Address;
  relayer: Address;
  message: SerializedAttestation;
  digest: Hex;
  signature: Hex;
}

const ROOT = new URL("../../../", import.meta.url);
const fixture = JSON.parse(readFileSync(new URL("contracts/test/fixtures/attestation-parity.json", ROOT), "utf8")) as ParityFixture;
const solidity = readFileSync(new URL("contracts/src/CMCRiskVerifier.sol", ROOT), "utf8");
const fixtureKey = keccak256(toBytes("aegisguard-attestation-parity-fixture"));

const domain = attestationDomain(fixture.chainId, fixture.verifyingContract);
const message = deserializeAttestation(fixture.message);

describe("EIP-712 parity with CMCRiskVerifier.sol", () => {
  it("hashes the shared fixture to the digest the Solidity test also asserts", () => {
    expect(hashAttestation(domain, message)).toBe(fixture.digest);
  });

  it("keeps the type string identical to the literal hashed on-chain", () => {
    const literal = /RISK_ATTESTATION_TYPEHASH\s*=\s*keccak256\(\s*"([^"]+)"\s*\)/.exec(solidity);
    expect(literal?.[1]).toBe(RISK_ATTESTATION_TYPE_STRING);
  });

  it("keeps the field order and widths of the Solidity struct", () => {
    const struct = /struct RiskAttestation \{([^}]+)\}/.exec(readFileSync(new URL("contracts/src/libraries/RiskTypes.sol", ROOT), "utf8"));
    const solidityFields = [...(struct?.[1] ?? "").matchAll(/(\w+)\s+(\w+);/g)].map((match) => `${match[1]} ${match[2]}`);
    const typescriptFields = RISK_ATTESTATION_TYPES.RiskAttestation.map((field) => `${field.type} ${field.name}`);
    expect(typescriptFields).toEqual(solidityFields);
  });

  it("uses the AegisGuard / 1 domain the contract constructs", () => {
    expect(solidity).toContain('EIP712("AegisGuard", "1")');
    expect(domain.name).toBe("AegisGuard");
    expect(domain.version).toBe("1");
  });

  it("changes the digest when any field changes", () => {
    const base = hashAttestation(domain, message);
    expect(hashAttestation(domain, { ...message, safetyScore: message.safetyScore + 1 })).not.toBe(base);
    expect(hashAttestation(domain, { ...message, nonce: message.nonce + 1n })).not.toBe(base);
    expect(hashAttestation(attestationDomain(1, domain.verifyingContract), message)).not.toBe(base);
  });
});

describe("attestation signer", () => {
  const signer = createAttestationSigner(fixtureKey);

  it("reproduces the fixture signature deterministically and exposes the relayer address", async () => {
    const signed = await signer.sign(domain, message);
    expect(signer.address).toBe(fixture.relayer);
    expect(signed.signature).toBe(fixture.signature);
    expect(signed.digest).toBe(fixture.digest);
  });

  it("produces signatures that recover to the relayer", async () => {
    const { signature } = await signer.sign(domain, message);
    const recovered = await recoverTypedDataAddress({ ...attestationTypedData(domain, message), signature });
    expect(recovered).toBe(fixture.relayer);
  });

  it("round-trips the decimal-string wire format", () => {
    expect(deserializeAttestation(serializeAttestation(message))).toEqual(message);
    expect(serializeAttestation(message).macroLiq1hUsd).toBe("42800000");
  });

  it("derives issuedAt from epoch milliseconds, rounding down", () => {
    expect(epochSeconds(1_800_000_000_999)).toBe(1_800_000_000n);
    expect(epochSeconds(0)).toBe(0n);
  });
});
