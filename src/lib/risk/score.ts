import { FLAG_MASKS } from "./flags";
import type { Regime } from "./regime";
import { BPS_MAX, RiskMathError, clampScore } from "./scale";

/** prd.md §6.1 caps. */
export const COHORT_PENALTY_MAX = 40;
export const SECURITY_PENALTY_MAX = 40;
const SECURITY_CRITICAL_PENALTY = 40;
const SECURITY_MEDIUM_PENALTY = 15;

export const LIQUIDITY_THIN_USD = 50_000;
export const LIQUIDITY_MODEST_USD = 250_000;

export interface ScoreInput {
  /** Combined dev + sniper share in basis points (as attested). */
  devSniperBps: number;
  /** Top-10 holder concentration in basis points (as attested). */
  top10Bps: number;
  /** `criticalRiskFlags` bitmask (D6). */
  flags: number;
  /** Target pool depth in whole USD. */
  poolLiquidityUsd: number;
  regime: Regime;
}

export interface ScoreBreakdown {
  cohort: number;
  security: number;
  liquidity: number;
  macro: number;
  /** Final `S_token`, an integer in [0, 100]. */
  score: number;
}

function assertBps(value: number, label: string): void {
  if (!Number.isInteger(value) || value < 0 || value > BPS_MAX) throw new RiskMathError(`${label} must be an integer in [0, 10000]`);
}

function popcount(value: number): number {
  let count = 0;
  for (let v = value; v > 0; v >>= 1) count += v & 1;
  return count;
}

/** P_cohort = min(40, 1.5 * R_dev+sniper + 0.5 * max(0, R_top10 - 25)), R in percent. Rounded UP to a whole point. */
export function cohortPenalty(devSniperBps: number, top10Bps: number): number {
  assertBps(devSniperBps, "devSniperBps");
  assertBps(top10Bps, "top10Bps");
  // 1.5 * (bps / 100) + 0.5 * (max(0, bps - 2500) / 100) == (3 * devSniperBps + max(0, top10Bps - 2500)) / 200.
  const units = 3 * devSniperBps + Math.max(0, top10Bps - 2500);
  return Math.min(COHORT_PENALTY_MAX, Math.ceil(units / 200));
}

/** +40 for any critical Go+ flag (honeypot, mintable, sell tax); otherwise +15 per medium flag; capped at 40. */
export function securityPenalty(flags: number): number {
  if (!Number.isInteger(flags) || flags < 0 || flags > 0xff) throw new RiskMathError("flags must be a uint8");
  if ((flags & FLAG_MASKS.CRITICAL) !== 0) return SECURITY_CRITICAL_PENALTY;
  return Math.min(SECURITY_PENALTY_MAX, popcount(flags & FLAG_MASKS.MEDIUM) * SECURITY_MEDIUM_PENALTY);
}

export function liquidityPenalty(poolLiquidityUsd: number): number {
  if (!Number.isFinite(poolLiquidityUsd) || poolLiquidityUsd < 0) throw new RiskMathError("poolLiquidityUsd is invalid");
  if (poolLiquidityUsd < LIQUIDITY_THIN_USD) return 20;
  if (poolLiquidityUsd < LIQUIDITY_MODEST_USD) return 10;
  return 0;
}

export function macroPenalty(regime: Regime): number {
  if (regime === "CASCADE_HALT") return 20;
  if (regime === "ELEVATED") return 10;
  return 0;
}

/** S_token = max(0, 100 - P_cohort - P_security - P_liquidity - P_macro), always an integer. */
export function computeSafetyScore(input: ScoreInput): ScoreBreakdown {
  const cohort = cohortPenalty(input.devSniperBps, input.top10Bps);
  const security = securityPenalty(input.flags);
  const liquidity = liquidityPenalty(input.poolLiquidityUsd);
  const macro = macroPenalty(input.regime);
  const score = clampScore(Math.max(0, 100 - cohort - security - liquidity - macro));
  return { cohort, security, liquidity, macro, score };
}
