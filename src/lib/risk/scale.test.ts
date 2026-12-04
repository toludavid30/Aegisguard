import { describe, expect, it } from "vitest";
import {
  BPS_MAX,
  RiskMathError,
  UINT64_MAX,
  clampScore,
  liquidityUsdToUint64,
  percentToBps,
  stressUsdToUint64,
} from "./scale";

describe("percentToBps", () => {
  it("rounds up so rounding never weakens a safety threshold", () => {
    expect(percentToBps(14.9999)).toBe(1500);
    expect(percentToBps(14.0001)).toBe(1401);
    expect(percentToBps(0.0001)).toBe(1);
  });

  it("keeps exact values exact despite float noise", () => {
    expect(percentToBps(15)).toBe(1500);
    expect(percentToBps(0.07)).toBe(7); // 0.07 * 100 === 7.000000000000001 in IEEE-754
    expect(percentToBps(0.29)).toBe(29);
    expect(percentToBps(45)).toBe(4500);
  });

  it("covers the bounds and clamps above 100%", () => {
    expect(percentToBps(0)).toBe(0);
    expect(percentToBps(100)).toBe(BPS_MAX);
    expect(percentToBps(105.5)).toBe(BPS_MAX);
    expect(percentToBps(2_559_974_310_080.6)).toBe(BPS_MAX);
  });

  it("rejects NaN, Infinity and negatives", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0.01]) {
      expect(() => percentToBps(bad)).toThrow(RiskMathError);
    }
  });
});

describe("USD scaling", () => {
  it("floors pool liquidity (conservative for liquidity)", () => {
    expect(liquidityUsdToUint64(7273.98511)).toBe(7273n);
    expect(liquidityUsdToUint64(0.99)).toBe(0n);
    expect(liquidityUsdToUint64(50_000)).toBe(50_000n);
  });

  it("ceils liquidation stress (conservative for stress)", () => {
    expect(stressUsdToUint64(22_729_914.01)).toBe(22_729_915n);
    expect(stressUsdToUint64(149_999_999.2)).toBe(150_000_000n);
    expect(stressUsdToUint64(150_000_000)).toBe(150_000_000n);
    expect(stressUsdToUint64(0)).toBe(0n);
  });

  it("clamps to uint64 and rejects invalid input", () => {
    expect(liquidityUsdToUint64(1e30)).toBe(UINT64_MAX);
    expect(stressUsdToUint64(Number.MAX_VALUE)).toBe(UINT64_MAX);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
      expect(() => liquidityUsdToUint64(bad)).toThrow(RiskMathError);
      expect(() => stressUsdToUint64(bad)).toThrow(RiskMathError);
    }
  });
});

describe("clampScore", () => {
  it("floors and caps at 100", () => {
    expect(clampScore(82.9)).toBe(82);
    expect(clampScore(250)).toBe(100);
    expect(() => clampScore(-1)).toThrow(RiskMathError);
  });
});

/** Deterministic PRNG so a failure is reproducible. */
function mulberry32(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("property: scaled outputs are integers within bounds", () => {
  it("holds for 5,000 random magnitudes", () => {
    const random = mulberry32(20261128);
    for (let i = 0; i < 5000; i += 1) {
      const magnitude = 10 ** (random() * 14 - 4); // 1e-4 .. 1e10
      const percent = random() * 120;

      const bps = percentToBps(percent);
      expect(Number.isInteger(bps)).toBe(true);
      expect(bps).toBeGreaterThanOrEqual(0);
      expect(bps).toBeLessThanOrEqual(BPS_MAX);
      expect(bps).toBeGreaterThanOrEqual(Math.min(BPS_MAX, Math.floor(percent * 100))); // never below the true value

      const floored = liquidityUsdToUint64(magnitude);
      const ceiled = stressUsdToUint64(magnitude);
      expect(floored >= 0n && floored <= UINT64_MAX).toBe(true);
      expect(ceiled >= 0n && ceiled <= UINT64_MAX).toBe(true);
      expect(Number(floored)).toBeLessThanOrEqual(magnitude + 1e-6);
      expect(Number(ceiled)).toBeGreaterThanOrEqual(magnitude - 1e-6);
      expect(ceiled - floored).toBeLessThanOrEqual(1n);
    }
  });
});
