import "server-only";
import { z } from "zod";
import { POOLS_20S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, numericString, responseEnvelope } from "./common";

/** `GET /v1/dex/token/pools` (verified live 2026-11-28). Pools come back sorted by liquidity, descending. */
const poolTokenSchema = z.object({
  addr: z.string(),
  sym: z.string().nullish(),
  liqUsd: numericString.nullish(),
});

const poolSchema = z.object({
  addr: z.string(),
  exn: z.string().nullish(),
  liqUsd: numericString,
  v24: numericString.nullish(),
  top: z.boolean().nullish(),
  t0: poolTokenSchema,
  t1: poolTokenSchema,
});

export const tokenPoolsSchema = responseEnvelope(z.array(poolSchema));

export interface TokenPool {
  address: string;
  exchange?: string;
  /** Total pool liquidity in USD. */
  liquidityUsd: number;
  volume24hUsd?: number;
  token0: { address: string; symbol?: string };
  token1: { address: string; symbol?: string };
}

export interface TokenPoolsParams {
  tokenAddress: string;
  /** Maximum pools to return (CMC `size`). */
  size?: number;
}

export async function fetchTokenPools(client: CmcClient, params: TokenPoolsParams): Promise<CmcResult<TokenPool[]>> {
  const result = await client.request({
    method: "GET",
    path: "/v1/dex/token/pools",
    query: { platform: CMC_PLATFORM_BASE, address: normalizeAddress(params.tokenAddress), size: params.size ?? 5 },
    schema: tokenPoolsSchema,
    ttlMs: POOLS_20S,
  });
  const pools = result.data.data.map(
    (pool): TokenPool => ({
      address: pool.addr,
      ...(pool.exn ? { exchange: pool.exn } : {}),
      liquidityUsd: pool.liqUsd,
      ...(pool.v24 != null ? { volume24hUsd: pool.v24 } : {}),
      token0: { address: pool.t0.addr, ...(pool.t0.sym ? { symbol: pool.t0.sym } : {}) },
      token1: { address: pool.t1.addr, ...(pool.t1.sym ? { symbol: pool.t1.sym } : {}) },
    }),
  );
  return { data: pools, trace: result.trace };
}
