// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectorProvider } from "@/components/inspector/InspectorProvider";
import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import type { RadarResponse, RegimeResponse } from "@/lib/radar/schema";
import { radarFixture, regimeFixture } from "@/test/radar-fixture";

const swapSpy = vi.fn();
const swapHookState = { state: { status: "idle" } as { status: string; notice?: string }, simulation: undefined as unknown, busy: false };
let account: { address: string | undefined; isConnected: boolean } = { address: "0x1111111111111111111111111111111111111111", isConnected: true };
let swapData: Record<string, unknown>;

vi.mock("wagmi", () => ({
  useAccount: () => ({ ...account, chainId: 84532 }),
  useSwitchChain: () => ({ switchChain: vi.fn(), isPending: false, error: null }),
}));
vi.mock("@rainbow-me/rainbowkit", () => ({ ConnectButton: () => <button type="button">Connect Wallet</button> }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/hooks/useSwapData", () => ({ useSwapData: () => swapData }));
vi.mock("@/hooks/useProtectedSwap", () => ({
  useProtectedSwap: () => ({ swap: swapSpy, reset: vi.fn(), ...swapHookState }),
}));
vi.mock("@/hooks/useVault", () => ({
  useDeposit: () => ({ deposit: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false, step: "idle" }),
  useWithdraw: () => ({ withdraw: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false }),
  useVaultBalance: () => ({ data: 0n }),
}));
vi.mock("@/hooks/useWriteFlow", () => ({ useWriteFlow: () => ({ run: vi.fn(async () => "confirmed"), state: { status: "idle" }, reset: vi.fn(), busy: false }) }));
vi.mock("@/hooks/usePolicy", () => ({ usePolicy: () => ({ policy: undefined, isSet: false }), useSetPolicy: () => ({}) }));
vi.mock("@/components/web3/WrongChainGuard", () => ({ WrongChainGuard: () => null }));

import { SwapScreen } from "./SwapScreen";

class SilentEventSource {
  constructor(public url: string) {}
  addEventListener() {}
  close() {}
}

let clean: RadarResponse;
let risky: RadarResponse;
let regime: RegimeResponse;
beforeAll(async () => {
  [clean, risky, regime] = await Promise.all([radarFixture("WETH"), radarFixture("KOODOG"), regimeFixture()]);
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let radarHandler: (token: string) => Response;
let consoleErrors: unknown[][];

beforeEach(() => {
  swapSpy.mockReset();
  swapHookState.state = { status: "idle" };
  swapHookState.simulation = undefined;
  account = { address: "0x1111111111111111111111111111111111111111", isConnected: true };
  swapData = {
    walletBalance: 900_000_000n, vaultBalance: 500_000_000n, allowance: 0n, policy: DEFAULT_POLICY, policySet: true, policyLoading: false,
    rate: { numerator: 10n ** 18n, denominator: 3_000_000_000n }, expectedOut: 33_333_333_333_333_333n, loaded: true,
  };
  consoleErrors = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void consoleErrors.push(args));
  vi.spyOn(console, "warn").mockImplementation((...args) => void consoleErrors.push(args));
  vi.stubGlobal("EventSource", SilentEventSource);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => undefined });
  radarHandler = (token) => json(token === "KOODOG" ? risky : clean);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      if (input.startsWith("/api/regime")) return json(regime);
      if (input.startsWith("/api/radar")) return radarHandler(new URL(input, "http://x").searchParams.get("token") ?? "");
      return json({}, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const mount = () => render(<InspectorProvider><SwapScreen /></InspectorProvider>);
const swapButton = () => screen.getByRole("button", { name: /Swap with AegisGuard|Send anyway/ });

describe("SwapScreen", () => {
  it("pins both presets, shows both chains and enables the clean preset when every check passes", async () => {
    mount();
    expect(screen.getByRole("button", { name: /Preset A: Clean Blue-Chip Pool/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Preset B: High-Risk Sniper Token/ })).toBeTruthy();
    expect(screen.getByText("Data: base-mainnet")).toBeTruthy();
    expect(screen.getByText("Execution: base-sepolia")).toBeTruthy();
    const checklist = await screen.findByTestId("preflight-rows");
    expect(within(checklist).getAllByText("PASS").length).toBe(7);
    await waitFor(() => expect((swapButton() as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByTestId("expected-out").textContent).toBe("0.033333");
    expect(consoleErrors).toEqual([]);
  });

  it("sends the exact swap with 1% slippage, a 5 minute deadline and the bypass flag off", async () => {
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect((swapButton() as HTMLButtonElement).disabled).toBe(false));
    await user.click(swapButton());
    expect(swapSpy).toHaveBeenCalledTimes(1);
    expect(swapSpy.mock.calls[0]?.[0]).toEqual({
      tokenIn: baseSepoliaAddresses.mUSDC,
      tokenOut: baseSepoliaAddresses.mWETH,
      amountIn: 100_000_000n,
      minAmountOut: (33_333_333_333_333_333n * 9_900n) / 10_000n,
      deadlineSec: 300n,
      bypassPreCheck: false,
    });
  });

  it("blocks the risky preset in the UI, naming the vault error it would hit", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Preset B/ }));
    const reason = await screen.findByTestId("blocked-reason");
    expect(reason.textContent).toMatch(/Blocked by your policy/);
    expect(reason.textContent).toMatch(/GoPlusRiskBlocked/);
    expect((swapButton() as HTMLButtonElement).disabled).toBe(true);
    const rows = screen.getByTestId("preflight-rows");
    expect(within(rows).getAllByText("BREACH").length).toBeGreaterThanOrEqual(4);
  });

  it("lets the bypass toggle through and tells the user the transaction will really revert", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Preset B/ }));
    await screen.findByTestId("blocked-reason");
    await user.click(screen.getByRole("checkbox", { name: /Bypass UI Pre-Check \(Test Smart Contract Firewall\)/ }));
    await waitFor(() => expect((swapButton() as HTMLButtonElement).disabled).toBe(false));
    expect(swapButton().textContent).toBe("Send anyway and watch it revert");
    expect(screen.getByTestId("bypass-callout").className).toMatch(/border-dashed/);
    await user.click(swapButton());
    expect(swapSpy.mock.calls[0]?.[0]).toMatchObject({ tokenOut: baseSepoliaAddresses.mDEGEN, bypassPreCheck: true });
  });

  it("turns the bypass off again when the preset changes, so a risky choice is never sticky", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Preset B/ }));
    await user.click(screen.getByRole("checkbox", { name: /Bypass UI Pre-Check/ }));
    await user.click(screen.getByRole("button", { name: /Preset A: Clean Blue-Chip Pool/ }));
    expect((screen.getByRole("checkbox", { name: /Bypass UI Pre-Check/ }) as HTMLInputElement).checked).toBe(false);
  });

  it("fails closed with a banner when risk data is unavailable, even with the bypass on", async () => {
    radarHandler = () => json({ error: { code: "UPSTREAM_5XX", message: "CMC is down", failClosed: true, details: { endpoint: "/v1/dex/security/detail" } } }, 503);
    const user = userEvent.setup();
    mount();
    expect(await screen.findByRole("alert")).toBeTruthy();
    await user.click(screen.getByRole("checkbox", { name: /Bypass UI Pre-Check/ }));
    expect((swapButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/fail closed/);
  });

  it("disables everything with a clear reason when no wallet is connected", async () => {
    account = { address: undefined, isConnected: false };
    mount();
    await screen.findByTestId("preflight-rows");
    expect((swapButton() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("blocked-reason").textContent).toBe("Connect a wallet to swap.");
  });

  it("warns when the vault balance is too low and blocks a swap it cannot fund", async () => {
    swapData = { ...swapData, vaultBalance: 50_000_000n };
    mount();
    await screen.findByTestId("preflight-rows");
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/vault balance is too low/);
  });

  it("explains that a wallet without a policy is blocked", async () => {
    swapData = { ...swapData, policy: undefined, policySet: false };
    mount();
    expect(await screen.findByText(/No policy is saved for this wallet/)).toBeTruthy();
    expect(screen.getByTestId("blocked-reason").textContent).toMatch(/SwapAmountExceedsCap/);
  });

  it("shows the bypassed simulation's decoded error", async () => {
    swapHookState.simulation = { name: "GoPlusRiskBlocked", message: "Blocked by AegisGuardVault: Go+ flags PROXY_UPGRADEABLE (0x10)", args: [16] };
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Preset B/ }));
    await user.click(screen.getByRole("checkbox", { name: /Bypass UI Pre-Check/ }));
    expect((await screen.findByTestId("simulation-note")).textContent).toMatch(/Simulation said: Blocked by AegisGuardVault/);
  });

  it("renders the decoded revert card and the Basescan receipt for the final states", async () => {
    swapHookState.state = {
      status: "reverted",
      txHash: `0x${"cd".repeat(32)}`,
      error: { name: "SafetyScoreTooLow", message: "Blocked by AegisGuardVault: safety score 31 is below your minimum of 60", args: [31, 60] },
    } as never;
    mount();
    expect(await screen.findByText(/safety score 31 is below your minimum of 60/)).toBeTruthy();
    expect(screen.getByTestId("tx-lifecycle").getAttribute("data-status")).toBe("reverted");
  });

  it("walks through the quick-start funding, then runs Preset A with the clean-preset settings", async () => {
    swapData = { ...swapData, walletBalance: 0n, vaultBalance: 0n, allowance: 0n, policy: undefined, policySet: false };
    const user = userEvent.setup();
    mount();
    const second = screen.getByRole("button", { name: /2\. Run Preset A swap/ }) as HTMLButtonElement;
    expect(second.disabled).toBe(true);
    await user.click(screen.getByRole("button", { name: /1\. Fund and set default policy/ }));
    await waitFor(() => expect((screen.getByRole("button", { name: /2\. Run Preset A swap/ }) as HTMLButtonElement).disabled).toBe(false));
    const steps = screen.getByLabelText("Quick-start progress").querySelectorAll("li");
    expect([...steps].map((li) => li.getAttribute("data-step"))).toEqual(["mint", "approve", "deposit", "policy"]);
    expect([...steps].every((li) => li.getAttribute("data-status") === "done")).toBe(true);

    // The chain now shows the funded vault and the saved policy; click 2 runs the clean preset.
    swapData = { ...swapData, walletBalance: 500_000_000n, vaultBalance: 500_000_000n, policy: DEFAULT_POLICY, policySet: true };
    await user.click(screen.getByRole("button", { name: /2\. Run Preset A swap/ }));
    await waitFor(() => expect(swapSpy).toHaveBeenCalledTimes(1));
    expect(swapSpy.mock.calls[0]?.[0]).toMatchObject({ tokenOut: baseSepoliaAddresses.mWETH, amountIn: 100_000_000n, bypassPreCheck: false });
  });
});
