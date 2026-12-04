import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { evaluatePreflight, type PreflightTelemetry } from "./preflight";

const CLEAN: PreflightTelemetry = { devSniperBps: 420, top10Bps: 410, flags: 0, safetyScore: 100, macroLiq1hUsd: 22_000_000n, poolLiquidityUsd: 94_000_000n };
const AMOUNT = 100_000_000n; // 100 USDC

const rowOf = (r: ReturnType<typeof evaluatePreflight>, id: string) => r.rows.find((x) => x.id === id);

describe("pre-flight checklist", () => {
  it("passes a clean token under the default policy and prints the numbers", () => {
    const result = evaluatePreflight(DEFAULT_POLICY, CLEAN, AMOUNT);
    expect(result.breached).toBe(false);
    expect(result.firstBreach).toBeUndefined();
    expect(result.rows.every((r) => r.status === "PASS")).toBe(true);
    expect(rowOf(result, "devSniper")).toMatchObject({ actual: "4.2%", relation: "<=", limit: "15.0%" });
    expect(rowOf(result, "cap")).toMatchObject({ actual: "100 USDC", limit: "1000 USDC" });
  });

  it("flags the design.md example: 28.4% against a 15.0% cap is a BREACH", () => {
    const result = evaluatePreflight(DEFAULT_POLICY, { ...CLEAN, devSniperBps: 2_840 }, AMOUNT);
    expect(rowOf(result, "devSniper")).toMatchObject({ actual: "28.4%", relation: ">", limit: "15.0%", status: "BREACH" });
    expect(result.firstBreach?.vaultError).toBe("DevSniperThresholdBreached");
  });

  it("matches the vault's boundaries exactly", () => {
    const at = (patch: Partial<PreflightTelemetry>) => evaluatePreflight(DEFAULT_POLICY, { ...CLEAN, ...patch }, AMOUNT);
    expect(rowOf(at({ devSniperBps: 1_500 }), "devSniper")?.status).toBe("PASS");
    expect(rowOf(at({ devSniperBps: 1_501 }), "devSniper")?.status).toBe("BREACH");
    expect(rowOf(at({ top10Bps: 4_500 }), "top10")?.status).toBe("PASS");
    expect(rowOf(at({ top10Bps: 4_501 }), "top10")?.status).toBe("BREACH");
    expect(rowOf(at({ safetyScore: 60 }), "score")?.status).toBe("PASS");
    expect(rowOf(at({ safetyScore: 59 }), "score")?.status).toBe("BREACH");
    expect(rowOf(at({ poolLiquidityUsd: 50_000n }), "pool")?.status).toBe("PASS");
    expect(rowOf(at({ poolLiquidityUsd: 49_999n }), "pool")?.status).toBe("BREACH");
    // Strict: liquidations exactly at the limit halt trading.
    expect(rowOf(at({ macroLiq1hUsd: 149_999_999n }), "macro")?.status).toBe("PASS");
    expect(rowOf(at({ macroLiq1hUsd: 150_000_000n }), "macro")).toMatchObject({ status: "BREACH", relation: ">=" });
  });

  it("applies the cap and the Go+ rules like the contract", () => {
    expect(rowOf(evaluatePreflight(DEFAULT_POLICY, CLEAN, 1_000_000_000n), "cap")?.status).toBe("PASS");
    expect(rowOf(evaluatePreflight(DEFAULT_POLICY, CLEAN, 1_000_000_001n), "cap")?.status).toBe("BREACH");
    expect(rowOf(evaluatePreflight(DEFAULT_POLICY, { ...CLEAN, flags: 0x10 }, AMOUNT), "flags")?.status).toBe("BREACH");
    const lenient = { ...DEFAULT_POLICY, blockCriticalGoPlus: false };
    expect(rowOf(evaluatePreflight(lenient, { ...CLEAN, flags: 0x10 }, AMOUNT), "flags")?.status).toBe("PASS");
    // Data unavailable blocks even when the toggle is off.
    expect(rowOf(evaluatePreflight(lenient, { ...CLEAN, flags: 0x80 }, AMOUNT), "flags")?.status).toBe("BREACH");
  });

  it("reports the first breach in the vault's own order", () => {
    const risky = { devSniperBps: 3_000, top10Bps: 7_000, flags: 0x10, safetyScore: 31, macroLiq1hUsd: 22_000_000n, poolLiquidityUsd: 7_000n };
    const result = evaluatePreflight(DEFAULT_POLICY, risky, AMOUNT);
    expect(result.firstBreach?.vaultError).toBe("GoPlusRiskBlocked");
    expect(result.rows.filter((r) => r.status === "BREACH").length).toBeGreaterThanOrEqual(5);
  });

  it("treats a wallet with no saved policy as fully blocked", () => {
    const result = evaluatePreflight(undefined, CLEAN, AMOUNT);
    expect(result.policySet).toBe(false);
    expect(result.breached).toBe(true);
    expect(result.firstBreach?.vaultError).toBe("SwapAmountExceedsCap");
    expect(evaluatePreflight({ ...DEFAULT_POLICY, maxSingleSwapUsd: 0n }, CLEAN, AMOUNT).policySet).toBe(false);
  });
});

describe("telemetryFrom", () => {
  it("turns the radar's decimal strings into bigint without losing precision", async () => {
    const { telemetryFrom } = await import("./preflight");
    const t = telemetryFrom({ devSniperBps: 1, top10Bps: 2, criticalRiskFlags: 16, safetyScore: 31, macroLiq1hUsd: "18446744073709551615", poolLiquidityUsd: "7294" });
    expect(t).toEqual({ devSniperBps: 1, top10Bps: 2, flags: 16, safetyScore: 31, macroLiq1hUsd: 18_446_744_073_709_551_615n, poolLiquidityUsd: 7_294n });
  });
});
