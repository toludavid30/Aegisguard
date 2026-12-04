import { test as base, type BrowserContext } from "@playwright/test";

/**
 * The app trusts only platform IP headers for per-IP limits (no header = one shared "unknown" client).
 * Locally every e2e test would share that one client and trip the stream/radar per-IP limits, so each
 * test presents its own address on same-origin API calls. Cross-origin requests (RPC hosts) are untouched,
 * because a custom header there would force a CORS preflight.
 */
let counter = 0;

export async function assignClientIp(context: BrowserContext): Promise<string> {
  counter += 1;
  const ip = `10.${(process.pid % 200) + 1}.${Math.floor(counter / 250) % 250}.${(counter % 250) + 1}`;
  await context.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1") {
      await route.continue();
      return;
    }
    await route.continue({ headers: { ...route.request().headers(), "x-vercel-forwarded-for": ip } });
  });
  return ip;
}

export const test = base.extend<{ clientIp: string }>({
  clientIp: [
    async ({ context }, use) => {
      await use(await assignClientIp(context));
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
