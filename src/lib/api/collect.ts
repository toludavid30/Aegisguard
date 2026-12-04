import "server-only";
import type { CmcResult } from "@/lib/cmc/client";
import type { HolderTagCount } from "@/lib/cmc/endpoints/holderTagCount";
import type { InspectorTrace } from "@/lib/inspector/trace";
import type { RegistryToken } from "@/lib/registry/tokens";
import type { AssembleInput, Source } from "@/lib/risk/assemble";
import type { CmcData } from "./deps";

export interface CollectedRisk {
  input: AssembleInput;
  /** Best-effort cohort counts. Null while the key's plan lacks `holders/tag_count` (see README feedback log). */
  tagCount: HolderTagCount[] | null;
  /** One trace per CMC call that completed (live or cached). Failed calls are reported through the 503 body. */
  traces: InspectorTrace[];
}

async function settle<T>(promise: Promise<CmcResult<T>>, traces: InspectorTrace[]): Promise<Source<T>> {
  try {
    const result = await promise;
    traces.push(result.trace);
    return { ok: true, data: result.data };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * Fetches every required input for one token in parallel (the 2.0s p95 target). Nothing is defaulted: a failed
 * required call stays a failed `Source`, and `assembleRisk` turns it into a 503 (rules.md §2.3).
 */
export async function collectRiskInputs(cmc: CmcData, token: RegistryToken): Promise<CollectedRisk> {
  const address = token.mainnetAddress;
  const traces: InspectorTrace[] = [];
  const [holders, dev, sniper, security, pools, liquidations, tagCount] = await Promise.all([
    settle(cmc.holders(address, "tag_all"), traces),
    settle(cmc.holders(address, "tag_dev"), traces),
    settle(cmc.holders(address, "tag_sniper"), traces),
    settle(cmc.security(address), traces),
    settle(cmc.pools(address), traces),
    settle(cmc.liquidations(), traces),
    settle(cmc.tagCount(address), traces),
  ]);
  return {
    input: { holders, dev, sniper, security, pools, liquidations },
    tagCount: tagCount.ok ? tagCount.data : null,
    traces: traces.sort((a, b) => a.timestamp.localeCompare(b.timestamp)),
  };
}
