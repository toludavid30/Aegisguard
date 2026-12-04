import "server-only";
import { privateKeyToAccount } from "viem/accounts";
import type { Address, Hex } from "viem";
import { getServerEnv } from "@/lib/env";
import {
  attestationTypedData,
  hashAttestation,
  type AttestationDomain,
  type RiskAttestationMessage,
} from "./eip712";

export interface SignedAttestation {
  signature: Hex;
  digest: Hex;
}

export interface AttestationSigner {
  /** Address the verifier must trust (`CMCRiskVerifier.trustedRelayer`). */
  readonly address: Address;
  sign(domain: AttestationDomain, message: RiskAttestationMessage): Promise<SignedAttestation>;
}

/** Signs EIP-712 attestations with `privateKey`. The key never leaves this closure. */
export function createAttestationSigner(privateKey: Hex): AttestationSigner {
  const account = privateKeyToAccount(privateKey);
  return {
    address: account.address,
    async sign(domain, message) {
      const signature = await account.signTypedData(attestationTypedData(domain, message));
      return { signature, digest: hashAttestation(domain, message) };
    },
  };
}

let cached: AttestationSigner | undefined;

/** The relayer signer, built lazily from `RELAYER_PRIVATE_KEY` (validated by `env.ts`). */
export function getAttestationSigner(): AttestationSigner {
  cached ??= createAttestationSigner(getServerEnv().RELAYER_PRIVATE_KEY as Hex);
  return cached;
}

/**
 * Server UTC epoch seconds. Call it at the moment CMC data is assembled and sign immediately (rules.md §4.3):
 * an attestation is never reused or cached across user actions.
 */
export function epochSeconds(nowMs: number = Date.now()): bigint {
  return BigInt(Math.floor(nowMs / 1000));
}
