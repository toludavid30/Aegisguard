import { RiskMathError } from "./scale";

/** prd.md §6.2 thresholds on rolling 1h global CEX liquidations (whole USD). */
export const ELEVATED_THRESHOLD_USD = 50_000_000;
export const CASCADE_HALT_THRESHOLD_USD = 150_000_000;

export type Regime = "NORMAL" | "ELEVATED" | "CASCADE_HALT";

/** NORMAL below $50M, ELEVATED from $50M, CASCADE_HALT from $150M (inclusive, matching the vault's `>=`). */
export function classifyRegime(liquidations1hUsd: number): Regime {
  if (typeof liquidations1hUsd !== "number" || !Number.isFinite(liquidations1hUsd) || liquidations1hUsd < 0) {
    throw new RiskMathError("liquidations1hUsd must be a finite, non-negative number");
  }
  if (liquidations1hUsd >= CASCADE_HALT_THRESHOLD_USD) return "CASCADE_HALT";
  if (liquidations1hUsd >= ELEVATED_THRESHOLD_USD) return "ELEVATED";
  return "NORMAL";
}
