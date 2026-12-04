// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { InspectorDrawer } from "@/components/inspector/InspectorDrawer";
import { InspectorProvider } from "@/components/inspector/InspectorProvider";
import { isScrollLocked, resetScrollLock } from "@/lib/motion/scrollLock";
import type { RadarResponse, RegimeResponse } from "@/lib/radar/schema";
import { radarFixture, regimeFixture } from "@/test/radar-fixture";

vi.mock("next/link", () => ({ default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) => { void _prefetch; return <a href={href} {...rest}>{children}</a>; } }));
vi.mock("next/dynamic", () => ({ default: () => () => <div data-testid="xray-stub" /> }));

import { Footer, SpectrumGauge } from "./Footer";
import { HeroCard } from "./HeroCard";
import { LandingPage } from "./LandingPage";
import { LandingProvider, useLanding } from "./LandingContext";
import { EndpointMatrixModal, QuickStartModal } from "./Modals";
import { NavMenu } from "./NavMenu";
import { PageLoader } from "./PageLoader";
import { LineReveal, WordReveal } from "./Reveal";
import { StatsSection } from "./Sections";
import { TerminalPreview } from "./TerminalPreview";

let clean: RadarResponse;
let risky: RadarResponse;
let regime: RegimeResponse;
beforeAll(async () => {
  [clean, risky, regime] = await Promise.all([radarFixture("WETH"), radarFixture("KOODOG"), regimeFixture()]);
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let reduced = false;
let regimeBody: unknown;
let problems: unknown[][];

beforeEach(() => {
  reduced = false;
  regimeBody = regime;
  problems = [];
  resetScrollLock();
  vi.spyOn(console, "error").mockImplementation((...a) => void problems.push(a));
  vi.spyOn(console, "warn").mockImplementation((...a) => void problems.push(a));
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : query.includes("hover: none") ? false : query.includes("hover: hover"),
    media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined, onchange: null, dispatchEvent: () => false,
  }));
  window.scrollTo = vi.fn();
  window.sessionStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      if (input.startsWith("/api/regime")) return json(regimeBody);
      if (input.startsWith("/api/radar")) return json(new URL(input, "http://x").searchParams.get("token") === "KOODOG" ? risky : clean);
      return json({}, 404);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const wrap = (node: ReactNode) => render(<InspectorProvider><LandingProvider>{node}</LandingProvider></InspectorProvider>);

function ReadyProbe() {
  const { ready } = useLanding();
  return <p data-testid="ready">{String(ready)}</p>;
}

describe("PageLoader", () => {
  it("counts up to 100, then lifts, releases the scroll lock and reports ready", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    wrap(<><PageLoader /><ReadyProbe /></>);
    expect(isScrollLocked()).toBe(true);
    expect(screen.getByTestId("loader-count").textContent).toBe("000");
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    const mid = Number(screen.getByTestId("loader-count").textContent);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(100);
    await act(async () => { await vi.advanceTimersByTimeAsync(700); });
    expect(screen.getByTestId("loader-count").textContent).toBe("100");
    expect(screen.getByTestId("ready").textContent).toBe("true");
    await act(async () => { await vi.advanceTimersByTimeAsync(800); });
    expect(screen.queryByTestId("page-loader")).toBeNull();
    expect(isScrollLocked()).toBe(false);
  });

  it("is skipped entirely for reduced motion", () => {
    reduced = true;
    wrap(<><PageLoader /><ReadyProbe /></>);
    expect(screen.queryByTestId("page-loader")).toBeNull();
    expect(screen.getByTestId("ready").textContent).toBe("true");
    expect(isScrollLocked()).toBe(false);
  });

  it("is skipped on a repeat visit in the same tab", () => {
    window.sessionStorage.setItem("aegisguard.loader.seen", "1");
    wrap(<><PageLoader /><ReadyProbe /></>);
    expect(screen.queryByTestId("page-loader")).toBeNull();
    expect(screen.getByTestId("ready").textContent).toBe("true");
  });
});

describe("reveals", () => {
  it("keeps the full headline readable to assistive tech while the lines animate", () => {
    wrap(<LineReveal as="h1" lines={["Trade on Base,", "shielded by live", "risk proofs."]} />);
    expect(screen.getByRole("heading", { level: 1, name: "Trade on Base, shielded by live risk proofs." })).toBeTruthy();
    expect(document.querySelectorAll(".line-mask").length).toBe(3);
  });

  it("paints an instant headline at first render so it is the first large paint behind the loader", () => {
    wrap(<LineReveal as="h1" instant lines={["One", "Two"]} />);
    expect(document.querySelector("h1")?.getAttribute("data-reveal")).toBe("true");
  });

  it("splits prose into word tokens with an index for the stagger", () => {
    wrap(<WordReveal segments={[{ text: "Zero rugs, " }, { text: "verified." }]} />);
    const words = [...document.querySelectorAll(".word")];
    expect(words.map((w) => w.textContent)).toEqual(["Zero", "rugs,", "verified."]);
    expect(words.map((w) => (w as HTMLElement).style.getPropertyValue("--i"))).toEqual(["0", "1", "2"]);
  });
});

