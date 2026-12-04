import { describe, expect, it } from "vitest";
import { CASCADE_HALT_THRESHOLD_USD, ELEVATED_THRESHOLD_USD, classifyRegime } from "./regime";
import { RiskMathError } from "./scale";

describe("classifyRegime", () => {
  it("is NORMAL below $50M", () => {
    expect(classifyRegime(0)).toBe("NORMAL");
    expect(classifyRegime(22_729_914)).toBe("NORMAL");
    expect(classifyRegime(49_999_999)).toBe("NORMAL");
  });

  it("is ELEVATED from $50M up to but excluding $150M", () => {
    expect(classifyRegime(ELEVATED_THRESHOLD_USD)).toBe("ELEVATED");
    expect(classifyRegime(100_000_000)).toBe("ELEVATED");
    expect(classifyRegime(149_999_999)).toBe("ELEVATED");
  });

  it("is CASCADE_HALT at exactly $150,000,000 and above", () => {
    expect(classifyRegime(CASCADE_HALT_THRESHOLD_USD)).toBe("CASCADE_HALT");
    expect(classifyRegime(150_000_001)).toBe("CASCADE_HALT");
    expect(classifyRegime(5_000_000_000)).toBe("CASCADE_HALT");
  });

  it("rejects invalid input", () => {
    for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      expect(() => classifyRegime(bad)).toThrow(RiskMathError);
    }
  });
});
