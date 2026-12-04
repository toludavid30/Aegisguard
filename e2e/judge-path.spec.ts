import { type Page } from "@playwright/test";
import { assignClientIp } from "./helpers/test";
import { expect, test } from "@playwright/test";
import { createPublicClient, http, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { watchConsole } from "./helpers/console";
import { installTestWallet } from "./helpers/wallet";

// A fresh wallet (E2E_WALLET_PRIVATE_KEY) proves the whole funnel from zero; the deployer key is the fallback.
const privateKey = (process.env.E2E_WALLET_PRIVATE_KEY ?? process.env.DEPLOYER_PRIVATE_KEY) as Hex | undefined;
const rpcUrl = process.env.BASE_SEPOLIA_RPC_URL;

// Every secret this run could leak. Read from the environment, never printed.
const secretValues = () =>
  ["CMC_PRO_API_KEY", "RELAYER_PRIVATE_KEY", "DEPLOYER_PRIVATE_KEY", "BASE_SEPOLIA_RPC_URL", "BASESCAN_API_KEY", "UPSTASH_REDIS_REST_TOKEN"]
    .map((name) => ({ name, value: process.env[name] }))
    .filter((entry): entry is { name: string; value: string } => typeof entry.value === "string" && entry.value.length >= 8);

test.describe("judge path (real CMC data, real Base Sepolia transactions)", () => {
  test.skip(!privateKey || !rpcUrl, "needs DEPLOYER_PRIVATE_KEY and BASE_SEPOLIA_RPC_URL in .env.local");
  test.describe.configure({ mode: "serial" });

  let page: Page;
  let wallet: Awaited<ReturnType<typeof installTestWallet>>;
  let problems: () => string[];
  const responseBodies: string[] = [];
  const failedResponses: string[] = [];
  // Every JSON-RPC call the browser makes to a chain node, by method, counted per request body (a batch counts each entry).
  const rpcCalls: Record<string, number> = {};
  const rpcHosts: Record<string, number> = {};

  test.beforeAll(async ({ browser }) => {
    // A fresh incognito-style context: no stored wallet, cookies or local storage.
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await assignClientIp(context);
    wallet = await installTestWallet(context, { privateKey: privateKey as Hex, rpcUrl: rpcUrl as string });
    page = await context.newPage();
    problems = watchConsole(page);
    page.on("request", (request) => {
      if (request.method() !== "POST") return;
      const body = request.postData();
      if (!body || !body.includes('"jsonrpc"') || !body.includes('"eth_')) return;
      try {
        const parsed = JSON.parse(body) as { method?: string; params?: unknown } | Array<{ method?: string; params?: unknown }>;
        for (const entry of Array.isArray(parsed) ? parsed : [parsed]) {
          const method = entry.method ?? "unknown";
          // An eth_call is told apart by the 4-byte selector of its calldata, so the log says which read it was.
          const data = method === "eth_call" ? (entry as { params?: Array<{ data?: string; input?: string }> }).params?.[0]?.data ?? (entry as { params?: Array<{ input?: string }> }).params?.[0]?.input : undefined;
          const key = data ? `${method}:${data.slice(0, 10)}` : method;
          rpcCalls[key] = (rpcCalls[key] ?? 0) + 1;
        }
        const host = new URL(request.url()).host;
        rpcHosts[host] = (rpcHosts[host] ?? 0) + 1;
      } catch {
        /* not JSON: ignore */
      }
    });
    page.on("response", (response) => {
      if (response.status() >= 400) failedResponses.push(`${response.status()} ${new URL(response.url()).origin}${new URL(response.url()).pathname}`);
    });
    page.on("response", async (response) => {
      if (!response.url().includes("/api/")) return;
      responseBodies.push(await response.text().catch(() => ""));
    });
  });
  test.afterAll(async () => page.context().close());

  test("connect the test wallet", async () => {
    await page.goto("/swap", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: /^Connect Wallet$/ }).first().click();
    await page.getByRole("button", { name: /MetaMask|Browser Wallet|Injected/i }).first().click();
    await expect(page.getByRole("button", { name: /0x[0-9a-fA-F]{2,}/ }).first()).toBeVisible({ timeout: 60_000 });
  });

  test("mint, deposit and save the default policy (only what is missing)", async () => {
    await page.getByRole("button", { name: /1\. Fund and set default policy/ }).click();
    await expect(page.getByText(/Funded and policy saved|Already funded/)).toBeVisible({ timeout: 180_000 });
  });

  test("Preset A swap confirms on Base Sepolia", async () => {
    await page.getByRole("button", { name: /2\. Run Preset A swap/ }).click();
    await expect(page.getByText(/Confirmed on Base Sepolia/)).toBeVisible({ timeout: 180_000 });
    const link = page.locator('a[href*="sepolia.basescan.org/tx/"]').first();
    await expect(link).toBeVisible();
    const hash = (await link.getAttribute("href"))?.split("/tx/")[1] as Hex;
    const receipt = await createPublicClient({ chain: baseSepolia, transport: http(rpcUrl) }).getTransactionReceipt({ hash });
    expect(receipt.status).toBe("success");
    expect(wallet.sentTransactions()).toContain(hash); // sent by this run's wallet, not a leftover
  });

  test("Preset B with the bypass on reverts onchain and shows the decoded error", async () => {
    await page.getByRole("button", { name: /Preset B/ }).first().click();
    await page.getByRole("checkbox", { name: /Bypass UI Pre-Check/ }).check();
    await page.getByRole("button", { name: /Send anyway and watch it revert/ }).click();
    await expect(page.getByText(/Reverted onchain/)).toBeVisible({ timeout: 180_000 });
    await expect(page.getByText(/^Blocked by AegisGuardVault: Go\+ security flags 0x10/)).toBeVisible();
    const link = page.locator('a[href*="sepolia.basescan.org/tx/"]').last();
    const hash = (await link.getAttribute("href"))?.split("/tx/")[1] as Hex;
    const receipt = await createPublicClient({ chain: baseSepolia, transport: http(rpcUrl) }).getTransactionReceipt({ hash });
    expect(receipt.status).toBe("reverted"); // a real failed transaction, not a simulation
    expect(wallet.sentTransactions()).toContain(hash);
  });

  test("the inspector shows at least six traces and no secrets anywhere", async () => {
    await page.getByRole("button", { name: /API Trace/ }).first().click();
    const drawer = page.getByRole("dialog", { name: /API Inspector/i });
    await expect(drawer).toBeVisible();
    expect(await drawer.getByTestId("trace-entry").count()).toBeGreaterThanOrEqual(6);
    const rendered = (await page.evaluate(() => document.body.innerText)) + (await page.content());
    const haystack = [rendered, ...responseBodies].join("\n");
    const leaked = secretValues().filter(({ value }) => haystack.includes(value)).map(({ name }) => name);
    expect(leaked).toEqual([]);
  });

  test("the agent runs an MCP audit, then trades inside its onchain budget", async () => {
    const rpcBefore = Object.values(rpcCalls).reduce((a, b) => a + b, 0);
    const methodsBefore = { ...rpcCalls };
    await page.goto("/agent", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /0x[0-9a-fA-F]{2,}/ }).first()).toBeVisible({ timeout: 60_000 });
    await page.getByRole("button", { name: "Generate test agent" }).click();
    await expect(page.getByTestId("agent-address")).toBeVisible();
    await page.getByRole("button", { name: /Send .* test ETH for gas/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Funded" })).toBeVisible({ timeout: 180_000 });
    await page.getByRole("button", { name: "Grant budget to agent" }).click();
    await expect(page.getByTestId("grant-cap")).toBeVisible({ timeout: 180_000 });

    await page.getByRole("button", { name: /Run AI Agent Audit/ }).first().click();
    const report = page.getByTestId("agent-report");
    await expect(report).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId("agent-decision")).toContainText("Decision: TRADE");
    const stages = page.getByTestId("handshake").locator(":scope > li");
    await expect(stages).toHaveCount(4);
    for (let i = 0; i < 4; i += 1) await expect(stages.nth(i)).toHaveAttribute("data-state", "done");
    await expect(page.getByTestId("call-ledger")).toContainText(/Audits remaining this hour/);
    await expect(page.getByTestId("agent-swap")).toBeVisible({ timeout: 180_000 });
    await expect(page.getByTestId("agent-swap")).toContainText(/Confirmed|confirmed/, { timeout: 180_000 });

    await page.getByRole("button", { name: /API Trace/ }).first().click();
    const drawer = page.getByRole("dialog", { name: /API Inspector/i });
    await expect(drawer).toBeVisible();
    const mcpTraces = drawer.getByTestId("trace-entry").filter({ hasText: "MCP Key" });
    expect(await mcpTraces.count()).toBeGreaterThanOrEqual(3);
    const perMethod = Object.fromEntries(Object.entries(rpcCalls).map(([method, n]) => [method, n - (methodsBefore[method] ?? 0)]).filter(([, n]) => (n as number) > 0));
    const agentRunTotal = Object.values(rpcCalls).reduce((a, b) => a + b, 0) - rpcBefore;
    process.stdout.write(`RPC_COUNT agent run: ${agentRunTotal} requests ${JSON.stringify(perMethod)} hosts ${JSON.stringify(rpcHosts)}\n`);
    const haystack = [(await page.evaluate(() => document.body.innerText)) + (await page.content()), ...responseBodies].join("\n");
    expect(haystack.toLowerCase()).not.toContain("x-cmc-mcp-api-key");
    expect(secretValues().filter(({ value }) => haystack.includes(value)).map(({ name }) => name)).toEqual([]);
  });

  test("no console errors or warnings during the whole journey", async () => {
    expect({ problems: problems(), failedResponses }).toEqual({ problems: [], failedResponses: [] });
  });
});
