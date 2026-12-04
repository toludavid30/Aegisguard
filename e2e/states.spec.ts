import AxeBuilder from "@axe-core/playwright";
import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import type { Hex } from "viem";
import { watchConsole } from "./helpers/console";
import { installTestWallet } from "./helpers/wallet";

const WIDTHS = [375, 768, 1440, 2560] as const;

/** Axe findings as short strings; an empty array means a clean pass. */
async function axeFindings(page: Page): Promise<string[]> {
  await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"), undefined, { timeout: 15_000 }).catch(() => undefined);
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.html.slice(0, 160)}`);
}

async function overflow(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const wide = [...document.querySelectorAll<HTMLElement>("body *")]
      .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1 && getComputedStyle(el).position !== "fixed")
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, wide };
  });
}

async function openRoute(page: Page, route: string) {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.getByTestId("page-loader").waitFor({ state: "detached", timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(500);
}

test.describe("loaded screens stay accessible and inside the viewport", () => {
  for (const preset of ["A", "B"] as const) {
    test(`/radar with Preset ${preset} loaded (real CMC data)`, async ({ page }) => {
      const problems = watchConsole(page);
      await openRoute(page, "/radar");
      await page.getByRole("button", { name: new RegExp(`Preset ${preset}`) }).first().click();
      await expect(page.getByTestId("xray-result")).toBeVisible({ timeout: 60_000 });
      expect(await axeFindings(page)).toEqual([]);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(300);
        const o = await overflow(page);
        expect(o.scrollWidth, `${width}px: ${JSON.stringify(o.wide)}`).toBeLessThanOrEqual(o.clientWidth);
      }
      expect(problems()).toEqual([]);
    });
  }

  test("/swap with Preset B selected shows its checklist breach", async ({ context, page }) => {
    test.skip(!process.env.DEPLOYER_PRIVATE_KEY || !process.env.BASE_SEPOLIA_RPC_URL, "needs the test wallet from .env.local");
    await installTestWallet(context, { privateKey: process.env.DEPLOYER_PRIVATE_KEY as Hex, rpcUrl: process.env.BASE_SEPOLIA_RPC_URL as string });
    const problems = watchConsole(page);
    await openRoute(page, "/swap");
    await page.getByRole("button", { name: /^Connect Wallet$/ }).first().click();
    await page.getByRole("button", { name: /MetaMask|Browser Wallet|Injected/i }).first().click();
    await expect(page.getByRole("button", { name: /0x[0-9a-fA-F]{2,}/ }).first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /Preset B/ }).first().click();
    await expect(page.getByText(/The vault would revert with GoPlusRiskBlocked/)).toBeVisible({ timeout: 60_000 });
    expect(await axeFindings(page)).toEqual([]);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(300);
      const o = await overflow(page);
      expect(o.scrollWidth, `${width}px: ${JSON.stringify(o.wide)}`).toBeLessThanOrEqual(o.clientWidth);
    }
    expect(problems()).toEqual([]);
  });
});

test.describe("overlays", () => {
  test("landing menu, quick-start modal and endpoint matrix are accessible", async ({ page }) => {
    const problems = watchConsole(page);
    await openRoute(page, "/");
    await page.getByRole("button", { name: /^Menu$/ }).first().click();
    await expect(page.getByRole("dialog", { name: "Site menu" })).toBeVisible();
    expect(await axeFindings(page)).toEqual([]);
    await page.getByRole("button", { name: "Policy and quick-start" }).click();
    await expect(page.getByRole("dialog", { name: "Policy and quick-start" })).toBeVisible();
    expect(await axeFindings(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /CMC endpoint matrix/i }).first().click();
    await expect(page.getByRole("dialog", { name: "CoinMarketCap endpoint matrix" })).toBeVisible();
    expect(await axeFindings(page)).toEqual([]);
    for (const width of [375, 768]) {
      await page.setViewportSize({ width, height: 800 });
      const o = await overflow(page);
      expect(o.scrollWidth, `${width}px: ${JSON.stringify(o.wide)}`).toBeLessThanOrEqual(o.clientWidth);
    }
    expect(problems()).toEqual([]);
  });

  test("the inspector drawer is accessible after a scan", async ({ page }) => {
    await openRoute(page, "/radar");
    await page.getByRole("button", { name: /Preset A/ }).first().click();
    await expect(page.getByTestId("xray-result")).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: /API Trace/ }).first().click();
    const drawer = page.getByRole("dialog", { name: /API Inspector/i });
    await expect(drawer).toBeVisible();
    expect(await drawer.getByTestId("trace-entry").count()).toBeGreaterThanOrEqual(6);
    expect(await axeFindings(page)).toEqual([]);
  });
});
