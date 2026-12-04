import { RiskMathError } from "./scale";

export const DELTA_MIN = 0;
export const DELTA_MAX = 0.5;

export interface PriceImpact {
  /** Liquidity contraction actually applied, clamped to [0, 0.5]. */
  delta: number;
  /** L_eff = L_pool * (1 - delta) / 2, in USD. */
  effectiveDepthUsd: number;
  /** V / (L_eff + V) * 100. Always within [0, 100]. */
  priceImpactPct: number;
}

function assertFiniteNonNegative(value: number, label: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new RiskMathError(`${label} must be a finite, non-negative number`);
  }
}

/**
 * Constant-product stress slippage (prd.md §6.3). `delta` is the share of LP depth that flees during a
 * cascade; out-of-range values are clamped to [0, 0.5] rather than rejected so a slider can never break it.
 */
export function estimatePriceImpact(tradeUsd: number, poolLiquidityUsd: number, delta: number): PriceImpact {
  assertFiniteNonNegative(tradeUsd, "tradeUsd");
  assertFiniteNonNegative(poolLiquidityUsd, "poolLiquidityUsd");
  if (typeof delta !== "number" || Number.isNaN(delta)) throw new RiskMathError("delta is NaN");
  const appliedDelta = Math.min(DELTA_MAX, Math.max(DELTA_MIN, delta));

  const effectiveDepthUsd = (poolLiquidityUsd * (1 - appliedDelta)) / 2;
  const denominator = effectiveDepthUsd + tradeUsd;
  // No depth and no trade: nothing to move, but an empty pool is the worst case for any real trade.
  const priceImpactPct = denominator === 0 ? 100 : (tradeUsd / denominator) * 100;
  return { delta: appliedDelta, effectiveDepthUsd, priceImpactPct };
}
