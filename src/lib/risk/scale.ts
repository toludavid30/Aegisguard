/**
 * Integer scaling for EIP-712 and Solidity (rules.md §4.1). Floating point never crosses into signed data.
 * Percentages round UP to basis points; pool liquidity rounds DOWN; liquidation stress rounds UP.
 */

export class RiskMathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RiskMathError";
  }
}

export const BPS_MAX = 10_000;
export const UINT64_MAX = 2n ** 64n - 1n;

/** Tolerance (in the unit being scaled) for float noise such as `0.07 * 100 === 7.000000000000001`. */
const PRECISION_DIGITS = 6;

function assertFiniteNonNegative(value: number, label: string): void {
  if (typeof value !== "number" || Number.isNaN(value)) throw new RiskMathError(`${label} is NaN`);
  if (!Number.isFinite(value)) throw new RiskMathError(`${label} is not finite`);
  if (value < 0) throw new RiskMathError(`${label} is negative`);
}

/** Strips binary float noise before a ceil/floor so exact inputs are not nudged a whole unit. */
function denoise(value: number): number {
  return Number(value.toFixed(PRECISION_DIGITS));
}

/** Percent (0..100) to basis points (0..10000), rounded up and clamped. 14.9999% becomes 1500. */
export function percentToBps(percent: number): number {
  assertFiniteNonNegative(percent, "percent");
  return Math.min(BPS_MAX, Math.ceil(denoise(percent * 100)));
}

/** Pool liquidity in USD to a whole-dollar uint64, rounded DOWN (conservative for liquidity). */
export function liquidityUsdToUint64(usd: number): bigint {
  assertFiniteNonNegative(usd, "liquidityUsd");
  return clampUint64(Math.floor(denoise(usd)));
}

/** Liquidation stress in USD to a whole-dollar uint64, rounded UP (conservative for stress). */
export function stressUsdToUint64(usd: number): bigint {
  assertFiniteNonNegative(usd, "stressUsd");
  return clampUint64(Math.ceil(denoise(usd)));
}

function clampUint64(whole: number): bigint {
  const value = BigInt(whole);
  return value > UINT64_MAX ? UINT64_MAX : value;
}

/** Integer score clamp for the uint8 `safetyScore` field. */
export function clampScore(score: number): number {
  assertFiniteNonNegative(score, "score");
  return Math.min(100, Math.floor(score));
}
