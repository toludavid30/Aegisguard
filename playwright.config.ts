import { defineConfig, devices } from "@playwright/test";

// Load .env.local for the test wallet and secret-leak checks (Node 20.12+). Values are never printed.
try {
  process.loadEnvFile(".env.local");
} catch {
  /* .env.local is optional: specs that need it skip themselves */
}

const PORT = Number(process.env.E2E_PORT ?? 5174);

export default defineConfig({
  testDir: "./e2e",
  timeout: 240_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "./e2e/.results",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${PORT}`,
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 900 },
    trace: "off",
  },
  // Serves the production build. Run `bun run build` first; reuses a server that is already up.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: `AEGIS_E2E_VOLATILE_STORES=1 bunx next start -p ${PORT}`, url: `http://localhost:${PORT}`, reuseExistingServer: true, timeout: 120_000 },
});
