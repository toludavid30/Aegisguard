import "server-only";
import { z } from "zod";
import { HOLDERS_20S } from "@/lib/cache/lru";
import type { CmcClient, CmcResult } from "@/lib/cmc/client";
import { CMC_PLATFORM_BASE, normalizeAddress, numericString, responseEnvelope } from "./common";

/** `POST /v1/dex/holders/list` (verified live 2026-11-28). */
export const HOLDER_TAGS = ["tag_all", "tag_kol", "tag_smart_money", "tag_whale", "tag_bot", "tag_sniper", "tag_dev"] as const;
export type HolderTag = (typeof HOLDER_TAGS)[number];

// `tags` is a JSON object serialised into a string, e.g. {"tag_whale":1,"tag_smart_contract":0}. A flag of 0 means
// the tag does NOT apply, so only truthy entries count.
const tagsField = z.string().transform((raw, ctx) => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return Object.entries(parsed as Record<string, unknown>)
      .filter(([, flag]) => Boolean(flag))
      .map(([tag]) => tag);
  } catch {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "tags is not a JSON object string" });
    return z.NEVER;
  }
});

const holderSchema = z.object({
  walletAddress: z.string().min(1),
  percent: numericString,
  balance: z.string().optional(),
  publicName: z.string().optional(),
  tags: tagsField.optional(),
});

// An empty tag returns `data: {}` (no `holders` key), observed live for tag_dev and tag_sniper.
export const holdersListSchema = responseEnvelope(z.object({ holders: z.array(holderSchema).optional() }));

export interface Holder {
  address: string;
  /** Share of total supply in percent (0..100 expected; CMC has returned values above 100). */
  percent: number;
  tags: string[];
  label?: string;
}

export interface HoldersListParams {
  tokenAddress: string;
  tag?: HolderTag;
}

export async function fetchHoldersList(client: CmcClient, params: HoldersListParams): Promise<CmcResult<Holder[]>> {
  const result = await client.request({
    method: "POST",
    path: "/v1/dex/holders/list",
    body: { tokenAddress: normalizeAddress(params.tokenAddress), platform: CMC_PLATFORM_BASE, tag: params.tag ?? "tag_all" },
    schema: holdersListSchema,
    ttlMs: HOLDERS_20S,
  });
  const holders: Holder[] = (result.data.data.holders ?? []).map((h) => ({
    address: h.walletAddress,
    percent: h.percent,
    tags: h.tags ?? [],
    ...(h.publicName ? { label: h.publicName } : {}),
  }));
  return { data: holders, trace: result.trace };
}
