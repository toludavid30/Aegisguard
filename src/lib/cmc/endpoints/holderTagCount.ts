import "server-only";
import { z } from "zod";
import { HOLDERS_20S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, responseEnvelope } from "./common";

/**
 * `GET /v1/dex/holders/tag_count`.
 *
 * DOC-DERIVED, NOT LIVE-VERIFIED: the key available on 2026-11-28 got HTTP 403 / error 1006 ("subscription plan
 * doesn't support this endpoint"). The schema follows CMC's published OpenAPI (`HolderTagItem {tag, hc, tb, hr}`),
 * which gives no field descriptions, so the values are returned verbatim as strings and NOT interpreted.
 * Re-verify against a live response once the key is upgraded to the Startup tier (see memory.md).
 */
const tagItemSchema = z.object({
  tag: z.string(),
  hc: z.string().optional(),
  tb: z.string().optional(),
  hr: z.string().optional(),
});

export const holderTagCountSchema = responseEnvelope(
  z.object({
    holders: z.array(tagItemSchema).optional(),
    platformId: z.number().optional(),
    tokenAddress: z.string().optional(),
  }),
);

export interface HolderTagCount {
  tag: string;
  hc?: string;
  tb?: string;
  hr?: string;
}

export async function fetchHolderTagCount(client: CmcClient, tokenAddress: string): Promise<CmcResult<HolderTagCount[]>> {
  const result = await client.request({
    method: "GET",
    path: "/v1/dex/holders/tag_count",
    query: { platform: CMC_PLATFORM_BASE, tokenAddress: normalizeAddress(tokenAddress) },
    schema: holderTagCountSchema,
    ttlMs: HOLDERS_20S,
  });
  return { data: result.data.data.holders ?? [], trace: result.trace };
}
