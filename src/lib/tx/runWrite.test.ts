import type { Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { IDLE, txReducer, type TxEvent, type TxState } from "./lifecycle";
import { runWrite, type SettleDeps } from "./runWrite";

const HASH = `0x${"ef".repeat(32)}` as Hex;

function harness(overrides: Partial<SettleDeps> = {}) {
  let state: TxState = IDLE;
  const seen: string[] = [];
  const dispatch = (event: TxEvent) => {
    state = txReducer(state, event);
    seen.push(state.status);
  };
  const deps: SettleDeps = {
    send: vi.fn(async () => HASH),
    waitForReceipt: vi.fn(async () => ({ status: "success" as const, blockNumber: 5n })),
    replay: vi.fn(async () => undefined),
    ...overrides,
  };
  return { deps, dispatch, get state() { return state; }, seen };
}

describe("runWrite", () => {
  it("goes straight from attesting to the wallet and confirms", async () => {
    const h = harness();
    await runWrite(h.deps, h.dispatch);
    expect(h.seen).toEqual(["attesting", "awaiting_wallet", "confirming_onchain", "confirmed"]);
    expect(h.state.txHash).toBe(HASH);
  });

  it("reports a wallet rejection as a stop", async () => {
    const h = harness({ send: vi.fn(async () => { throw new Error("User rejected the request."); }) });
    await runWrite(h.deps, h.dispatch);
    expect(h.state).toEqual({ status: "idle", notice: "You rejected the request in your wallet." });
  });

  it("replays a reverted transaction and keeps its hash", async () => {
    const h = harness({ waitForReceipt: vi.fn(async () => ({ status: "reverted" as const, blockNumber: 8n })) });
    await runWrite(h.deps, h.dispatch);
    expect(h.deps.replay).toHaveBeenCalledWith(8n);
    expect(h.state).toMatchObject({ status: "reverted", txHash: HASH });
  });
});
