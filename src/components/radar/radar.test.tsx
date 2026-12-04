// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { RegimePill } from "@/components/shell/StatusRibbon";
import { decodeContractError } from "@/lib/contracts/decodeContractError";
import { FLAGS } from "@/lib/risk/flags";
import type { RadarResponse, RegimeResponse } from "@/lib/radar/schema";
import { radarFixture, regimeFixture } from "@/test/radar-fixture";
import { CascadeGuard, impactTone } from "./CascadeGuard";
import { CohortBar } from "./CohortBar";
import { FailClosedBanner } from "./FailClosedBanner";
import { GoPlusMatrix, MATRIX_CELLS, cellState } from "./GoPlusMatrix";
import { toastFor } from "./LiveToasts";
import { SafetyGauge } from "./SafetyGauge";
import { PresetPills, XRayResult } from "./TokenXRay";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

afterEach(cleanup);

let clean: RadarResponse;
let risky: RadarResponse;
let regime: RegimeResponse;
beforeAll(async () => {
  [clean, risky, regime] = await Promise.all([radarFixture("WETH"), radarFixture("KOODOG"), regimeFixture()]);
});

describe("SafetyGauge", () => {
  it("uses jade at 60 and above, pink below, and always prints the score and a verdict word", () => {
    const { unmount } = render(<SafetyGauge score={60} />);
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Safety score 60");
    expect(screen.getByText("Acceptable")).toBeTruthy();
    expect(document.querySelectorAll('path[stroke="var(--jade)"]')).toHaveLength(1);
    unmount();
    render(<SafetyGauge score={59} />);
    expect(screen.getByText("Below threshold")).toBeTruthy();
    expect(document.querySelectorAll('path[stroke="var(--pink)"]')).toHaveLength(1);
  });

  it("shows fail-closed instead of a reassuring score", () => {
    render(<SafetyGauge score={0} failClosed />);
    expect(screen.getByText("Fail-closed")).toBeTruthy();
    expect(document.querySelectorAll('path[stroke="var(--jade)"]')).toHaveLength(0);
  });
});

describe("CohortBar", () => {
  it("labels every cohort with text and a percentage, and marks contracts with a stripe pattern", () => {
    render(<CohortBar cohorts={clean.xray.cohorts} />);
    for (const label of ["Smart Money", "Whales", "Contracts & LPs", "Retail & other", "Snipers", "Dev"]) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(within(screen.getByTestId("cohort-contracts")).getByText(/%$/)).toBeTruthy();
    expect(screen.getByRole("img").getAttribute("aria-label")).toContain("Whales");
    expect(document.querySelector('[title^="Contracts"]')?.getAttribute("style")).toContain("repeating-linear-gradient");
  });

  it("warns when CMC percentages do not add up", () => {
    render(<CohortBar cohorts={{ ...clean.xray.cohorts, implausible: true }} />);
    expect(screen.getByText(/do not add up/i)).toBeTruthy();
  });
});

describe("GoPlusMatrix", () => {
  it("prints PASS for a clean token and BLOCK for a flagged one", () => {
    const { unmount } = render(<GoPlusMatrix flags={0} hasCoverage />);
    expect(screen.getAllByText("PASS")).toHaveLength(5);
    expect(screen.getByText("NOT REPORTED")).toBeTruthy(); // LP Lock: CMC does not report it
    unmount();
    render(<GoPlusMatrix flags={FLAGS.PROXY_UPGRADEABLE} hasCoverage />);
    const proxy = screen.getByText("Proxy").closest("li") as HTMLElement;
    expect(within(proxy).getByText("BLOCK")).toBeTruthy();
    expect(screen.getAllByText("PASS")).toHaveLength(4);
  });

  it("fails closed when there is no scan", () => {
    render(<GoPlusMatrix flags={FLAGS.DATA_UNAVAILABLE} hasCoverage={false} />);
    expect(screen.getAllByText("NO DATA")).toHaveLength(5);
    expect(MATRIX_CELLS.map((cell) => cellState(cell, 0, true))).toContain("unreported");
  });
});

describe("Token X-Ray result", () => {
  it("shows both top-10 figures, the excluded contract share and the two chain labels (D11 safeguard 2)", () => {
    render(<XRayResult data={clean} />);
    const box = screen.getByTestId("concentration").textContent ?? "";
    expect(box).toContain("non-contract");
    expect(box).toContain("raw");
    expect(box).toMatch(/contracts CMC labels/);
    expect(box).toMatch(/Unlabelled holders always count/);
    expect(screen.getByText("Data: base-mainnet")).toBeTruthy();
    expect(screen.getByText("Execution: base-sepolia")).toBeTruthy();
  });

  it("lists the reasons a risky token is penalised", () => {
    render(<XRayResult data={risky} />);
    expect(screen.getByTestId("goplus-matrix")).toBeTruthy();
    expect(screen.getByLabelText("Score penalties")).toBeTruthy();
    expect(within(screen.getByText("Proxy").closest("li") as HTMLElement).getByText("BLOCK")).toBeTruthy();
  });

  it("pins both judge presets with the exact labels", async () => {
    const onPick = vi.fn();
    render(<PresetPills active={null} onPick={onPick} />);
    await userEvent.click(screen.getByRole("button", { name: /Preset B: High-Risk Sniper Token/ }));
    expect(onPick).toHaveBeenCalledWith("KOODOG");
    expect(screen.getByRole("button", { name: /Preset A: Clean Blue-Chip Pool/ })).toBeTruthy();
  });
});

