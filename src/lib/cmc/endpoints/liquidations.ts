import "server-only";
import { z } from "zod";
import { LIQUIDATIONS_15S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { ApiError } from "@/lib/errors";
import { responseEnvelope } from "./common";

/**
 * Derivatives liquidations, verified live 2026-11-28:
 *  - `GET /v5/derivatives/liquidations/quotes/latest` (global totals)
 *  - `GET /v5/derivatives/liquidations/cryptocurrency/list/latest` (per asset)
 * Amounts are JSON numbers (full double precision), unlike the DEX endpoints that send numeric strings.
 */
const quoteSchema = z.object({
  symbol: z.string(),
  total_liquidations_1h: z.number(),
  long_liquidations_1h: z.number(),
  short_liquidations_1h: z.number(),
  total_liquidations_4h: z.number(),
  total_liquidations_24h: z.number(),
  long_liquidations_24h: z.number().optional(),
  short_liquidations_24h: z.number().optional(),
  last_updated: z.string().nullish(),
});

export const liquidationsTotalSchema = responseEnvelope(z.object({ quotes: z.array(quoteSchema) }));

export const liquidationsByCryptoSchema = responseEnvelope(
  z.object({
    cryptocurrencies: z.array(
      z.object({
        name: z.string(),
        symbol: z.string(),
        slug: z.string().optional(),
        cmc_rank: z.number().nullish(),
        quotes: z.array(quoteSchema),
      }),
    ),
  }),
);

export interface LiquidationTotals {
  total1hUsd: number;
  long1hUsd: number;
  short1hUsd: number;
  total4hUsd: number;
  total24hUsd: number;
  lastUpdated?: string;
}

export interface AssetLiquidation {
  symbol: string;
  name: string;
  rank?: number;
  total1hUsd: number;
  total4hUsd: number;
  total24hUsd: number;
}

type RawQuote = z.infer<typeof quoteSchema>;

function usdQuote(quotes: RawQuote[], endpoint: string): RawQuote {
  const quote = quotes.find((q) => q.symbol === "USD");
  if (!quote) throw new ApiError("NO_COVERAGE", "CMC returned no USD liquidation quote", { endpoint });
  return quote;
}

export async function fetchLiquidationTotals(client: CmcClient): Promise<CmcResult<LiquidationTotals>> {
  const path = "/v5/derivatives/liquidations/quotes/latest";
  const result = await client.request({ method: "GET", path, schema: liquidationsTotalSchema, ttlMs: LIQUIDATIONS_15S });
  const q = usdQuote(result.data.data.quotes, path);
  return {
    data: {
      total1hUsd: q.total_liquidations_1h,
      long1hUsd: q.long_liquidations_1h,
      short1hUsd: q.short_liquidations_1h,
      total4hUsd: q.total_liquidations_4h,
      total24hUsd: q.total_liquidations_24h,
      ...(q.last_updated ? { lastUpdated: q.last_updated } : {}),
    },
    trace: result.trace,
  };
}

export interface LiquidationsByCryptoParams {
  /** Ticker symbols, for example `["BTC", "ETH", "SOL"]`. */
  symbols: string[];
}

export async function fetchLiquidationsByCrypto(
  client: CmcClient,
  params: LiquidationsByCryptoParams,
): Promise<CmcResult<AssetLiquidation[]>> {
  const path = "/v5/derivatives/liquidations/cryptocurrency/list/latest";
  const result = await client.request({
    method: "GET",
    path,
    query: { symbol: params.symbols.map((s) => s.trim().toUpperCase()).join(",") },
    schema: liquidationsByCryptoSchema,
    ttlMs: LIQUIDATIONS_15S,
  });
  const assets = result.data.data.cryptocurrencies.map((asset): AssetLiquidation => {
    const q = usdQuote(asset.quotes, path);
    return {
      symbol: asset.symbol,
      name: asset.name,
      ...(asset.cmc_rank != null ? { rank: asset.cmc_rank } : {}),
      total1hUsd: q.total_liquidations_1h,
      total4hUsd: q.total_liquidations_4h,
      total24hUsd: q.total_liquidations_24h,
    };
  });
  return { data: assets, trace: result.trace };
}
