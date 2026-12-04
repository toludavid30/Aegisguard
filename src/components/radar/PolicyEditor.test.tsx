// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_POLICY, type PolicyInput } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import type { TxState } from "@/lib/tx/lifecycle";

const mocks = vi.hoisted(() => ({
  account: { address: "0x1111111111111111111111111111111111111111" as string | undefined, isConnected: true, chainId: 84532 as number | undefined },
  policy: { policy: undefined as PolicyInput | undefined, isSet: false, isLoading: false },
  setPolicy: vi.fn(),
  txState: { status: "idle" } as TxState,
}));

vi.mock("wagmi", () => ({
  useAccount: () => mocks.account,
  useSwitchChain: () => ({ switchChain: vi.fn(), isPending: false, error: null }),
}));
vi.mock("@/hooks/usePolicy", () => ({
  usePolicy: () => mocks.policy,
  useSetPolicy: () => ({ setPolicy: mocks.setPolicy, state: mocks.txState, reset: vi.fn(), busy: false }),
}));

import { PolicyEditor } from "./PolicyEditor";

beforeEach(() => {
  mocks.account = { address: "0x1111111111111111111111111111111111111111", isConnected: true, chainId: EXECUTION_CHAIN.id };
  mocks.policy = { policy: undefined, isSet: false, isLoading: false };
  mocks.txState = { status: "idle" };
  mocks.setPolicy.mockReset();
});
afterEach(cleanup);

describe("PolicyEditor", () => {
  it("tells a wallet with no saved policy that swaps are blocked, and starts from the demo defaults", () => {
    render(<PolicyEditor />);
    expect(screen.getByTestId("no-policy").textContent).toMatch(/every swap is blocked/i);
    expect(screen.getByTestId("onchain-maxDevSniperBps").textContent).toBe("Not saved yet");
    expect(screen.getByTestId("value-maxDevSniperBps").textContent).toBe("15.0%");
  });

  it("shows the onchain values beside the sliders when a policy exists, and starts with nothing to save", () => {
    mocks.policy = { policy: { ...DEFAULT_POLICY, maxDevSniperBps: 900, minSafetyScore: 75 }, isSet: true, isLoading: false };
    render(<PolicyEditor />);
    expect(screen.getByTestId("onchain-maxDevSniperBps").textContent).toBe("Onchain: 9.0%");
    expect(screen.getByTestId("value-minSafetyScore").textContent).toBe("75 / 100");
    expect(screen.getByTestId("policy-status").textContent).toMatch(/Matches your onchain policy/);
    expect((screen.getByRole("button", { name: "Save Policy On-Chain" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("saves the edited policy with exact bigint arguments", async () => {
    mocks.policy = { policy: DEFAULT_POLICY, isSet: true, isLoading: false };
    render(<PolicyEditor />);
    fireEvent.change(screen.getByLabelText(/Max single swap/), { target: { value: "250" } });
    fireEvent.change(screen.getByLabelText(/Min safety score/), { target: { value: "70" } });
    expect(screen.getByTestId("policy-status").textContent).toMatch(/Unsaved changes/);
    await userEvent.click(screen.getByRole("button", { name: "Save Policy On-Chain" }));
    expect(mocks.setPolicy).toHaveBeenCalledOnce();
    expect(mocks.setPolicy).toHaveBeenCalledWith({ ...DEFAULT_POLICY, minSafetyScore: 70, maxSingleSwapUsd: 250_000_000n });
  });

  it("toggles the Go+ blocking switch", async () => {
    mocks.policy = { policy: DEFAULT_POLICY, isSet: true, isLoading: false };
    render(<PolicyEditor />);
    await userEvent.click(screen.getByRole("switch"));
    await userEvent.click(screen.getByRole("button", { name: "Save Policy On-Chain" }));
    expect(mocks.setPolicy).toHaveBeenCalledWith({ ...DEFAULT_POLICY, blockCriticalGoPlus: false });
  });

  it("cannot save without a wallet", () => {
    mocks.account = { address: undefined, isConnected: false, chainId: undefined };
    render(<PolicyEditor />);
    expect(screen.getByTestId("policy-status").textContent).toBe("Connect a wallet to save.");
    expect((screen.getByRole("button", { name: "Save Policy On-Chain" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers the one-click network switch on the wrong chain", () => {
    mocks.account = { ...mocks.account, chainId: 8453 };
    render(<PolicyEditor />);
    expect(screen.getByRole("button", { name: /switch to base sepolia/i })).toBeTruthy();
  });

  it("renders the transaction lifecycle for the save, without an attesting step", () => {
    mocks.txState = { status: "confirming_onchain", txHash: ("0x" + "cd".repeat(32)) as `0x${string}` };
    render(<PolicyEditor />);
    expect(screen.getByTestId("tx-lifecycle").getAttribute("data-status")).toBe("confirming_onchain");
    expect(document.querySelector('[data-step="attesting"]')).toBeNull();
  });
});
