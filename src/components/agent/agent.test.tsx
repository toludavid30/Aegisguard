// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentResponse } from "@/lib/agent/schema";
import type { AgentTradeInput } from "@/hooks/useAgentRun";

const grantMock = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const writes = vi.hoisted(() => ({ grant: vi.fn(), revoke: vi.fn() }));

vi.mock("wagmi", () => ({ useAccount: () => ({ address: "0x1111111111111111111111111111111111111111", isConnected: true }) }));
vi.mock("@/hooks/useAgentGrant", () => ({
  useAgentGrant: () => grantMock.value,
  useGrant: () => ({ grant: writes.grant, state: { status: "idle" }, reset: vi.fn(), busy: false }),
  useRevoke: () => ({ revoke: writes.revoke, state: { status: "idle" }, reset: vi.fn(), busy: false }),
}));

import { AgentRunner, type AgentRunnerProps } from "./AgentRunner";
import { AgentWalletCard } from "./AgentWalletCard";
import { GrantCard } from "./GrantCard";
import { HandshakeStages } from "./HandshakeStages";

const OWNER = "0x1111111111111111111111111111111111111111" as const;
const AGENT = "0x2222222222222222222222222222222222222222" as const;
const TX = `0x${"ab".repeat(32)}`;

const TRACE = (endpoint: string, patch: Partial<AgentResponse["inspectorTrace"][number]> = {}): AgentResponse["inspectorTrace"][number] => ({
  endpoint, method: "POST", authMode: "mcp-key", httpStatus: 200, latencyMs: 120, cacheHit: false, timestamp: "2026-12-01T00:00:00Z", sanitizedPayload: {}, ...patch,
});

const report = (decision: "TRADE" | "BLOCK" | "HALT", extra: Partial<AgentResponse> = {}): AgentResponse => ({
  dataSourceChain: "base-mainnet", executionChain: "base-sepolia", generatedAt: "2026-12-01T00:00:00Z",
  report: {
    token: { symbol: decision === "BLOCK" ? "KOODOG" : "WETH", mainnetAddress: "0xmain", sepoliaAddress: AGENT },
    goal: "audit_and_trade",
    decision,
    reasons: decision === "TRADE" ? [] : decision === "HALT" ? ["KOODOG is not in CoinMarketCap's cryptocurrency catalog"] : ["Safety score 31 is below 60", "Top-10 concentration is above the limit"],
    steps: [
      { kind: "resolve", tools: ["search_cryptos"], title: "Resolve the token", ok: decision !== "HALT", reasoning: "WETH is CoinMarketCap id 2396.", latencyMs: 212, cacheHit: false },
      { kind: "risk", tools: [], title: "Verify onchain risk", ok: true, reasoning: "Safety score 100, regime NORMAL, flags 0x0.", latencyMs: 0, cacheHit: false },
      { kind: "decide", tools: [], title: "Decide", ok: decision === "TRADE", reasoning: decision === "TRADE" ? "Every rule passed; the agent may swap up to 100 USDC." : "Refusing to trade: Safety score 31 is below 60.", latencyMs: 0, cacheHit: false },
    ],
    swap: { amountUsdc: 100, status: decision === "TRADE" ? "needs-wallet" : "skipped" },
  },
  mcp: {
    handshake: { protocolVersion: "2025-03-26", toolCount: 23, allowedToolsPresent: ["search_cryptos", "get_crypto_quotes_latest"], reused: false, sessionId: null },
    ledger: { mcpCalls: 3, cacheHits: 2, handshakeReused: false },
    auditsPerHour: 10,
    callsRemainingThisHour: 7,
  },
  inspectorTrace: [
    TRACE("mcp:initialize", { latencyMs: 180 }),
    TRACE("mcp:tools/list", { latencyMs: 90 }),
    TRACE("mcp:tools/call:search_cryptos", { sanitizedPayload: { arguments: { query: "WETH", limit: "3" }, result: [] } }),
    TRACE("mcp:tools/call:get_crypto_quotes_latest", { cacheHit: true, latencyMs: 0, sanitizedPayload: { arguments: { id: "2396" }, result: [] } }),
  ],
  ...extra,
});

