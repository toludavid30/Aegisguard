import { describe, expect, it } from "vitest";
import { RiskMathError } from "./scale";
import { estimatePriceImpact } from "./slippage";

describe("estimatePriceImpact (prd.md §6.3)", () => {
  it("matches the closed form with no contraction", () => {
    // L_eff = 1,000,000 * 1 / 2 = 500,000; impact = 10,000 / 510,000
    const result = estimatePriceImpact(10_000, 1_000_000, 0);
    expect(result.effectiveDepthUsd).toBe(500_000);
    expect(result.priceImpactPct).toBeCloseTo((10_000 / 510_000) * 100, 10);
  });

  it("deepens the impact as liquidity flees", () => {
    const calm = estimatePriceImpact(10_000, 1_000_000, 0);
    const stressed = estimatePriceImpact(10_000, 1_000_000, 0.5);
    expect(stressed.effectiveDepthUsd).toBe(250_000);
    expect(stressed.priceImpactPct).toBeGreaterThan(calm.priceImpactPct);
  });

  it("clamps delta to [0, 0.5]", () => {
    expect(estimatePriceImpact(1, 1_000, -3).delta).toBe(0);
    expect(estimatePriceImpact(1, 1_000, 0.9).delta).toBe(0.5);
    expect(estimatePriceImpact(1, 1_000, 0.9)).toEqual(estimatePriceImpact(1, 1_000, 0.5));
  });

  it("handles empty pools and empty trades", () => {
    expect(estimatePriceImpact(0, 1_000_000, 0.2).priceImpactPct).toBe(0);
    expect(estimatePriceImpact(500, 0, 0).priceImpactPct).toBe(100);
    expect(estimatePriceImpact(0, 0, 0).priceImpactPct).toBe(100);
  });

  it("stays within [0, 100] for extreme sizes", () => {
    for (const trade of [1e-9, 1, 1e6, 1e12, 1e18]) {
      const { priceImpactPct } = estimatePriceImpact(trade, 94_600_000, 0.3);
      expect(priceImpactPct).toBeGreaterThanOrEqual(0);
      expect(priceImpactPct).toBeLessThanOrEqual(100);
    }
  });

  it("rejects negative, non-finite and NaN inputs", () => {
    expect(() => estimatePriceImpact(-1, 100, 0)).toThrow(RiskMathError);
    expect(() => estimatePriceImpact(1, Number.POSITIVE_INFINITY, 0)).toThrow(RiskMathError);
    expect(() => estimatePriceImpact(1, 100, Number.NaN)).toThrow(RiskMathError);
  });
});
