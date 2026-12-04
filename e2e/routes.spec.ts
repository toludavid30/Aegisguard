import AxeBuilder from "@axe-core/playwright";
import { type Page } from "@playwright/test";
import { expect, test } from "./helpers/test";
import { watchConsole } from "./helpers/console";

const ROUTES = ["/", "/radar", "/swap", "/agent"] as const;
const WIDTHS = [375, 768, 1440, 2560] as const;


async function open(page: Page, route: string) {
  await page.goto(route, { waitUntil: "domcontentloaded" });
  await page.getByTestId("page-loader").waitFor({ state: "detached", timeout: 15_000 }).catch(() => undefined);
  await page.waitForTimeout(800);
}

/** Scrolls top to bottom so scroll-triggered reveals run before the page is measured. */
async function scrollThrough(page: Page) {
  const height = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.evaluate((top) => window.scrollTo(0, top), y);
    await page.waitForTimeout(60);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

for (const route of ROUTES) {
  test(`console stays clean on ${route}`, async ({ page }) => {
    const problems = watchConsole(page);
    await open(page, route);
    await scrollThrough(page);
    expect(problems()).toEqual([]);
  });

  test(`axe finds no wcag 2.1 AA violations on ${route}`, async ({ page }) => {
    await open(page, route);
    await scrollThrough(page);
    await page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"), undefined, { timeout: 15_000 }).catch(() => undefined);
    const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    const summary = result.violations.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} node(s), e.g. ${v.nodes[0]?.html.slice(0, 160)}`);
    expect(summary).toEqual([]);
  });

  for (const width of WIDTHS) {
    test(`no horizontal overflow on ${route} at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 800 ? 800 : 900 });
      await open(page, route);
      await scrollThrough(page);
      const overflow = await page.evaluate(() => {
        const doc = document.documentElement;
        const wide = [...document.querySelectorAll<HTMLElement>("body *")]
          .filter((el) => el.getBoundingClientRect().right > doc.clientWidth + 1 && getComputedStyle(el).position !== "fixed")
          .slice(0, 5)
          .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(el.getBoundingClientRect().right)}`);
        return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, wide };
      });
      expect(overflow.scrollWidth, JSON.stringify(overflow.wide)).toBeLessThanOrEqual(overflow.clientWidth);
    });
  }
}

