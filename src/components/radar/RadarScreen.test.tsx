// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectorProvider } from "@/components/inspector/InspectorProvider";
import { InspectorDrawer } from "@/components/inspector/InspectorDrawer";
import type { RadarResponse, RegimeResponse } from "@/lib/radar/schema";
import { radarFixture, regimeFixture } from "@/test/radar-fixture";

vi.mock("wagmi", () => ({
  useAccount: () => ({ address: undefined, isConnected: false, chainId: undefined }),
  useSwitchChain: () => ({ switchChain: vi.fn(), isPending: false, error: null }),
}));
vi.mock("@rainbow-me/rainbowkit", () => ({ ConnectButton: () => <button type="button">Connect Wallet</button> }));
vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("@/hooks/usePolicy", () => ({
  usePolicy: () => ({ policy: undefined, isSet: false, isLoading: false }),
  useSetPolicy: () => ({ setPolicy: vi.fn(), state: { status: "idle" }, reset: vi.fn(), busy: false }),
}));

import { RadarScreen } from "./RadarScreen";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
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
let radarHandler: (token: string) => Response | Promise<Response>;
let consoleErrors: unknown[][];

beforeEach(() => {
  consoleErrors = [];
  vi.spyOn(console, "error").mockImplementation((...args) => void consoleErrors.push(args));
  vi.spyOn(console, "warn").mockImplementation((...args) => void consoleErrors.push(args));
  vi.stubGlobal("EventSource", SilentEventSource);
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

function mount() {
  render(
    <InspectorProvider>
      <RadarScreen />
      <InspectorDrawer />
    </InspectorProvider>,
  );
}

describe("RadarScreen", () => {
  it("starts empty, shows the live regime and the pinned presets, and logs no console errors", async () => {
    mount();
    expect(screen.getByTestId("xray-empty")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Preset A: Clean Blue-Chip Pool/ })).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("regime-pill").getAttribute("data-regime")).toBe("NORMAL"));
    expect(screen.getByTestId("inspector-count").textContent).toMatch(/• \d+ calls?/);
    expect(consoleErrors).toEqual([]);
  });

  it("scans Preset A, shows a skeleton while loading, then the result and a live call counter", async () => {
    let release: (response: Response) => void = () => {};
    radarHandler = () => new Promise<Response>((resolve) => (release = resolve));
    mount();
    await userEvent.click(screen.getByRole("button", { name: /Preset A/ }));
    expect(await screen.findByTestId("xray-skeleton")).toBeTruthy();
    release(json(clean));
    const result = await screen.findByTestId("xray-result");
    expect(within(result).getByRole("heading", { name: "WETH" })).toBeTruthy();
    expect(screen.getByTestId("shock-simulator")).toBeTruthy();
    // The radar response carries its traces, so the counter now includes them.
    const count = Number((screen.getByTestId("inspector-count").textContent ?? "").match(/\d+/)?.[0]);
    expect(count).toBeGreaterThanOrEqual(7);
    expect(consoleErrors).toEqual([]);
  });

  it("scans Preset B and shows the risky verdict", async () => {
    mount();
    await userEvent.click(screen.getByRole("button", { name: /Preset B/ }));
    const result = await screen.findByTestId("xray-result");
    expect(within(result).getByRole("heading", { name: "KOODOG" })).toBeTruthy();
    expect(within(result).getByText("Below threshold")).toBeTruthy();
  });

  it("shows an explicit fail-closed banner when the API answers 503, and recovers on retry", async () => {
    radarHandler = () =>
      json({ error: { code: "UPSTREAM_5XX", message: "Required CMC data unavailable: security", failClosed: true, details: { endpoint: "/v1/dex/security/detail" } } }, 503);
    mount();
    await userEvent.click(screen.getByRole("button", { name: /Preset A/ }));
    const banner = await screen.findByTestId("fail-closed-banner");
    expect(banner.textContent).toMatch(/Fail-closed/);
    expect(screen.queryByTestId("xray-result")).toBeNull();
    radarHandler = () => json(clean);
    await userEvent.click(within(banner).getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("xray-result")).toBeTruthy();
    expect(screen.queryByTestId("fail-closed-banner")).toBeNull();
  });

  it("explains an unregistered token instead of failing silently", async () => {
    radarHandler = () => json({ error: { code: "VALIDATION", message: "Unknown token. Registered: WETH, KOODOG" } }, 400);
    mount();
    await userEvent.type(screen.getByLabelText("Token symbol or Base address"), "0xdead");
    await userEvent.click(screen.getByRole("button", { name: "Scan token" }));
    expect((await screen.findByTestId("fail-closed-banner")).textContent).toContain("Unknown token");
  });

  it("opens the API Inspector with the recorded calls", async () => {
    mount();
    await userEvent.click(screen.getByRole("button", { name: /Preset A/ }));
    await screen.findByTestId("xray-result");
    await userEvent.click(screen.getByRole("button", { name: /API Trace/ }));
    expect((await screen.findAllByTestId("trace-entry")).length).toBeGreaterThanOrEqual(7);
  });
});
