import "server-only";
import { getAddress, isAddress, type Address } from "viem";
import { z } from "zod";
import { ApiError } from "@/lib/errors";
import { resolveForData } from "@/lib/registry/tokens";
import { assembleRisk } from "@/lib/risk/assemble";
import { attestationDomain, serializeAttestation, type RiskAttestationMessage } from "@/lib/risk/eip712";
import { epochSeconds } from "@/lib/risk/signer";
import { collectRiskInputs } from "./collect";
import type { ApiDeps } from "./deps";
import { clientIp, errorResponse, jsonResponse, logLatency, enforceLimits, readJsonBody } from "./http";
import { chainLabels, riskView, tokenView } from "./views";

/** A body is `{ user, tokenOut }`: two addresses. Anything near this size is not a real request. */
export const ATTEST_BODY_MAX_BYTES = 2_048;
export const ATTEST_ROUTE_LIMIT = { limit: 300, windowSec: 60 } as const;
export const ATTEST_RATE_LIMIT = { limit: 20, windowSec: 60 } as const;
/** Mirrors `CMCRiskVerifier.MAX_ATTESTATION_AGE`; shown to the client so it can warn before the window closes. */
export const MAX_ATTESTATION_AGE_SEC = 60;

// A mixed-case address must carry a valid EIP-55 checksum; all-lowercase is accepted and normalised.
const addressField = z
  .string()
  .refine((value) => isAddress(value, { strict: true }), "must be a valid EVM address (EIP-55 checksum if mixed case)")
  .transform((value): Address => getAddress(value));

export const attestBodySchema = z.object({ user: addressField, tokenOut: addressField }).strict();

async function readNonce(deps: ApiDeps, user: Address): Promise<bigint> {
  try {
    return await deps.readNonce(user);
  } catch {
    // The nonce is read on-chain (D4). Without it no attestation can be valid, so fail closed.
    throw new ApiError("UPSTREAM_5XX", "Could not read the attestation nonce from Base Sepolia", { endpoint: "base-sepolia:nonces" });
  }
}

/**
 * POST /api/attest { user, tokenOut }. Fetches fresh CMC data (nothing bypassed, TTLs are at most 60s), assembles the
 * risk metrics, reads the user's nonce on-chain, signs and returns the attestation. The response is never cached
 * and the attestation is never stored: every swap fetches its own (rules.md §4.3).
 */
export async function handleAttest(request: Request, deps: ApiDeps): Promise<Response> {
  const started = performance.now();
  try {
    const ip = clientIp(request);
    await enforceLimits(deps.rateLimit, "attest", ip, ATTEST_RATE_LIMIT, ATTEST_ROUTE_LIMIT);

    const { user, tokenOut } = attestBodySchema.parse(await readJsonBody(request, ATTEST_BODY_MAX_BYTES));
    const token = resolveForData(tokenOut);
    if (token.role !== "target") throw new ApiError("VALIDATION", `${token.executionSymbol} is a swap input and cannot be attested`);

    const [collected, nonce] = await Promise.all([collectRiskInputs(deps.cmc, token), readNonce(deps, user)]);
    const risk = assembleRisk(collected.input);

    // issuedAt is taken after the CMC data is assembled and signed immediately, so the 60s window starts here.
    const message: RiskAttestationMessage = {
      user,
      tokenOut,
      devSniperBps: risk.metrics.devSniperBps,
      top10Bps: risk.metrics.top10Bps,
      criticalRiskFlags: risk.metrics.criticalRiskFlags,
      safetyScore: risk.metrics.safetyScore,
      macroLiq1hUsd: risk.metrics.macroLiq1hUsd,
      poolLiquidityUsd: risk.metrics.poolLiquidityUsd,
      issuedAt: epochSeconds(deps.now()),
      nonce,
    };
    const signer = deps.signer();
    const domain = attestationDomain(deps.executionChainId, deps.verifier());
    const { signature, digest } = await signer.sign(domain, message);

    logLatency("/api/attest", performance.now() - started, { token: token.symbol, failClosed: risk.failClosed });
    return jsonResponse({
      attestation: serializeAttestation(message),
      signature,
      digest,
      domain,
      relayer: signer.address,
      expiresAt: (message.issuedAt + BigInt(MAX_ATTESTATION_AGE_SEC)).toString(),
      maxAgeSec: MAX_ATTESTATION_AGE_SEC,
      token: tokenView(token),
      ...chainLabels(),
      risk: riskView(risk),
      inspectorTrace: collected.traces,
    });
  } catch (error) {
    logLatency("/api/attest", performance.now() - started, { outcome: "error" });
    return errorResponse(error, "/api/attest");
  }
}
