import { describe, expect, it } from "vitest";
import { createAgent, discardAgent, loadAgent, type SessionStore } from "./ephemeralKey";
import { buildGrantInput, formatCountdown, MAX_GRANT_SECONDS, remainingPercent } from "./grantForm";

const memory = (): SessionStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
const AGENT = "0x2222222222222222222222222222222222222222";
const TOKEN = "0x3333333333333333333333333333333333333333";

describe("ephemeral agent key", () => {
  it("creates a wallet, keeps it for the tab and reloads the same address", () => {
    const store = memory();
    expect(loadAgent(store)).toBeNull();
    const created = createAgent(store);
    expect(created.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    expect(loadAgent(store)?.address).toBe(created.address);
  });

  it("gives each new agent a different key, and discarding forgets it", () => {
    const store = memory();
    const first = createAgent(store);
    const second = createAgent(store);
    expect(second.address).not.toBe(first.address);
    discardAgent(store);
    expect(loadAgent(store)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("throws away a corrupt stored value instead of using it", () => {
    const store = memory();
    store.setItem("aegisguard.agent.session.v1", "not a key");
    expect(loadAgent(store)).toBeNull();
    expect(store.data.size).toBe(0);
  });

  it("hands out an account that signs but exposes no key material", async () => {
    const wallet = createAgent(memory());
    const signature = await wallet.account.signMessage({ message: "aegis" });
    expect(signature).toMatch(/^0x[0-9a-fA-F]{130}$/);
    const surface = JSON.stringify(Object.keys(wallet.account));
    expect(surface).not.toMatch(/privateKey/i);
    expect(JSON.stringify(wallet)).not.toMatch(/0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/);
  });
});

describe("grant form", () => {
  const base = { agent: AGENT as `0x${string}`, token: TOKEN as `0x${string}`, totalUsdc: "500", perTxUsdc: "100", durationSec: 3_600 };

  it("converts to base units and bigint seconds", () => {
    expect(buildGrantInput(base)).toEqual({ ok: true, value: { agent: AGENT, token: TOKEN, totalBudget: 500_000_000n, maxPerTx: 100_000_000n, durationSec: 3_600n } });
  });

  it("rejects what the contract would reject, with a plain sentence", () => {
    expect(buildGrantInput({ ...base, totalUsdc: "0" })).toMatchObject({ ok: false, error: expect.stringMatching(/total budget/) });
    expect(buildGrantInput({ ...base, perTxUsdc: "abc" })).toMatchObject({ ok: false, error: expect.stringMatching(/per-swap cap/) });
    expect(buildGrantInput({ ...base, perTxUsdc: "600" })).toMatchObject({ ok: false, error: expect.stringMatching(/larger than the total/) });
    expect(buildGrantInput({ ...base, durationSec: 0 }).ok).toBe(false);
    expect(buildGrantInput({ ...base, durationSec: MAX_GRANT_SECONDS + 1 }).ok).toBe(false);
    expect(buildGrantInput({ ...base, durationSec: MAX_GRANT_SECONDS }).ok).toBe(true);
  });

  it("formats the expiry countdown", () => {
    expect(formatCountdown(1_000n + 3_725n, 1_000n)).toBe("1h 02m left");
    expect(formatCountdown(1_000n + 125n, 1_000n)).toBe("2m 05s left");
    expect(formatCountdown(1_000n + 9n, 1_000n)).toBe("9s left");
    expect(formatCountdown(1_000n, 1_000n)).toBe("0s left");
    expect(formatCountdown(999n, 1_000n)).toBe("Expired");
  });

  it("computes the remaining-budget bar", () => {
    expect(remainingPercent(500n, 0n)).toBe(100);
    expect(remainingPercent(500n, 125n)).toBe(75);
    expect(remainingPercent(500n, 500n)).toBe(0);
    expect(remainingPercent(500n, 900n)).toBe(0);
    expect(remainingPercent(0n, 0n)).toBe(0);
  });
});