describe("HeroCard", () => {
  it("shows the live regime on the macro slide and says where each number comes from", async () => {
    const user = userEvent.setup();
    wrap(<HeroCard />);
    expect(screen.getByTestId("carousel-slide").textContent).toMatch(/Dev \+ sniper share capped at 15.0% by default/);
    await user.click(screen.getByRole("button", { name: "Next slide" }));
    await waitFor(() => expect(screen.getByTestId("carousel-slide").textContent).toMatch(/1h CEX liquidations: \$[\d.]+[KMB]? \(NORMAL\)/));
    expect(screen.getByTestId("carousel-slide").textContent).toMatch(/Live from CoinMarketCap/);
    await user.click(screen.getByRole("button", { name: "Next slide" }));
    expect(screen.getByTestId("carousel-slide").textContent).toMatch(/5 allowlisted CoinMarketCap MCP tools/);
    expect(screen.getByTestId("carousel-slide").textContent).not.toMatch(/\$0\.01|USDC|verified/i); // no payment or unproven claim
    await user.click(screen.getByRole("button", { name: "Next slide" }));
    expect(screen.getByTestId("carousel-slide").textContent).toMatch(/Dev \+ sniper/);
    await user.click(screen.getByRole("button", { name: "Previous slide" }));
    expect(screen.getByTestId("carousel-slide").textContent).toMatch(/5 allowlisted/);
  });

  it("does not present a number as live before one has loaded", () => {
    regimeBody = { error: { code: "X", message: "down", failClosed: false } };
    wrap(<HeroCard />);
    return userEvent.setup().click(screen.getByRole("button", { name: "Next slide" })).then(() => {
      expect(screen.getByTestId("carousel-slide").textContent).toMatch(/loading the live reading/);
      expect(screen.getByTestId("carousel-slide").textContent).toMatch(/Waiting for live data/);
    });
  });
});

describe("Risk Spectrum gauge", () => {
  it.each([
    ["NORMAL", "28"],
    ["ELEVATED", "55"],
    ["CASCADE_HALT", "82"],
  ] as const)("puts the marker at %s for %s", (name, position) => {
    render(<SpectrumGauge regime={name} />);
    expect(screen.getByTestId("spectrum-gauge").getAttribute("data-position")).toBe(position);
    expect((screen.getByTestId("spectrum-marker") as HTMLElement).style.left).toBe(`${position}%`);
    expect(screen.getByTestId("spectrum-regime").textContent).toBe(`Live regime: ${name}`);
  });

  it("hides the marker rather than guessing when the regime is unknown", () => {
    render(<SpectrumGauge regime={null} />);
    expect(screen.queryByTestId("spectrum-marker")).toBeNull();
    expect(screen.getByRole("img").getAttribute("aria-label")).toMatch(/unavailable/);
  });

  it("follows the live regime in the footer", async () => {
    wrap(<Footer />);
    await waitFor(() => expect(screen.getByTestId("spectrum-gauge").getAttribute("data-position")).toBe("28"));
    expect(screen.getByRole("link", { name: /Launch vault/ }).getAttribute("href")).toBe("/swap");
  });
});

describe("NavMenu", () => {
  function Opener() {
    const { open } = useLanding();
    return <button type="button" onClick={() => open("menu")}>open menu</button>;
  }
  const mount = () => wrap(<><Opener /><NavMenu /><QuickStartModal /></>);

  it("opens as a dialog, locks scroll, traps focus and closes on Escape", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "open menu" }));
    const menu = screen.getByRole("dialog", { name: "Site menu" });
    expect(isScrollLocked()).toBe(true);
    expect(menu.contains(document.activeElement)).toBe(true);
    for (let i = 0; i < 20; i++) await user.tab();
    expect(menu.contains(document.activeElement)).toBe(true);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
    expect(isScrollLocked()).toBe(false);
  });

  it("links to the three screens and hides GitHub when no URL is configured", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "open menu" }));
    const menu = screen.getByRole("navigation", { name: "Menu" });
    expect(within(menu).getByRole("link", { name: /Risk radar/ }).getAttribute("href")).toBe("/radar");
    expect(within(menu).getByRole("link", { name: /Swap terminal/ }).getAttribute("href")).toBe("/swap");
    expect(within(menu).getByRole("link", { name: /AgentGuard/ }).getAttribute("href")).toBe("/agent");
    expect(within(menu).queryByRole("link", { name: /GitHub/ })).toBeNull();
  });

  it("hands over to the quick-start modal, sharing one scroll lock", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: "open menu" }));
    await user.click(screen.getByRole("button", { name: "Policy and quick-start" }));
    const dialog = await screen.findByRole("dialog", { name: "Policy and quick-start" });
    expect(screen.queryByRole("dialog", { name: "Site menu" })).toBeNull();
    expect(isScrollLocked()).toBe(true);
    expect(within(dialog).getByText("Max dev + sniper share").closest("tr")?.textContent).toMatch(/15.0%/);
    expect(within(dialog).getByText("Max single swap").closest("tr")?.textContent).toMatch(/1,000.00 USDC/);
    await user.keyboard("{Escape}");
    expect(isScrollLocked()).toBe(false);
  });
});

