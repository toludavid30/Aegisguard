import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import type { LiquidationTotals } from "@/lib/cmc/endpoints/liquidations";
import type { SecurityDetail } from "@/lib/cmc/endpoints/securityDetail";
import type { TokenPool } from "@/lib/cmc/endpoints/tokenPools";
import { ApiError, isApiError } from "@/lib/errors";
import { type Concentration, computeConcentration, computeDevSniperPct, SUM_TOLERANCE_PCT } from "./concentration";
import { FLAGS, mapSecurityToFlags } from "./flags";
import { type Regime, classifyRegime } from "./regime";
import { type ScoreBreakdown, computeSafetyScore } from "./score";
import { BPS_MAX, liquidityUsdToUint64, percentToBps, stressUsdToUint64 } from "./scale";

/** Result of one required CMC call: validated data, or the failure it produced. */
export type Source<T> = { ok: true; data: T } | { ok: false; error: unknown };

export interface AssembleInput {
  /** `tag_all` holder list (top 100 by share). */
  holders: Source<Holder[]>;
  /** `tag_dev` holder list. An empty list is a real answer (CMC returns `data: {}`). */
  dev: Source<Holder[]>;
  /** `tag_sniper` holder list. */
  sniper: Source<Holder[]>;
  security: Source<SecurityDetail>;
  pools: Source<TokenPool[]>;
  liquidations: Source<LiquidationTotals>;
}

/** The risk fields of an attestation. `user`, `tokenOut`, `issuedAt` and `nonce` are added by the signer. */
export interface RiskMetrics {
  devSniperBps: number;
  top10Bps: number;
  criticalRiskFlags: number;
  safetyScore: number;
  macroLiq1hUsd: bigint;
  poolLiquidityUsd: bigint;
}

export interface AssembledRisk {
  metrics: RiskMetrics;
  regime: Regime;
  /** Null when the result is fail-closed (score forced to 0). */
  breakdown: ScoreBreakdown | null;
  /** Both concentration figures and the excluded-contract share, for the response and inspector. */
  concentration: Concentration | null;
  devSniperPct: number | null;
  deepestPoolAddress?: string;
  unmappedSecurityHits: string[];
  /** True when `criticalRiskFlags` carries `0x80`: data was missing or implausible, and every metric is worst-case. */
  failClosed: boolean;
  /** Human-readable reasons for fail-closed output. Empty for a clean assembly. */
  reasons: string[];
}

const NAMES: ReadonlyArray<keyof AssembleInput> = ["holders", "dev", "sniper", "security", "pools", "liquidations"];

/**
 * A required endpoint that failed outright (timeout, HTTP error, bad schema) aborts the attestation with a
 * 503-class error. Nothing is defaulted (rules.md §2.3).
 */
function assertAllAvailable(input: AssembleInput): void {
  const failed = NAMES.filter((name) => !input[name].ok);
  if (failed.length === 0) return;
  const first = input[failed[0] as keyof AssembleInput];
  const firstError = first.ok ? undefined : first.error;
  const base = isApiError(firstError) ? firstError : undefined;
  throw new ApiError(base?.code ?? "UPSTREAM_5XX", `Required CMC data unavailable: ${failed.join(", ")}`, {
    ...base?.details,
  });
}

function dataOf<T>(source: Source<T>): T {
  if (!source.ok) throw new ApiError("UPSTREAM_5XX", "Source accessed before availability check");
  return source.data;
}

function listIsImplausible(holders: readonly Holder[]): boolean {
  const total = holders.reduce((sum, holder) => sum + holder.percent, 0);
  return holders.some((holder) => holder.percent > 100) || total > 100 + SUM_TOLERANCE_PCT;
}

export function assembleRisk(input: AssembleInput): AssembledRisk {
  assertAllAvailable(input);
  const holders = dataOf(input.holders);
  const dev = dataOf(input.dev);
  const sniper = dataOf(input.sniper);
  const security = dataOf(input.security);
  const pools = dataOf(input.pools);
  const liquidations = dataOf(input.liquidations);

  const reasons: string[] = [];
  const flagResult = mapSecurityToFlags(security);
  if (!flagResult.hasCoverage) reasons.push("No CMC security scan exists for this token");

  const concentration = holders.length > 0 ? computeConcentration(holders) : null;
  if (concentration === null) reasons.push("CMC returned no holder data for this token");
  else if (concentration.implausible) reasons.push("Holder percentages are implausible (above 100%)");

  const cohortsImplausible = listIsImplausible(dev) || listIsImplausible(sniper);
  if (cohortsImplausible) reasons.push("Dev or sniper cohort percentages are implausible");

  const deepestPool = [...pools].sort((a, b) => b.liquidityUsd - a.liquidityUsd)[0];
  if (deepestPool === undefined) reasons.push("CMC returned no liquidity pools for this token");

  // Worst-case stand-ins for anything unknown: never a safe default.
  const dataKnown = concentration !== null && !concentration.implausible;
  const devSniperPct = cohortsImplausible || !dataKnown ? null : computeDevSniperPct(dev, sniper);
  const devSniperBps = devSniperPct === null ? BPS_MAX : percentToBps(devSniperPct);
  const top10Bps = dataKnown ? percentToBps(concentration.nonContractTop10Pct) : BPS_MAX;
  const poolLiquidityUsd = deepestPool === undefined ? 0n : liquidityUsdToUint64(deepestPool.liquidityUsd);
  const macroLiq1hUsd = stressUsdToUint64(liquidations.total1hUsd);
  const regime = classifyRegime(Number(macroLiq1hUsd));

  const failClosed = reasons.length > 0;
  const criticalRiskFlags = flagResult.flags | (failClosed ? FLAGS.DATA_UNAVAILABLE : 0);

  const breakdown = failClosed
    ? null
    : computeSafetyScore({ devSniperBps, top10Bps, flags: criticalRiskFlags, poolLiquidityUsd: Number(poolLiquidityUsd), regime });

  return {
    metrics: {
      devSniperBps,
      top10Bps,
      criticalRiskFlags,
      safetyScore: breakdown?.score ?? 0,
      macroLiq1hUsd,
      poolLiquidityUsd,
    },
    regime,
    breakdown,
    concentration,
    devSniperPct,
    deepestPoolAddress: deepestPool?.address,
    unmappedSecurityHits: flagResult.unmappedHits,
    failClosed,
    reasons,
  };
}
