import "server-only";
import { z } from "zod";
import { POOLS_20S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, responseEnvelope } from "./common";

/**
 * `GET /v1/dex/token-liquidity/query`.
 *
 * DOC-DERIVED, NOT LIVE-VERIFIED: on 2026-11-28 every parameter combination tried (including CMC's own published
 * example) returned HTTP 400 "Parameter error". The schema follows CMC's OpenAPI (`TokenLiquiditySnapshotDTO`).
 * This endpoint is OPTIONAL for risk assessment: required pool depth comes from `/v1/dex/token/pools`.
 */
const snapshotSchema = z.object({
  snapshotTime: z.number(),
  liquidityUsd: z.number(),
  liquidity: z.number().optional(),
});

export const tokenLiquiditySchema = responseEnvelope(z.array(snapshotSchema));

export interface LiquiditySnapshot {
  snapshotTime: number;
  liquidityUsd: number;
}

export interface TokenLiquidityParams {
  tokenAddress: string;
  interval?: string;
  limit?: number;
}

export async function fetchTokenLiquidity(client: CmcClient, params: TokenLiquidityParams): Promise<CmcResult<LiquiditySnapshot[]>> {
  const result = await client.request({
    method: "GET",
    path: "/v1/dex/token-liquidity/query",
    query: {
      platform: CMC_PLATFORM_BASE,
      address: normalizeAddress(params.tokenAddress),
      interval: params.interval,
      limit: params.limit,
      needLatest: true,
    },
    schema: tokenLiquiditySchema,
    ttlMs: POOLS_20S,
  });
  return {
    data: result.data.data.map((s) => ({ snapshotTime: s.snapshotTime, liquidityUsd: s.liquidityUsd })),
    trace: result.trace,
  };
}