beforeEach(() => {
  grantMock.value = { grant: undefined, remaining: undefined, isActive: false };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ liquidity: { deepestPoolAddress: "0xpool" } }), { status: 200 })));
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

function runnerProps(overrides: Partial<AgentRunnerProps> = {}, data: AgentResponse | null = null) {
  const auditRun = vi.fn(async (_token: string, _amount: number) => data); // eslint-disable-line @typescript-eslint/no-unused-vars
  const tradeFn = vi.fn(async (_input: AgentTradeInput) => undefined); // eslint-disable-line @typescript-eslint/no-unused-vars
  const props: AgentRunnerProps = {
    ready: { agent: true, funded: true, granted: true },
    audit: { state: data ? { status: "ready", data } : { status: "idle" }, run: auditRun, data },
    trade: { trade: tradeFn, state: { status: "idle" }, busy: false, simulation: undefined, reset: vi.fn() },
    minOutFor: () => 123n,
    owner: OWNER,
    ...overrides,
  };
  return { props, auditRun, tradeFn };
}

describe("AgentRunner", () => {
  it("is disabled until the agent exists, has gas and holds a budget, and says what is missing", () => {
    const { props } = runnerProps({ ready: { agent: true, funded: false, granted: false } });
    render(<AgentRunner {...props} />);
    expect((screen.getByRole("button", { name: /Run AI Agent Audit/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Agent has gas").closest("li")).toBeTruthy();
    expect(screen.getByText(/Generate the agent, send it gas and grant it a budget/)).toBeTruthy();
  });

  it("audits, then has the agent attempt executeAgentSwap with the clamped amount and no override on a TRADE", async () => {
    const user = userEvent.setup();
    const data = report("TRADE");
    const h = runnerProps({}, data);
    render(<AgentRunner {...h.props} />);
    await user.click(screen.getByRole("button", { name: /Run AI Agent Audit/ }));
    expect(h.auditRun).toHaveBeenCalledWith("WETH", 100);
    await waitFor(() => expect(h.tradeFn).toHaveBeenCalledTimes(1));
    expect(h.tradeFn.mock.calls[0]?.[0]).toMatchObject({ owner: OWNER, amountUsdc: "100", minAmountOut: 123n, override: false });
  });

  it("shows the agent's reasoning steps and the decision", () => {
    const { props } = runnerProps({}, report("TRADE"));
    render(<AgentRunner {...props} />);
    const steps = within(screen.getByLabelText("Agent reasoning steps")).getAllByRole("listitem");
    expect(steps).toHaveLength(3);
    expect(within(steps[0] as HTMLElement).getByTestId("step-meta").textContent).toMatch(/search_cryptos.*212 ms.*live call/);
    expect(screen.getByTestId("agent-decision").textContent).toMatch(/Decision: TRADE/);
  });

  it("fills the four MCP handshake stages from the server's traces and shows the call ledger", () => {
    const { props } = runnerProps({}, report("TRADE"));
    render(<AgentRunner {...props} />);
    const stages = [...screen.getByTestId("handshake").querySelectorAll(":scope > li")] as HTMLElement[];
    expect(stages).toHaveLength(4);
    expect(stages.map((s) => s.getAttribute("data-state"))).toEqual(["done", "done", "done", "done"]);
    expect(within(stages[0] as HTMLElement).getByText("none (the server is stateless)")).toBeTruthy();
    expect(within(stages[1] as HTMLElement).getByText("23")).toBeTruthy();
    expect(within(stages[2] as HTMLElement).getByText("query=WETH limit=3")).toBeTruthy();
    expect(within(stages[3] as HTMLElement).getByText("2 (1 live, 1 from cache)")).toBeTruthy();
    expect(within(stages[3] as HTMLElement).getByText(/30s cache saved 1 call/)).toBeTruthy();
    expect(screen.getByTestId("call-ledger").textContent).toMatch(/3 live, 2 saved by cache.*Audits remaining this hour: 7 of 10/);
    expect(screen.getByTestId("agent-report").textContent).not.toMatch(/USDC spent|\$0\.01|x40[2]/i);
  });

  it("waits, in text, before any audit has run", () => {
    render(<HandshakeStages data={null} />);
    const stages = within(screen.getByTestId("handshake")).getAllByRole("listitem");
    expect(stages.map((s) => s.getAttribute("data-state"))).toEqual(["pending", "pending", "pending", "pending"]);
    expect(stages[0]?.textContent).toMatch(/Waiting/);
  });

  it("never trades when the audit halts for missing data, even with the override on", async () => {
    const user = userEvent.setup();
    const h = runnerProps({}, report("HALT"));
    render(<AgentRunner {...h.props} />);
    await user.click(screen.getByRole("checkbox", { name: /Let the agent ignore its own BLOCK/ }));
    await user.click(screen.getByRole("button", { name: /Run AI Agent Audit/ }));
    await waitFor(() => expect(screen.getByTestId("agent-note").textContent).toMatch(/halted/));
    expect(h.tradeFn).not.toHaveBeenCalled();
    expect(screen.getByTestId("agent-decision").textContent).toMatch(/HALT/);
  });

  it("does not trade when the agent refuses, and explains the override", async () => {
    const user = userEvent.setup();
    const h = runnerProps({}, report("BLOCK"));
    render(<AgentRunner {...h.props} />);
    await user.click(screen.getByRole("button", { name: /Run AI Agent Audit/ }));
    await waitFor(() => expect(screen.getByTestId("agent-note").textContent).toMatch(/refused to trade/));
    expect(h.tradeFn).not.toHaveBeenCalled();
    expect(screen.getByTestId("agent-decision").textContent).toMatch(/BLOCK/);
    expect(screen.getByText("Safety score 31 is below 60", { selector: "li" })).toBeTruthy();
  });

  it("with the override on, sends a refused swap anyway so the contracts answer", async () => {
    const user = userEvent.setup();
    const h = runnerProps({}, report("BLOCK"));
    render(<AgentRunner {...h.props} />);
    await user.click(screen.getByRole("checkbox", { name: /Let the agent ignore its own BLOCK/ }));
    await user.click(screen.getByRole("button", { name: /Run AI Agent Audit/ }));
    await waitFor(() => expect(h.tradeFn).toHaveBeenCalledTimes(1));
    expect(h.tradeFn.mock.calls[0]?.[0]).toMatchObject({ override: true });
  });

  it("renders the decoded budget revert from the agent's attempt", () => {
    const h = runnerProps({
      trade: {
        trade: vi.fn(), busy: false, reset: vi.fn(), simulation: undefined,
        state: { status: "reverted", txHash: TX as `0x${string}`, error: { name: "BudgetExceeded", message: "Blocked by AgentBudgetGuard: the agent asked for 150.00 USDC but only 50.00 USDC of its budget is left", args: [150n, 50n] } as never },
      },
    }, report("TRADE"));
    render(<AgentRunner {...h.props} />);
    expect(screen.getByTestId("agent-swap").textContent).toMatch(/only 50.00 USDC of its budget is left/);
  });

  it("shows the fail-closed banner when the audit itself fails", () => {
    const h = runnerProps({
      audit: { state: { status: "error", httpStatus: 503, previous: null, error: { code: "UPSTREAM_5XX", message: "CMC is down", failClosed: true, details: { endpoint: "/v1/dex/holders/list" } } }, run: vi.fn(async () => null), data: null },
    });
    render(<AgentRunner {...h.props} />);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
});

describe("AgentWalletCard", () => {
  const funding = { state: { status: "idle" as const }, busy: false, onFund: vi.fn(), onReset: vi.fn() };

  it("offers to generate an agent when there is none, and warns the key stays in the tab", () => {
    render(<AgentWalletCard address={undefined} ethBalance={undefined} onCreate={vi.fn()} onDiscard={vi.fn()} canFund funding={funding} />);
    expect(screen.getByRole("button", { name: "Generate test agent" })).toBeTruthy();
    expect(screen.getByText(/never sent to the server/)).toBeTruthy();
  });

  it("shows the address, flags a low gas balance in text and lets the owner fund it", async () => {
    const user = userEvent.setup();
    render(<AgentWalletCard address={AGENT} ethBalance={0n} onCreate={vi.fn()} onDiscard={vi.fn()} canFund funding={funding} />);
    expect(screen.getByTestId("agent-address").textContent).toBe(AGENT);
    expect(screen.getByText("Needs gas")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /Send 0.0003 test ETH for gas/ }));
    expect(funding.onFund).toHaveBeenCalledTimes(1);
  });

  it("shows Funded with enough ETH", () => {
    render(<AgentWalletCard address={AGENT} ethBalance={300_000_000_000_000n} onCreate={vi.fn()} onDiscard={vi.fn()} canFund funding={funding} />);
    expect(screen.getByText("Funded")).toBeTruthy();
    expect(screen.getByTestId("agent-eth").textContent).toBe("0.00030 ETH");
  });
});

describe("GrantCard", () => {
  it("validates the form before any wallet prompt, then grants with exact base units", async () => {
    const user = userEvent.setup();
    render(<GrantCard agent={AGENT} connected />);
    await user.clear(screen.getByLabelText("Per-swap cap (USDC)"));
    await user.type(screen.getByLabelText("Per-swap cap (USDC)"), "900");
    await user.click(screen.getByRole("button", { name: "Grant budget to agent" }));
    expect(screen.getByRole("alert").textContent).toMatch(/larger than the total/);
    expect(writes.grant).not.toHaveBeenCalled();
    await user.clear(screen.getByLabelText("Per-swap cap (USDC)"));
    await user.type(screen.getByLabelText("Per-swap cap (USDC)"), "100");
    await user.click(screen.getByRole("button", { name: "Grant budget to agent" }));
    expect(writes.grant).toHaveBeenCalledWith(expect.objectContaining({ agent: AGENT, totalBudget: 500_000_000n, maxPerTx: 100_000_000n, durationSec: 3_600n }));
  });

  it("shows the live grant: cap, countdown, remaining budget and a one-click revoke", async () => {
    const user = userEvent.setup();
    const expires = BigInt(Math.floor(Date.now() / 1000) + 3_600);
    grantMock.value = {
      grant: { active: true, owner: OWNER, token: "0xt", totalBudget: 500_000_000n, spentAmount: 125_000_000n, maxPerTxAmount: 100_000_000n, expiresAt: expires },
      remaining: 375_000_000n, isActive: true,
    };
    render(<GrantCard agent={AGENT} connected />);
    expect(screen.getByTestId("grant-cap").textContent).toBe("100.00 USDC");
    expect(screen.getByTestId("grant-countdown").textContent).toMatch(/left$/);
    expect(screen.getByTestId("grant-remaining").textContent).toBe("375.00 of 500.00 USDC · 75%");
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("75");
    await user.click(screen.getByRole("button", { name: "Revoke agent" }));
    expect(writes.revoke).toHaveBeenCalledWith(AGENT);
  });

  it("labels an expired grant in text", () => {
    grantMock.value = {
      grant: { active: true, owner: OWNER, token: "0xt", totalBudget: 10n, spentAmount: 0n, maxPerTxAmount: 5n, expiresAt: 1n },
      remaining: 10n, isActive: false,
    };
    render(<GrantCard agent={AGENT} connected />);
    expect(screen.getByText("Expired", { selector: "span" })).toBeTruthy();
    expect(screen.getByTestId("grant-countdown").textContent).toBe("Expired");
  });
});
