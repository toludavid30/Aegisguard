import "server-only";
import type { HolderTagCount } from "@/lib/cmc/endpoints/holderTagCount";
import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import type { LiquidationTotals } from "@/lib/cmc/endpoints/liquidations";
import type { SecurityDetail } from "@/lib/cmc/endpoints/securityDetail";
import type { TokenPool } from "@/lib/cmc/endpoints/tokenPools";
import type { InspectorTrace } from "@/lib/inspector/trace";
import { CHAIN_LABELS, type RegistryToken } from "@/lib/registry/tokens";
import type { AssembledRisk } from "@/lib/risk/assemble";
import { CONTRACT_TAGS } from "@/lib/risk/concentration";
import { FLAGS } from "@/lib/risk/flags";
import { CASCADE_HALT_THRESHOLD_USD, ELEVATED_THRESHOLD_USD } from "@/lib/risk/regime";

const HOLDER_PREVIEW_ROWS = 10;
const POOL_PREVIEW_ROWS = 5;

/** Flag bit names, so the UI never hard-codes the D6 layout. */
export function describeFlags(flags: number): string[] {
  return Object.entries(FLAGS)
    .filter(([, bit]) => (flags & bit) !== 0)
    .map(([name]) => name);
}

export interface TokenView {
  symbol: string;
  name: string;
  mainnetAddress: string;
  sepoliaAddress: string;
  executionSymbol: string;
  decimals: number;
  preset: string | null;
}

export function tokenView(token: RegistryToken): TokenView {
  return {
    symbol: token.symbol,
    name: token.name,
    mainnetAddress: token.mainnetAddress,
    sepoliaAddress: token.sepoliaAddress,
    executionSymbol: token.executionSymbol,
    decimals: token.decimals,
    preset: token.preset ?? null,
  };
}

export function holdersPreview(holders: readonly Holder[]) {
  return [...holders]
    .sort((a, b) => b.percent - a.percent)
    .slice(0, HOLDER_PREVIEW_ROWS)
    .map((holder) => ({
      address: holder.address,
      percent: holder.percent,
      tags: holder.tags,
      isTaggedContract: holder.tags.some((tag) => CONTRACT_TAGS.has(tag)),
      ...(holder.label ? { label: holder.label } : {}),
    }));
}

/** Everything the risk assembly decided, in a JSON-safe shape. 64-bit values are decimal strings. */
export function riskView(risk: AssembledRisk) {
  return {
    safetyScore: risk.metrics.safetyScore,
    failClosed: risk.failClosed,
    reasons: risk.reasons,
    breakdown: risk.breakdown,
    regime: risk.regime,
    flags: { bitmask: risk.metrics.criticalRiskFlags, names: describeFlags(risk.metrics.criticalRiskFlags) },
    unmappedSecurityHits: risk.unmappedSecurityHits,
    attested: {
      devSniperBps: risk.metrics.devSniperBps,
      top10Bps: risk.metrics.top10Bps,
      criticalRiskFlags: risk.metrics.criticalRiskFlags,
      safetyScore: risk.metrics.safetyScore,
      macroLiq1hUsd: risk.metrics.macroLiq1hUsd.toString(),
      poolLiquidityUsd: risk.metrics.poolLiquidityUsd.toString(),
    },
    // Safeguard 2 (D11): both top-10 figures and the excluded share are always visible.
    concentration: risk.concentration,
    devSniperPct: risk.devSniperPct,
  };
}

export function securityView(security: SecurityDetail) {
  return {
    securityLevel: security.securityLevel,
    hasCoverage: security.hasCoverage,
    itemsChecked: security.items.length,
    hits: security.hits.map((hit) => ({ code: hit.code, riskCode: hit.riskCode ?? null, riskyLevel: hit.riskyLevel ?? null })),
  };
}

export function poolsView(pools: readonly TokenPool[]) {
  return [...pools]
    .sort((a, b) => b.liquidityUsd - a.liquidityUsd)
    .slice(0, POOL_PREVIEW_ROWS)
    .map((pool) => ({
      address: pool.address,
      exchange: pool.exchange ?? null,
      liquidityUsd: pool.liquidityUsd,
      volume24hUsd: pool.volume24hUsd ?? null,
    }));
}

export function macroView(liquidations: LiquidationTotals, regime: AssembledRisk["regime"]) {
  return {
    regime,
    total1hUsd: liquidations.total1hUsd,
    long1hUsd: liquidations.long1hUsd,
    short1hUsd: liquidations.short1hUsd,
    total4hUsd: liquidations.total4hUsd,
    total24hUsd: liquidations.total24hUsd,
    lastUpdated: liquidations.lastUpdated ?? null,
    thresholds: { elevatedUsd: ELEVATED_THRESHOLD_USD, cascadeHaltUsd: CASCADE_HALT_THRESHOLD_USD },
  };
}

export function cohortCountsView(tagCount: readonly HolderTagCount[] | null) {
  return tagCount ? tagCount : null;
}

export function chainLabels() {
  return { dataSourceChain: CHAIN_LABELS.dataSourceChain, executionChain: CHAIN_LABELS.executionChain };
}

export type { InspectorTrace };