describe("endpoint matrix modal", () => {
  function Opener() {
    const { open } = useLanding();
    return <button type="button" onClick={() => open("matrix")}>open matrix</button>;
  }
  it("lists every endpoint with its cache time", async () => {
    const user = userEvent.setup();
    wrap(<><Opener /><EndpointMatrixModal /></>);
    await user.click(screen.getByRole("button", { name: "open matrix" }));
    const dialog = screen.getByRole("dialog", { name: "CoinMarketCap endpoint matrix" });
    expect(within(dialog).getByText("/v1/dex/holders/list")).toBeTruthy();
    expect(within(dialog).getAllByRole("row").length).toBeGreaterThan(6);
  });
});

describe("StatsSection", () => {
  it("lands on the real measured numbers, labelled with their source", () => {
    reduced = true; // jump straight to the end state
    wrap(<StatsSection />);
    expect(screen.getByTestId("stat-latency").textContent).toMatch(/0\.7s/);
    expect(screen.getByTestId("stat-latency").textContent).toMatch(/target 1\.2s/);
    expect(screen.getByTestId("stat-latency").textContent).toMatch(/p95 703 ms/);
    expect(screen.getByTestId("stat-layers").textContent).toMatch(/^4/);
    expect(screen.getByTestId("stat-mcp").textContent).toMatch(/^5/);
    expect(screen.getByTestId("stat-coverage").textContent).toMatch(/100%/);
  });

  it("starts at zero before the panel has scrolled into view", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 5000, height: 400, bottom: 5400, left: 0, right: 0, width: 0, x: 0, y: 5000, toJSON: () => ({}) });
    wrap(<StatsSection />);
    const shown = (id: string) => screen.getByTestId(id).querySelector("[aria-hidden='true']")?.textContent;
    expect(shown("stat-latency")).toBe("0.0s");
    expect(shown("stat-coverage")).toBe("0%");
    // assistive tech always gets the final, real number
    expect(screen.getByTestId("stat-latency").textContent).toMatch(/^0\.7s/);
  });
});

describe("TerminalPreview", () => {
  it("reads nothing until asked, then shows the live score and the vault's own verdict", async () => {
    const user = userEvent.setup();
    wrap(<TerminalPreview />);
    expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/api/radar"), expect.anything());
    await user.click(screen.getByRole("button", { name: "Run live risk read" }));
    const result = screen.getByTestId("terminal-result");
    await waitFor(() => expect(result.textContent).toMatch(/Passes the default policy/));
    expect(result.textContent).toMatch(/100 \/ 100/);

    await user.click(screen.getByRole("button", { name: /Preset B/ }));
    await user.click(screen.getByRole("button", { name: "Run live risk read" }));
    await waitFor(() => expect(result.textContent).toMatch(/GoPlusRiskBlocked/));
    expect(result.textContent).not.toMatch(/Passes/);
  });
});

describe("LandingPage", () => {
  const mount = () => render(<InspectorProvider><LandingPage /><InspectorDrawer /></InspectorProvider>);

  it("renders every section in the specified order with no console problems", () => {
    reduced = true;
    mount();
    const ids = [...document.querySelectorAll("main > section")].map((s) => s.id || s.getAttribute("aria-label"));
    expect(ids).toEqual(["home", "about", "Manifesto", "modules", "flows", "stats", "terminal"]);
    const order = [...document.body.querySelectorAll("a[href='#main'], header, main, footer")].map((el) => el.tagName.toLowerCase());
    expect(order).toEqual(["a", "header", "main", "footer"]);
    expect(problems).toEqual([]);
  });

  it("points the primary call to action at /swap and opens the inspector from the second", async () => {
    reduced = true;
    const user = userEvent.setup();
    mount();
    expect(screen.getByRole("link", { name: /Launch protected vault/ }).getAttribute("href")).toBe("/swap");
    await user.click(screen.getByRole("button", { name: "Inspect live proof" }));
    expect(screen.getByRole("dialog", { name: /API Inspector/i })).toBeTruthy();
  });

  it("gives the page one h1, four module cards and four flow rows", () => {
    reduced = true;
    mount();
    expect(screen.getAllByRole("heading", { level: 1 }).length).toBe(1);
    expect(document.querySelectorAll("#modules article").length).toBe(4);
    expect(document.querySelectorAll("#flows ol > li").length).toBe(4);
    expect(screen.getByRole("link", { name: "Skip to content" }).getAttribute("href")).toBe("#main");
  });

  it("does not paint the X-Ray canvas for reduced-motion visitors", () => {
    reduced = true;
    mount();
    expect(screen.queryByTestId("xray-stub")).toBeNull();
  });

  it("labels every number in the page as live, measured or a default, never as a bare claim", () => {
    reduced = true;
    mount();
    const text = document.body.textContent ?? "";
    expect(text).toMatch(/measured/);
    expect(text).not.toMatch(/\bverified\b.{0,20}\$0\.01 .{0,20}audit verified/i);
  });
});
