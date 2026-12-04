import { encodeErrorResult, getAddress, type Hex } from "viem";
import { describe, expect, it, vi } from "vitest";
import { handleAttest } from "@/lib/api/attest";
import { agentBudgetGuardAbi } from "@/lib/contracts/abis";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import { runProtectedSwap, type SwapInput } from "@/lib/swap/runProtectedSwap";
import { txReducer, IDLE, type TxEvent, type TxState } from "@/lib/tx/lifecycle";
import { fixtureDeps } from "@/test/api-deps";
import { createAgent, type SessionStore } from "./ephemeralKey";
import { AGENT_FORCED_GAS, buildAgentSwapDeps } from "./swapDeps";

const OWNER = getAddress("0x1111111111111111111111111111111111111111");
const MUSDC = baseSepoliaAddresses.mUSDC as `0x${string}`;
const MWETH = baseSepoliaAddresses.mWETH as `0x${string}`;
const FIXED_KEY = `0x${"7a".repeat(32)}` as const;
const HASH = `0x${"ef".repeat(32)}` as Hex;
const INPUT: SwapInput = { user: OWNER, tokenIn: MUSDC, tokenOut: MWETH, amountIn: 100_000_000n, minAmountOut: 0n, deadlineSec: 300n, bypassPreCheck: false };

const store: SessionStore = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const agent = createAgent(store, () => FIXED_KEY);

function revertData(name: "BudgetExceeded" | "PerTxCapExceeded", args: readonly [bigint, bigint]): Error {
  const data = encodeErrorResult({ abi: agentBudgetGuardAbi, errorName: name, args } as never);
  return Object.assign(new Error("execution reverted"), { data });
}

function harness(overrides: Partial<Parameters<typeof buildAgentSwapDeps>[0]> = {}) {
  const apiDeps = fixtureDeps({ nonce: 3n });
  const fetchCalls: { url: string; init?: RequestInit }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    fetchCalls.push({ url: String(input), ...(init ? { init } : {}) });
    return handleAttest(new Request("http://localhost/api/attest", { method: "POST", headers: { "content-type": "application/json" }, body: String(init?.body) }), apiDeps);
  }) as typeof fetch;
  const chain = {
    simulateContract: vi.fn<(args: Record<string, unknown>) => Promise<unknown>>(async () => undefined),
    call: vi.fn<(args: { account: `0x${string}`; to: `0x${string}`; data: Hex; blockNumber: bigint }) => Promise<unknown>>(async () => undefined),
    waitForTransactionReceipt: vi.fn<(args: { hash: Hex }) => Promise<{ status: "success" | "reverted"; blockNumber: bigint }>>(async () => ({ status: "success", blockNumber: 9n })),
  };
  const signer = { writeContract: vi.fn<(args: Record<string, unknown>) => Promise<Hex>>(async () => HASH) };
  const deps = buildAgentSwapDeps({ owner: OWNER, agent, chain, signer, fetchImpl, nowSec: () => 1_800_000_000n, ...overrides });
  let state: TxState = IDLE;
  const dispatch = (event: TxEvent) => void (state = txReducer(state, event));
  return { deps, chain, signer, fetchCalls, dispatch, get state() { return state; } };
}

describe("agent swap dependencies", () => {
  it("asks for the OWNER's attestation, simulates as the agent, and signs with the agent's own account", async () => {
    const h = harness();
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("confirmed");

    expect(JSON.parse(String(h.fetchCalls[0]?.init?.body))).toEqual({ user: OWNER, tokenOut: MWETH });
    const sim = h.chain.simulateContract.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sim).toMatchObject({ functionName: "executeAgentSwap", account: agent.address });
    expect((sim.args as unknown[])[0]).toBe(OWNER);
    const sent = h.signer.writeContract.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(sent).toMatchObject({ functionName: "executeAgentSwap", account: agent.account });
    expect(sent.gas).toBeUndefined();
  });

  it("never sends the agent key anywhere: not in a request body, URL, header or the signer's arguments", async () => {
    const h = harness();
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    const outbound = JSON.stringify(h.fetchCalls.map((c) => [c.url, c.init?.body, c.init?.headers]));
    expect(outbound).not.toContain(FIXED_KEY.slice(2));
    expect(outbound.toLowerCase()).not.toContain(agent.address.slice(2).toLowerCase()); // the agent address is not needed server-side either
    expect(JSON.stringify(h.signer.writeContract.mock.calls, (_k, v) => (typeof v === "bigint" ? v.toString() : typeof v === "object" && v && "signMessage" in v ? "[account]" : v))).not.toContain(FIXED_KEY.slice(2));
  });

  it("stops before sending when the guard would revert, and shows the decoded budget error", async () => {
    const h = harness();
    h.chain.simulateContract.mockRejectedValueOnce(revertData("BudgetExceeded", [150_000_000n, 50_000_000n]));
    await runProtectedSwap(h.deps, INPUT, h.dispatch);
    expect(h.state.status).toBe("reverted");
    expect(h.state.preCheck).toBe(true);
    expect(h.state.error?.name).toBe("BudgetExceeded");
    expect(h.signer.writeContract).not.toHaveBeenCalled();
  });

  it("with the override on, sends with forced gas anyway and decodes the real onchain revert", async () => {
    const onSimulation = vi.fn();
    const h = harness({ onSimulation });
    h.chain.simulateContract.mockRejectedValueOnce(revertData("PerTxCapExceeded", [100_000_000n, 25_000_000n]));
    h.chain.waitForTransactionReceipt.mockResolvedValueOnce({ status: "reverted", blockNumber: 12n });
    h.chain.call.mockRejectedValueOnce(revertData("PerTxCapExceeded", [100_000_000n, 25_000_000n]));
    await runProtectedSwap(h.deps, { ...INPUT, bypassPreCheck: true }, h.dispatch);

    expect(onSimulation.mock.calls[0]?.[0]).toMatchObject({ name: "PerTxCapExceeded" });
    expect((h.signer.writeContract.mock.calls[0]?.[0] as Record<string, unknown>).gas).toBe(AGENT_FORCED_GAS);
    expect(h.chain.call).toHaveBeenCalledWith(expect.objectContaining({ account: agent.address, blockNumber: 12n }));
    expect(h.state).toMatchObject({ status: "reverted", txHash: HASH });
    expect(h.state.error?.name).toBe("PerTxCapExceeded");
    expect(h.state.error?.message).toMatch(/100.00 USDC exceeds its/);
  });
});
