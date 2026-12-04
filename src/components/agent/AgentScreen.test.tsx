// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectorProvider } from "@/components/inspector/InspectorProvider";

const walletState = vi.hoisted(() => ({ agent: null as null | { address: string } }));
const create = vi.hoisted(() => vi.fn());

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: "0x1111111111111111111111111111111111111111", isConnected: true, chainId: 84532 }),
  useSwitchChain: () => ({ switchChain: vi.fn(), isPending: false, error: null }),
  useReadContracts: () => ({ data: undefined }),
}));
vi.mock("@rainbow-me/rainbowkit", () => ({ ConnectButton: () => <button type="button">Connect Wallet</button> }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/hooks/useAgentWallet", () => ({
  AGENT_GAS_ETH: "0.0003",
  useAgentWallet: () => ({ agent: walletState.agent, create, discard: vi.fn(), ethBalance: walletState.agent ? 300_000_000_000_000n : undefined, refetchBalance: vi.fn() }),
  useFundAgent: () => ({ fund: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false }),
}));
vi.mock("@/hooks/useAgentGrant", () => ({
  useAgentGrant: () => ({ grant: undefined, remaining: undefined, isActive: false }),
  useGrant: () => ({ grant: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false }),
  useRevoke: () => ({ revoke: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false }),
}));
vi.mock("@/hooks/useAgentRun", () => ({
  useAgentAudit: () => ({ state: { status: "idle" }, run: vi.fn(async () => null), data: null, reset: vi.fn() }),
  useAgentTrade: () => ({ trade: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false, simulation: undefined }),
}));
vi.mock("@/hooks/useRadar", () => ({ useRegime: () => ({ data: null, state: { status: "loading", previous: null }, refresh: vi.fn() }) }));
vi.mock("@/components/web3/WrongChainGuard", () => ({ WrongChainGuard: () => null }));

import { AgentScreen } from "./AgentScreen";

let consoleProblems: unknown[][];
beforeEach(() => {
  walletState.agent = null;
  consoleProblems = [];
  vi.spyOn(console, "error").mockImplementation((...a) => void consoleProblems.push(a));
  vi.spyOn(console, "warn").mockImplementation((...a) => void consoleProblems.push(a));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mount = () => render(<InspectorProvider><AgentScreen /></InspectorProvider>);

describe("AgentScreen", () => {
  it("lays out the wallet, grant, agent runner  with no console errors", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Agent Guardrails" })).toBeTruthy();
    for (const name of [/Test agent wallet/, /Agent session grant/, /Run AI Agent Audit/]) {
      expect(screen.getAllByRole("heading", { name }).length).toBeGreaterThan(0);
    }
    expect((screen.getByRole("button", { name: /Run AI Agent Audit/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(consoleProblems).toEqual([]);
  });

  it("generates the agent from the browser with one click", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "Generate test agent" }));
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("lights up the runner preconditions once the agent exists and has gas", () => {
    walletState.agent = { address: "0x2222222222222222222222222222222222222222" };
    mount();
    expect(screen.getByTestId("agent-address").textContent).toBe("0x2222222222222222222222222222222222222222");
    expect(screen.getByLabelText("Preconditions").textContent).toMatch(/Agent generated/);
    expect(screen.getByLabelText("Preconditions").textContent).toMatch(/Budget granted/);
  });
});
