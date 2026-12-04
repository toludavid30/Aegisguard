import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import { CONTRACT_TAGS } from "./concentration";

/** Share of supply per cohort, in percent of total supply. `retail` is everything not otherwise identified. */
export interface CohortShares {
  smartMoney: number;
  whales: number;
  contracts: number;
  snipers: number;
  dev: number;
  retail: number;
  /** True when CMC percentages cannot be trusted (rows above 100 or a total above 100). The bar then normalises. */
  implausible: boolean;
}

const SUM_TOLERANCE_PCT = 0.5;

function sum(holders: Iterable<Holder>): number {
  let total = 0;
  for (const holder of holders) total += holder.percent;
  return total;
}

/**
 * Splits the returned holder rows into the cohorts the Token X-Ray draws.
 * Dev and sniper shares come from their own tag queries (a wallet that is both counts once, as dev). Every other
 * row is classified by its CMC tags: contracts, then smart money, then whales. Untagged rows and supply beyond the
 * returned rows are reported as "retail & other", never as a verified retail figure.
 */
export function computeCohortShares(all: readonly Holder[], dev: readonly Holder[], sniper: readonly Holder[]): CohortShares {
  const devAddresses = new Set(dev.map((holder) => holder.address.toLowerCase()));
  const sniperOnly = sniper.filter((holder) => !devAddresses.has(holder.address.toLowerCase()));
  const sniperAddresses = new Set(sniperOnly.map((holder) => holder.address.toLowerCase()));

  const rest = all.filter((holder) => {
    const key = holder.address.toLowerCase();
    return !devAddresses.has(key) && !sniperAddresses.has(key);
  });
  const contracts = rest.filter((holder) => holder.tags.some((tag) => CONTRACT_TAGS.has(tag)));
  const notContracts = rest.filter((holder) => !contracts.includes(holder));
  const smartMoney = notContracts.filter((holder) => holder.tags.includes("tag_smart_money"));
  const whales = notContracts.filter((holder) => !smartMoney.includes(holder) && holder.tags.includes("tag_whale"));

  const shares = {
    smartMoney: sum(smartMoney),
    whales: sum(whales),
    contracts: sum(contracts),
    snipers: sum(sniperOnly),
    dev: sum(dev),
  };
  const identified = shares.smartMoney + shares.whales + shares.contracts + shares.snipers + shares.dev;
  const implausible =
    [...all, ...dev, ...sniper].some((holder) => holder.percent > 100) || sum(all) > 100 + SUM_TOLERANCE_PCT || identified > 100 + SUM_TOLERANCE_PCT;
  return { ...shares, retail: Math.max(0, 100 - identified), implausible };
}