describe("CascadeGuard shock simulator", () => {
  it("prints impact and the score before and after, and the impact grows with the slider", () => {
    render(<CascadeGuard regime={regime} token={risky} />);
    const impact = () => Number((screen.getByTestId("price-impact").textContent ?? "").replace("%", ""));
    const before = impact();
    fireEvent.change(screen.getByLabelText(/BTC drawdown/), { target: { value: "50" } });
    expect(before).toBeGreaterThan(1); // a $1,000 trade is large for the thin KOODOG pool
    expect(impact()).toBeGreaterThan(before);
    expect(screen.getByTestId("impact-tone").textContent).toMatch(/High impact/);
    expect(screen.getByTestId("shock-score").textContent).toMatch(/^\d+\s*to\s*\d+$/);
    expect(screen.getByTestId("impact-tone").textContent).toMatch(/impact/i);
  });

  it("shows a text label for the regime and a data table for the chart", () => {
    render(<CascadeGuard regime={regime} token={null} />);
    expect(screen.getByText("Normal")).toBeTruthy();
    expect(screen.getByRole("table", { hidden: true })).toBeTruthy();
    expect(screen.getByText(/Scan a token above/)).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThanOrEqual(3); // BTC, ETH, SOL
  });

  it("grades price impact with words", () => {
    expect(impactTone(0.4)).toEqual({ label: "Low impact", pass: true });
    expect(impactTone(7)).toEqual({ label: "High impact", pass: false });
  });
});

describe("RegimePill", () => {
  it.each([
    ["NORMAL", "NORMAL"],
    ["ELEVATED", "ELEVATED"],
    ["CASCADE_HALT", "CASCADE_HALT"],
  ] as const)("renders %s as text with an icon", (regimeName, text) => {
    render(<RegimePill regime={regimeName} total1hUsd={22_800_000} />);
    const pill = screen.getByTestId("regime-pill");
    expect(pill.textContent).toContain(text);
    expect(pill.querySelector("svg")).toBeTruthy();
    expect(pill.getAttribute("data-regime")).toBe(regimeName);
  });
});

describe("FailClosedBanner", () => {
  it("explains the fail-closed state, shows diagnostics and offers a retry", async () => {
    const retry = vi.fn();
    render(<FailClosedBanner error={{ code: "UPSTREAM_5XX", message: "CMC returned 500", failClosed: true, details: { endpoint: "/v1/dex/security/detail", upstreamStatus: 500 } }} httpStatus={503} onRetry={retry} />);
    const banner = screen.getByRole("alert");
    expect(banner.textContent).toMatch(/Fail-closed/);
    expect(banner.textContent).toContain("/v1/dex/security/detail");
    expect(banner.textContent).toContain("HTTP status: 503");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("TxLifecycleBar", () => {
  it("shows the decoded custom error on a revert", () => {
    const error = decodeContractError(new Error("execution reverted"));
    render(<TxLifecycleBar state={{ status: "reverted", error: { ...error, message: "Blocked by AegisGuardVault: Dev+Sniper 28.4% exceeds your 15.0% cap", name: "DevSniperThresholdBreached" } }} />);
    expect(screen.getByTestId("tx-revert").textContent).toContain("Dev+Sniper 28.4% exceeds your 15.0% cap");
    expect(screen.getByText("DevSniperThresholdBreached")).toBeTruthy();
  });

  it("links the receipt on success and hides the attesting step for plain writes", () => {
    const hash = ("0x" + "ab".repeat(32)) as `0x${string}`;
    render(<TxLifecycleBar state={{ status: "confirmed", txHash: hash }} showAttesting={false} />);
    expect(screen.getByRole("link").getAttribute("href")).toContain(hash);
    expect(document.querySelector('[data-step="attesting"]')).toBeNull();
  });

  it("marks the current step", () => {
    render(<TxLifecycleBar state={{ status: "awaiting_wallet" }} />);
    expect(document.querySelector('[aria-current="step"]')?.textContent).toContain("Awaiting wallet");
  });
});

describe("toastFor", () => {
  const base = { source: "ws" as const, ts: 1, token: "0x1" as `0x${string}`, symbol: "KOODOG" };
  it("alerts on an LP removal and on a rising top-10 share, and ignores noise", () => {
    expect(toastFor({ ...base, kind: "liquidity", action: "remove", usd: 120_000, alert: true } as never)?.tone).toBe("alert");
    expect(toastFor({ ...base, kind: "cohort", t10p: 71, t10pDelta: 2.5 } as never)?.title).toContain("rose");
    expect(toastFor({ ...base, kind: "cohort", t10p: 71, t10pDelta: 0.1 } as never)).toBeNull();
    expect(toastFor({ ...base, kind: "liquidity", action: "add", usd: 1, alert: false } as never)).toBeNull();
  });
});
