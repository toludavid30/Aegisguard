import { describe, expect, it } from "vitest";
import { FLAGS } from "./flags";
import { RiskMathError } from "./scale";
import { cohortPenalty, computeSafetyScore, liquidityPenalty, macroPenalty, securityPenalty } from "./score";

const clean = { devSniperBps: 0, top10Bps: 0, flags: 0, poolLiquidityUsd: 1_000_000, regime: "NORMAL" } as const;

describe("computeSafetyScore (prd.md §6.1)", () => {
  it("scores a clean token 100", () => {
    expect(computeSafetyScore(clean)).toEqual({ cohort: 0, security: 0, liquidity: 0, macro: 0, score: 100 });
  });

  it("scores exactly 50 for a mixed-risk token", () => {
    // cohort: (6500 - 2500) / 200 = 20; liquidity < 50k = 20; ELEVATED = 10
    const result = computeSafetyScore({ ...clean, top10Bps: 6500, poolLiquidityUsd: 10_000, regime: "ELEVATED" });
    expect(result).toEqual({ cohort: 20, security: 0, liquidity: 20, macro: 10, score: 50 });
  });

  it("floors at 0 when every penalty maxes out", () => {
    const result = computeSafetyScore({
      devSniperBps: 10_000,
      top10Bps: 10_000,
      flags: FLAGS.HONEYPOT,
      poolLiquidityUsd: 0,
      regime: "CASCADE_HALT",
    });
    expect(result.score).toBe(0);
    expect(result.cohort + result.security + result.liquidity + result.macro).toBeGreaterThan(100);
  });

  it("lets a critical Go+ flag override any medium count (+40, not stacked)", () => {
    const medium = FLAGS.HIDDEN_OWNER | FLAGS.PROXY_UPGRADEABLE | FLAGS.HIGH_BUY_TAX;
    expect(securityPenalty(FLAGS.HONEYPOT)).toBe(40);
    expect(securityPenalty(FLAGS.MINTABLE)).toBe(40);
    expect(securityPenalty(FLAGS.SELL_TAX)).toBe(40);
    expect(securityPenalty(FLAGS.HONEYPOT | medium)).toBe(40);
    expect(computeSafetyScore({ ...clean, flags: FLAGS.HONEYPOT }).score).toBe(60);
  });

  it("adds 15 per medium warning, capped at 40", () => {
    expect(securityPenalty(0)).toBe(0);
    expect(securityPenalty(FLAGS.PROXY_UPGRADEABLE)).toBe(15);
    expect(securityPenalty(FLAGS.PROXY_UPGRADEABLE | FLAGS.HIDDEN_OWNER)).toBe(30);
    expect(securityPenalty(FLAGS.PROXY_UPGRADEABLE | FLAGS.HIDDEN_OWNER | FLAGS.HIGH_BUY_TAX)).toBe(40);
  });

  it("does not count the fail-closed bit as a security penalty (assembly zeroes the score instead)", () => {
    expect(securityPenalty(FLAGS.DATA_UNAVAILABLE)).toBe(0);
  });

  it("caps the cohort penalty at 40 and rounds fractions up", () => {
    expect(cohortPenalty(10_000, 10_000)).toBe(40);
    expect(cohortPenalty(2_700, 0)).toBe(40); // 1.5 * 27 = 40.5, capped
    expect(cohortPenalty(1, 0)).toBe(1); // 0.015 rounds up to a whole point
    expect(cohortPenalty(0, 2_500)).toBe(0); // top-10 penalty only starts above 25%
    expect(cohortPenalty(0, 2_501)).toBe(1);
    expect(cohortPenalty(1_500, 4_500)).toBe(33); // (3 * 1500 + 2000) / 200 = 32.5, rounded up
  });

  it("tiers liquidity at $50k and $250k", () => {
    expect(liquidityPenalty(0)).toBe(20);
    expect(liquidityPenalty(49_999)).toBe(20);
    expect(liquidityPenalty(50_000)).toBe(10);
    expect(liquidityPenalty(249_999)).toBe(10);
    expect(liquidityPenalty(250_000)).toBe(0);
  });

  it("maps regimes to macro penalties", () => {
    expect(macroPenalty("NORMAL")).toBe(0);
    expect(macroPenalty("ELEVATED")).toBe(10);
    expect(macroPenalty("CASCADE_HALT")).toBe(20);
  });

  it("always returns an integer in [0, 100]", () => {
    for (const devSniperBps of [0, 1, 777, 1500, 10_000]) {
      for (const top10Bps of [0, 2500, 4500, 9999, 10_000]) {
        for (const flags of [0, 0x08, 0x38, 0x07, 0xff]) {
          const { score } = computeSafetyScore({ devSniperBps, top10Bps, flags, poolLiquidityUsd: 60_000, regime: "ELEVATED" });
          expect(Number.isInteger(score)).toBe(true);
          expect(score).toBeGreaterThanOrEqual(0);
          expect(score).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it("rejects out-of-range or fractional basis points and non-byte flags", () => {
    expect(() => cohortPenalty(10_001, 0)).toThrow(RiskMathError);
    expect(() => cohortPenalty(0, 1.5)).toThrow(RiskMathError);
    expect(() => securityPenalty(256)).toThrow(RiskMathError);
    expect(() => liquidityPenalty(Number.NaN)).toThrow(RiskMathError);
  });
});
