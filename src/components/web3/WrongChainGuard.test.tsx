// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chainLabel, isWrongChain, SUPPORTED_CHAIN_IDS } from "@/lib/contracts/chains";
import { WrongChainNotice } from "./WrongChainGuard";

afterEach(cleanup);

describe("chains", () => {
  it("supports Base Sepolia only; the app never connects to Base Mainnet", () => {
    expect([...SUPPORTED_CHAIN_IDS]).toEqual([84532]);
    expect(chainLabel(84532)).toBe("Base Sepolia");
    expect(chainLabel(8453)).toBe("chain 8453");
    expect(chainLabel(1)).toBe("chain 1");
  });

  it("flags a connected wallet on any chain but the required one", () => {
    expect(isWrongChain(8453, 84532)).toBe(true);
    expect(isWrongChain(1, 84532)).toBe(true);
    expect(isWrongChain(84532, 84532)).toBe(false);
    expect(isWrongChain(undefined, 84532)).toBe(false);
  });
});

describe("WrongChainNotice", () => {
  it("names the chains, labels the state in text and offers a one-click switch", async () => {
    const onSwitch = vi.fn();
    render(<WrongChainNotice connectedChainId={1} requiredChainId={84532} onSwitch={onSwitch} />);
    expect(screen.getByRole("alert").textContent).toContain("Wrong network");
    expect(screen.getByRole("alert").textContent).toContain("Your wallet is on chain 1. AegisGuard runs on Base Sepolia.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Switch to Base Sepolia" }));
    expect(onSwitch).toHaveBeenCalledTimes(1);
  });

  it("shows a switch failure and a busy button", () => {
    render(<WrongChainNotice connectedChainId={1} requiredChainId={84532} onSwitch={() => undefined} switching error="User rejected" />);
    expect(screen.getByRole("alert").textContent).toContain("Could not switch: User rejected");
    expect(screen.getByRole("button").getAttribute("aria-busy")).toBe("true");
  });
});
