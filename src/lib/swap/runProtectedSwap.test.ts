import { encodeErrorResult, type Address, type Hex } from "viem";
import { describe, expect, it, vi, type Mock } from "vitest";
import { MERGED_ABI } from "@/lib/contracts/decodeContractError";
import { IDLE, txReducer, type TxEvent, type TxState } from "@/lib/tx/lifecycle";
import { AttestError } from "./attestClient";
import type { AttestResponse } from "./attestation";
import { runProtectedSwap, type SwapDeps, type SwapInput } from "./runProtectedSwap";

const USER = "0x1111111111111111111111111111111111111111" as Address;
const TOKEN_IN = "0x94D46FF90AC87D62F95c432d0f3f7BFA6BB454De" as Address;
const TOKEN_OUT = "0x7fADd8646CCfC81C8034CE01F59440884de76196" as Address;
const HASH = `0x${"cd".repeat(32)}` as Hex;

const ATTESTATION: AttestResponse = {
  attestation: { user: USER, tokenOut: TOKEN_OUT, devSniperBps: 0, top10Bps: 408, criticalRiskFlags: 0, safetyScore: 100, macroLiq1hUsd: 22_000_000n, poolLiquidityUsd: 94_000_000n, issuedAt: 1_800_000_000n, nonce: 3n },
  signature: `0x${"11".repeat(65)}` as Hex,
  digest: `0x${"22".repeat(32)}`,
  expiresAt: 1_800_000_060n,
};

const INPUT: SwapInput = { user: USER, tokenIn: TOKEN_IN, tokenOut: TOKEN_OUT, amountIn: 100_000_000n, minAmountOut: 0n, deadlineSec: 300n, bypassPreCheck: false };

function revert(name: string, args: unknown[]): Error {
  const data = encodeErrorResult({ abi: MERGED_ABI, errorName: name, args } as never);
  return Object.assign(new Error("execution reverted"), { cause: { raw: data } });
}

function harness(overrides: Partial<SwapDeps> = {}) {
  let state: TxState = IDLE;
  const seen: string[] = [];
  const dispatch = (event: TxEvent) => {
    state = txReducer(state, event);
    seen.push(state.status);
  };
  const deps = {
    fetchAttestation: vi.fn(async () => ATTESTATION),
    simulate: vi.fn(async () => undefined),
    send: vi.fn(async () => HASH),
    waitForReceipt: vi.fn(async () => ({ status: "success" as const, blockNumber: 99n })),
    replay: vi.fn(async () => undefined),
    nowSec: () => 1_800_000_000n,
    ...overrides,
  } as SwapDeps & Record<"fetchAttestation" | "simulate" | "send" | "waitForReceipt" | "replay", Mock>;
  return { deps, dispatch, get state() { return state; }, seen };
}

describe("runProtectedSwap", () => {
  it("confirms a clean swap through every state, fetching the attestation first", async () => {
    const h = harness();
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.seen).toEqual(["attesting", "awaiting_wallet", "confirming_onchain", "confirmed"]);
    expect(h.state).toMatchObject({ status: "confirmed", txHash: HASH, blockNumber: 99n });
    const request = h.deps.send.mock.calls[0]?.[0];
    expect(request?.params.deadline).toBe(1_800_000_300n);
    expect(request?.attestation.nonce).toBe(3n);
    expect(h.deps.send.mock.calls[0]?.[1]).toEqual({ forceGas: false });
  });

  it("fetches a brand-new attestation for every attempt", async () => {
    const h = harness();
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    const second = harness({ fetchAttestation: h.deps.fetchAttestation });
    await runProtectedSwap(second.deps, INPUT, second.dispatch);
    expect(h.deps.fetchAttestation).toHaveBeenCalledTimes(2);
  });

  it("stops at the pre-check with the decoded breach and never opens the wallet", async () => {
    const h = harness({ simulate: vi.fn(async () => { throw revert("DevSniperThresholdBreached", [2840, 1500]); }) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("reverted");
    expect(h.state.preCheck).toBe(true);
    expect(h.state.error?.message).toBe("Blocked by AegisGuardVault: Dev+Sniper 28.4% exceeds your 15.0% cap");
    expect(h.deps.send).not.toHaveBeenCalled();
  });

  it("with the pre-check bypassed, sends anyway with forced gas and decodes the real on-chain revert", async () => {
    const h = harness({
      waitForReceipt: vi.fn(async () => ({ status: "reverted" as const, blockNumber: 7n })),
      replay: vi.fn(async () => { throw revert("GoPlusRiskBlocked", [16]); }),
    });
    const onSimulation = vi.fn();
    h.deps.onSimulation = onSimulation;
    h.deps.simulate.mockRejectedValueOnce(revert("GoPlusRiskBlocked", [16]));
    await runProtectedSwap(h.deps, { ...INPUT, bypassPreCheck: true }, h.dispatch);
    // The simulation runs only to show the decoded error; it must not stop the real submit.
    expect(h.deps.simulate).toHaveBeenCalledTimes(1);
    expect(onSimulation.mock.calls[0]?.[0]).toMatchObject({ name: "GoPlusRiskBlocked" });
    expect(h.deps.send.mock.calls[0]?.[1]).toEqual({ forceGas: true });
    expect(h.deps.replay).toHaveBeenCalledWith(expect.anything(), USER, 7n);
    expect(h.state).toMatchObject({ status: "reverted", txHash: HASH });
    expect(h.state.preCheck).toBeUndefined();
    expect(h.state.error?.name).toBe("GoPlusRiskBlocked");
    expect(h.state.error?.message).toContain("upgradeable proxy");
  });

  it("with the pre-check bypassed, a passing simulation reports null and the swap still goes through", async () => {
    const h = harness();
    const onSimulation = vi.fn();
    h.deps.onSimulation = onSimulation;
    await runProtectedSwap(h.deps, { ...INPUT, bypassPreCheck: true }, h.dispatch);
    expect(onSimulation).toHaveBeenCalledWith(null);
    expect(h.state.status).toBe("confirmed");
  });

  it("treats a wallet rejection as a stop, not a revert", async () => {
    const h = harness({ send: vi.fn(async () => { throw new Error("User rejected the request."); }) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state).toEqual({ status: "idle", notice: "You rejected the request in your wallet." });
  });

  it("decodes a revert surfaced by the wallet's own gas estimation", async () => {
    const h = harness({ send: vi.fn(async () => { throw revert("SafetyScoreTooLow", [41, 60]); }) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("reverted");
    expect(h.state.error?.message).toContain("safety score 41 is below your minimum of 60");
  });

  it("fails closed with an explanation when the attestation is refused", async () => {
    const h = harness({ fetchAttestation: vi.fn(async () => { throw new AttestError("Required CMC data unavailable: security", 503, true); }) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("idle");
    expect(h.state.notice).toContain("fail closed");
    expect(h.deps.send).not.toHaveBeenCalled();
  });

  it("stops cleanly when the receipt cannot be read", async () => {
    const h = harness({ waitForReceipt: vi.fn(async () => { throw new Error("rpc timeout"); }) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state).toEqual({ status: "idle", notice: "rpc timeout" });
  });

  it("still reports a revert when the replay cannot recover the reason", async () => {
    const h = harness({ waitForReceipt: vi.fn(async () => ({ status: "reverted" as const, blockNumber: 7n })) });
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("reverted");
    expect(h.state.txHash).toBe(HASH);
  });
});
