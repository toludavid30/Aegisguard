import "server-only";
import { z } from "zod";
import { SECURITY_60S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, responseEnvelope } from "./common";

/** `GET /v1/dex/security/detail` (verified live 2026-11-28). */
const securityItemSchema = z.object({
  code: z.string(),
  isHit: z.boolean(),
  // Some live items omit `riskCode` (for example "Balance Manipulation Not Detected").
  riskCode: z.string().nullish(),
  riskyLevel: z.string().nullish(),
  groupId: z.string().nullish(),
  order: z.number().nullish(),
});

const securityEntrySchema = z.object({
  securityLevel: z.string(),
  categoryLevel: z.string().nullish(),
  // Tokens CMC has no scan for come back with `securityItems: []` (and `exist: false`).
  securityItems: z.array(securityItemSchema).optional(),
  extra: z
    .object({ buyTax: z.string().nullish(), sellTax: z.string().nullish(), isVerified: z.boolean().nullish() })
    .partial()
    .optional(),
  evmDisplay: z.record(z.string(), z.string()).optional(),
  exist: z.boolean().optional(),
});

export const securityDetailSchema = responseEnvelope(z.array(securityEntrySchema));

export interface SecurityItem {
  code: string;
  riskCode?: string;
  riskyLevel?: string;
  groupId?: string;
  isHit: boolean;
}

export interface SecurityDetail {
  securityLevel: string;
  /**
   * False when CMC has no security scan for the token (no items). Coverage is `items.length > 0`: the
   * `securityLevel` string alone is not trustworthy (it reads "unknown" for uncovered tokens).
   */
  hasCoverage: boolean;
  items: SecurityItem[];
  /** Items with `isHit: true`. */
  hits: SecurityItem[];
  buyTax?: number;
  sellTax?: number;
}

function optionalNumber(value: string | null | undefined): number | undefined {
  if (value === undefined || value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export async function fetchSecurityDetail(client: CmcClient, tokenAddress: string): Promise<CmcResult<SecurityDetail>> {
  const result = await client.request({
    method: "GET",
    path: "/v1/dex/security/detail",
    query: { platformName: CMC_PLATFORM_BASE, address: normalizeAddress(tokenAddress) },
    schema: securityDetailSchema,
    ttlMs: SECURITY_60S,
  });
  const entry = result.data.data[0];
  const items: SecurityItem[] = (entry?.securityItems ?? []).map((item) => ({
    code: item.code,
    isHit: item.isHit,
    ...(item.riskCode ? { riskCode: item.riskCode } : {}),
    ...(item.riskyLevel ? { riskyLevel: item.riskyLevel } : {}),
    ...(item.groupId ? { groupId: item.groupId } : {}),
  }));
  const buyTax = optionalNumber(entry?.extra?.buyTax);
  const sellTax = optionalNumber(entry?.extra?.sellTax);
  return {
    data: {
      securityLevel: entry?.securityLevel ?? "unknown",
      hasCoverage: items.length > 0,
      items,
      hits: items.filter((item) => item.isHit),
      ...(buyTax !== undefined ? { buyTax } : {}),
      ...(sellTax !== undefined ? { sellTax } : {}),
    },
    trace: result.trace,
  };
}
