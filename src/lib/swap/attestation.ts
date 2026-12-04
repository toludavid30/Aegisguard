import { z } from "zod";
import { getAddress, isAddress, type Address, type Hex } from "viem";

const address = z.string().refine((v) => isAddress(v, { strict: false })).transform((v) => getAddress(v));
const uint = z.string().regex(/^\d+$/).transform((v) => BigInt(v));

/** The signed attestation as `/api/attest` returns it: 64-bit and 256-bit values travel as decimal strings. */
export const attestResponseSchema = z.object({
  attestation: z.object({
    user: address,
    tokenOut: address,
    devSniperBps: z.number().int().min(0).max(65535),
    top10Bps: z.number().int().min(0).max(65535),
    criticalRiskFlags: z.number().int().min(0).max(255),
    safetyScore: z.number().int().min(0).max(255),
    macroLiq1hUsd: uint,
    poolLiquidityUsd: uint,
    issuedAt: uint,
    nonce: uint,
  }),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/).transform((v) => v as Hex),
  digest: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  expiresAt: uint,
  risk: z.object({ failClosed: z.boolean(), safetyScore: z.number() }).passthrough().optional(),
});

export type AttestResponse = z.infer<typeof attestResponseSchema>;

/** The `RiskAttestation` struct in the exact shape the vault's ABI expects. */
export type ContractAttestation = AttestResponse["attestation"];

export interface SwapParams {
  tokenIn: Address;
  tokenOut: Address;
  amountIn: bigint;
  minAmountOut: bigint;
  deadline: bigint;
}

export interface SwapRequest {
  params: SwapParams;
  attestation: ContractAttestation;
  signature: Hex;
}
