import { describe, expect, it, vi } from "vitest";
import { faucetStatus, formatCooldown, FAUCET_COOLDOWN_MS, markFaucetUsed, type KeyValueStore } from "./faucet";
import { expectedOut, minOutFor } from "./quote";
import { executeQuickStart, planQuickStart, QUICK_START_VAULT_TARGET, type QuickStartState } from "./quickStart";

const USDC = 1_000_000n;
const base: QuickStartState = { walletBalance: 0n, vaultBalance: 0n, allowance: 0n, policySet: false, faucetReady: true };

describe("quick-start plan", () => {
  it("does everything for a brand new wallet, in order", () => {
    expect(planQuickStart(base)).toEqual({ steps: ["mint", "approve", "deposit", "policy"], depositAmount: QUICK_START_VAULT_TARGET });
  });

  it("skips what is already done", () => {
    expect(planQuickStart({ ...base, walletBalance: 600n * USDC }).steps).toEqual(["approve", "deposit", "policy"]);
    expect(planQuickStart({ ...base, walletBalance: 600n * USDC, allowance: 600n * USDC }).steps).toEqual(["deposit", "policy"]);
    expect(planQuickStart({ ...base, vaultBalance: 800n * USDC, policySet: false }).steps).toEqual(["policy"]);
    expect(planQuickStart({ ...base, vaultBalance: 800n * USDC, policySet: true })).toEqual({ steps: [], depositAmount: 0n });
  });

  it("deposits only the shortfall", () => {
    expect(planQuickStart({ ...base, vaultBalance: 200n * USDC, walletBalance: 1_000n * USDC, allowance: 1_000n * USDC, policySet: true })).toEqual({
      steps: ["deposit"],
      depositAmount: 300n * USDC,
    });
  });

  it("refuses to plan a mint during the faucet cooldown", () => {
    const plan = planQuickStart({ ...base, faucetReady: false });
    expect(plan.steps).toEqual([]);
    expect(plan.blocked).toMatch(/cooling down/);
    // A wallet that is already funded never needs the faucet.
    expect(planQuickStart({ ...base, faucetReady: false, walletBalance: 900n * USDC }).blocked).toBeUndefined();
  });
});

describe("quick-start executor", () => {
  it("runs steps in order and reports each status", async () => {
    const seen: string[] = [];
    const result = await executeQuickStart(["mint", "approve"], async () => true, (step, status) => seen.push(`${step}:${status}`));
    expect(result).toEqual({ completed: ["mint", "approve"] });
    expect(seen).toEqual(["mint:running", "mint:done", "approve:running", "approve:done"]);
  });

  it("stops at the first step that does not confirm and never fires the next one", async () => {
    const run = vi.fn(async (step: string) => step !== "approve");
    const result = await executeQuickStart(["mint", "approve", "deposit"], run);
    expect(result).toEqual({ completed: ["mint"], failedAt: "approve" });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("treats a thrown error as a failure", async () => {
    const result = await executeQuickStart(["deposit"], async () => {
      throw new Error("rejected");
    });
    expect(result.failedAt).toBe("deposit");
  });
});

describe("faucet cooldown", () => {
  const memory = (): KeyValueStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  };

  it("is ready until used, then locked for the cooldown, per address and case-insensitively", () => {
    const store = memory();
    expect(faucetStatus(store, "0xAbC", 1_000)).toEqual({ ready: true, retryInMs: 0 });
    markFaucetUsed(store, "0xAbC", 1_000);
    expect(faucetStatus(store, "0xabc", 1_000 + 10_000)).toEqual({ ready: false, retryInMs: FAUCET_COOLDOWN_MS - 10_000 });
    expect(faucetStatus(store, "0xabc", 1_000 + FAUCET_COOLDOWN_MS).ready).toBe(true);
    expect(faucetStatus(store, "0xother", 1_000 + 10_000).ready).toBe(true);
  });

  it("ignores a corrupt or future timestamp instead of locking the user out", () => {
    const store = memory();
    store.setItem("aegisguard.faucet.0xabc", "garbage");
    expect(faucetStatus(store, "0xabc", 5).ready).toBe(true);
    store.setItem("aegisguard.faucet.0xabc", String(10_000_000));
    expect(faucetStatus(store, "0xabc", 5).ready).toBe(true);
  });

  it("formats the wait", () => {
    expect(formatCooldown(45_000)).toBe("45s");
    expect(formatCooldown(125_000)).toBe("2m 05s");
  });
});

describe("router quote", () => {
  it("applies the rate and a rounded-down slippage floor", () => {
    const rate = { numerator: 10n ** 18n, denominator: 3_000n * USDC };
    const out = expectedOut(100n * USDC, rate);
    expect(out).toBe((100n * USDC * 10n ** 18n) / (3_000n * USDC));
    expect(minOutFor(out)).toBe(((out as bigint) * 9_900n) / 10_000n);
  });

  it("returns undefined for an unset rate and never invents a minimum", () => {
    expect(expectedOut(5n, undefined)).toBeUndefined();
    expect(expectedOut(5n, { numerator: 0n, denominator: 1n })).toBeUndefined();
    expect(expectedOut(5n, { numerator: 1n, denominator: 0n })).toBeUndefined();
    expect(minOutFor(undefined)).toBe(0n);
  });
});
