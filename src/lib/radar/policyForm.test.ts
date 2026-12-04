import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { DEFAULT_FORM, POLICY_FIELDS, isDirty, toForm, toPolicyInput } from "./policyForm";

describe("policy form", () => {
  it("round-trips the default policy exactly", () => {
    expect(toPolicyInput(toForm(DEFAULT_POLICY))).toEqual(DEFAULT_POLICY);
    expect(isDirty(DEFAULT_FORM, DEFAULT_POLICY)).toBe(false);
  });

  it("converts whole USDC to 6-decimal base units", () => {
    expect(toPolicyInput({ ...DEFAULT_FORM, maxSingleSwapUsdc: 250 }).maxSingleSwapUsd).toBe(250_000_000n);
  });

  it("clamps every field to the contract bound and survives NaN", () => {
    const wild = toPolicyInput({
      ...DEFAULT_FORM,
      maxDevSniperBps: 999_999,
      maxTop10Bps: -5,
      minSafetyScore: 400,
      maxMacroLiq1hUsd: Number.NaN,
      minPoolLiquidityUsd: Number.POSITIVE_INFINITY,
    });
    expect(wild.maxDevSniperBps).toBe(10_000);
    expect(wild.maxTop10Bps).toBe(0);
    expect(wild.minSafetyScore).toBe(100);
    expect(wild.maxMacroLiq1hUsd).toBe(0n);
    expect(wild.minPoolLiquidityUsd).toBe(0n);
  });

  it("flags unsaved edits and treats a missing onchain policy as dirty", () => {
    expect(isDirty({ ...DEFAULT_FORM, minSafetyScore: 61 }, DEFAULT_POLICY)).toBe(true);
    expect(isDirty(DEFAULT_FORM, undefined)).toBe(true);
  });

  it("covers every numeric RiskPolicy field with a slider", () => {
    expect(POLICY_FIELDS.map((f) => f.key).sort()).toEqual(
      ["maxDevSniperBps", "maxMacroLiq1hUsd", "maxSingleSwapUsdc", "maxTop10Bps", "minPoolLiquidityUsd", "minSafetyScore"].sort(),
    );
  });
});
