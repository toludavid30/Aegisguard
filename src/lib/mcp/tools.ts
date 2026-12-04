import "server-only";
import { z } from "zod";
import type { McpToolName } from "./allowlist";

/**
 * Result schemas for the allowlisted tools, written from the live server's real responses (snapshot in memory.md,
 * "CMC Schema Notes"). Every tool answers with one text block that holds JSON; the client parses that text, then
 * these schemas decide whether the data may be used. They are tolerant of extra fields and strict about the few the
 * agent's rules read, so a server-side format change fails closed instead of producing a wrong number.
 */
const num = z.number().finite();

export const searchSchema = z.array(
  z.object({ id: z.number().int().positive(), name: z.string().max(200), symbol: z.string().max(40), slug: z.string().max(200), rank: z.number().nullable().optional() }).passthrough(),
).max(10);

export const quotesSchema = z
  .array(
    z
      .object({
        id: z.number().int().positive(),
        symbol: z.string().max(40),
        price: num,
        last_updated_time: z.string().max(40),
        percent_change_24h: num.nullable().optional(),
        volume_24h: num.nullable().optional(),
        market_cap: num.nullable().optional(),
        rank: z.number().nullable().optional(),
      })
      .passthrough(),
  )
  .max(20);

const humanString = z.string().max(40);
export const globalMetricsSchema = z
  .object({
    market_size: z
      .object({ total_crypto_market_cap_usd: z.object({ current: humanString, percent_change: z.object({ "24h": humanString }).passthrough() }).passthrough() })
      .passthrough(),
    sentiment: z.object({ fear_greed: z.object({ current: z.object({ value: z.string().max(40), index: num }).passthrough() }).passthrough() }).passthrough(),
  })
  .passthrough();

const liquidation = z.object({ total: humanString }).passthrough();
export const derivativesSchema = z
  .object({
    totalOpenInterest: z.object({ current: humanString }).passthrough(),
    fundingRate: z.object({ current: humanString }).passthrough(),
    btc_liquidations: z.object({ total_usd_1h: liquidation, total_usd_4h: liquidation, total_usd_24h: liquidation }).passthrough(),
  })
  .passthrough();

export const onchainMetricsSchema = z
  .object({
    symbol: z.string().max(40),
    circulatingSupplyDistribution: z
      .object({ whales: z.object({ percentOfSupply: num.min(0).max(100) }).passthrough(), others: z.object({ percentOfSupply: num.min(0).max(100) }).passthrough() })
      .passthrough(),
  })
  .passthrough();

export const TOOL_SCHEMAS = {
  search_cryptos: searchSchema,
  get_crypto_quotes_latest: quotesSchema,
  get_global_metrics_latest: globalMetricsSchema,
  get_global_crypto_derivatives_metrics: derivativesSchema,
  get_crypto_metrics: onchainMetricsSchema,
} as const satisfies Record<McpToolName, z.ZodType>;

export type ToolResult<T extends McpToolName> = z.infer<(typeof TOOL_SCHEMAS)[T]>;
