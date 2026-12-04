import "server-only";
import { z } from "zod";
import { QUOTES_15S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, responseEnvelope } from "./common";

/**
 * `GET /v4/dex/pairs/quotes/latest?aux=holders,security_scan` (verified live 2026-11-28).
 * `contract_address` is the POOL address, not the token address: querying a token address returns `data: []`.
 * `holders` and `security_scan` came back `null` even with `aux` requested, so they are surfaced as `unknown`.
 */
const quoteSchema = z.object({
  convert_id: z.string(),
  price: z.number(),
  liquidity: z.number().nullish(),
  volume_24h: z.number().nullish(),
  last_updated: z.string().nullish(),
});

const pairSchema = z.object({
  contract_address: z.string(),
  name: z.string().nullish(),
  dex_slug: z.string().nullish(),
  network_slug: z.string().nullish(),
  base_asset_symbol: z.string().nullish(),
  base_asset_contract_address: z.string().nullish(),
  quote_asset_symbol: z.string().nullish(),
  quote_asset_contract_address: z.string().nullish(),
  quote: z.array(quoteSchema),
  holders: z.unknown().optional(),
  security_scan: z.unknown().optional(),
});

export const pairsQuotesSchema = responseEnvelope(z.array(pairSchema));

export interface PairQuote {
  pairAddress: string;
  name?: string;
  dexSlug?: string;
  baseSymbol?: string;
  baseAddress?: string;
  quoteSymbol?: string;
  quoteAddress?: string;
  priceUsd?: number;
  liquidityUsd?: number;
  volume24hUsd?: number;
  holders: unknown;
  securityScan: unknown;
}

const USD_CONVERT_ID = "2781";

export async function fetchPairsQuotes(client: CmcClient, poolAddresses: string[]): Promise<CmcResult<PairQuote[]>> {
  const result = await client.request({
    method: "GET",
    path: "/v4/dex/pairs/quotes/latest",
    query: {
      contract_address: poolAddresses.map(normalizeAddress).join(","),
      network_slug: CMC_PLATFORM_BASE,
      aux: "holders,security_scan",
    },
    schema: pairsQuotesSchema,
    ttlMs: QUOTES_15S,
  });
  const pairs = result.data.data.map((pair): PairQuote => {
    const usd = pair.quote.find((q) => q.convert_id === USD_CONVERT_ID);
    return {
      pairAddress: pair.contract_address,
      ...(pair.name ? { name: pair.name } : {}),
      ...(pair.dex_slug ? { dexSlug: pair.dex_slug } : {}),
      ...(pair.base_asset_symbol ? { baseSymbol: pair.base_asset_symbol } : {}),
      ...(pair.base_asset_contract_address ? { baseAddress: pair.base_asset_contract_address } : {}),
      ...(pair.quote_asset_symbol ? { quoteSymbol: pair.quote_asset_symbol } : {}),
      ...(pair.quote_asset_contract_address ? { quoteAddress: pair.quote_asset_contract_address } : {}),
      ...(usd ? { priceUsd: usd.price } : {}),
      ...(usd?.liquidity != null ? { liquidityUsd: usd.liquidity } : {}),
      ...(usd?.volume_24h != null ? { volume24hUsd: usd.volume_24h } : {}),
      holders: pair.holders ?? null,
      securityScan: pair.security_scan ?? null,
    };
  });
  return { data: pairs, trace: result.trace };
}
