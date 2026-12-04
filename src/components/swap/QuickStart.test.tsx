// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const account = vi.hoisted(() => ({ address: undefined as string | undefined }));
const run = vi.hoisted(() => vi.fn(async () => "confirmed"));
vi.mock("wagmi", () => ({ useAccount: () => ({ address: account.address }) }));
vi.mock("@/hooks/useWriteFlow", () => ({ useWriteFlow: () => ({ run, state: { status: "idle" }, reset: () => undefined }) }));

import { QuickStart } from "./QuickStart";

afterEach(() => {
  cleanup();
  run.mockClear();
});

const funded = { walletBalance: 0n, vaultBalance: 500_000_000n, allowance: 0n, policySet: true };

describe("QuickStart readiness", () => {
  it("keeps click 1 off until the balances it plans from have loaded", async () => {
    account.address = "0x570afe5b13604914c36E0Da4C535612391d32708";
    const { rerender } = render(<QuickStart readState={() => undefined} onRunPresetA={() => undefined} presetBusy={false} />);
    const button = screen.getByRole("button", { name: /1\. Fund and set default policy/ });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Reading your balances/)).toBeTruthy();
    rerender(<QuickStart readState={() => funded} onRunPresetA={() => undefined} presetBusy={false} />);
    expect((screen.getByRole("button", { name: /1\. Fund and set default policy/ }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByText(/Reading your balances/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /1\. Fund and set default policy/ }));
    expect(await screen.findByText(/Already funded with a policy saved/)).toBeTruthy();
    expect(run).not.toHaveBeenCalled(); // a funded wallet with a policy needs no transaction
  });

  it("stays off with no wallet and says nothing misleading", () => {
    account.address = undefined;
    render(<QuickStart readState={() => funded} onRunPresetA={() => undefined} presetBusy={false} />);
    expect((screen.getByRole("button", { name: /1\. Fund and set default policy/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/Reading your balances/)).toBeNull();
  });
});
