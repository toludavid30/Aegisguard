import type { Holder } from "@/lib/cmc/endpoints/holdersList";

/**
 * Holder concentration with a contract-exclusion rule (Locked Decision D11, user-approved 2026-11-28).
 *
 * Why: a token's biggest holders are often liquidity pools and protocol contracts (62% of WETH on Base), which
 * cannot dump on users. The attested `top10Bps` therefore counts the ten largest NON-contract holders.
 *
 * Safeguards:
 *  1. Exclusion applies only to holders CMC explicitly tags with a contract tag (`CONTRACT_TAGS`).
 *  2. Both numbers are always returned and surfaced in the API response and inspector: raw top-10 and
 *     non-contract top-10, plus how much supply was excluded.
 *  3. A holder CMC does not label always counts, even if it is really a contract. There is no guessing.
 * Separately, implausible data (shares above 100%, or rows summing past 100%) is reported so the caller fails closed.
 */
export const CONTRACT_TAGS: ReadonlySet<string> = new Set(["tag_smart_contract", "tag_lp_contract"]);

/** Absolute slack (in percentage points) for CMC rounding before a holder list counts as implausible. */
export const SUM_TOLERANCE_PCT = 0.5;

export interface Concentration {
  /** Ten largest holders of any kind, in percent. */
  rawTop10Pct: number;
  /** Ten largest holders after removing explicitly tagged contracts, in percent. This is what is attested. */
  nonContractTop10Pct: number;
  /** Share of supply held by the excluded contract holders among the returned rows, in percent. */
  excludedContractPct: number;
  excludedContractCount: number;
  holdersConsidered: number;
  /** True when percentages cannot be trusted (any row above 100, or all rows sum above 100 + tolerance). */
  implausible: boolean;
}

function sum(holders: readonly Holder[]): number {
  return holders.reduce((total, holder) => total + holder.percent, 0);
}

function isContract(holder: Holder): boolean {
  return holder.tags.some((tag) => CONTRACT_TAGS.has(tag));
}

export function computeConcentration(holders: readonly Holder[]): Concentration {
  const sorted = [...holders].sort((a, b) => b.percent - a.percent);
  const contracts = sorted.filter(isContract);
  const nonContracts = sorted.filter((holder) => !isContract(holder));
  const implausible = sorted.some((holder) => holder.percent > 100) || sum(sorted) > 100 + SUM_TOLERANCE_PCT;

  return {
    rawTop10Pct: sum(sorted.slice(0, 10)),
    nonContractTop10Pct: sum(nonContracts.slice(0, 10)),
    excludedContractPct: sum(contracts),
    excludedContractCount: contracts.length,
    holdersConsidered: sorted.length,
    implausible,
  };
}

/** Dev + sniper share: union of the two cohort lists by wallet, so a wallet tagged both counts once. */
export function computeDevSniperPct(dev: readonly Holder[], sniper: readonly Holder[]): number {
  const byAddress = new Map<string, number>();
  for (const holder of [...dev, ...sniper]) {
    const key = holder.address.toLowerCase();
    byAddress.set(key, Math.max(byAddress.get(key) ?? 0, holder.percent));
  }
  let total = 0;
  for (const percent of byAddress.values()) total += percent;
  return total;
}
