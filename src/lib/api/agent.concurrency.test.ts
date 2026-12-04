import { describe, expect, it } from "vitest";
import { TtlCache } from "@/lib/cache/lru";
import { CmcBudget } from "@/lib/cmc/budget";
import { currentBudgetClass } from "@/lib/cmc/budget-context";
import { MemoryBudgetStore } from "@/lib/cmc/budget-store";
import { MemoryCounterStore, checkRateLimit } from "@/lib/rate-limit";
import { McpClient } from "@/lib/mcp/client";
import { fixtureDeps } from "@/test/api-deps";
import { fakeMcpFetch, FIXTURE_TEXT } from "@/test/mcp-fake";
import { handleAgentAudit } from "./agent";

const KEY = "d4e5".repeat(8);
const QUOTE_TIME = Date.parse((FIXTURE_TEXT.quotesWeth as Array<{ last_updated_time: string }>)[0]?.last_updated_time ?? "");
const NOW = QUOTE_TIME + 60_000;
const GOOD = { token: "WETH", goal: "audit_and_trade", amountUsdc: 100 };

/** The real limiter and the real shared budget, wired the way production wires them, over in-memory stores. */
function harness(options: { maxPerMin: number; auditsPerHour: number }) {
  const counters = new MemoryCounterStore();
  const budget = new CmcBudget(new MemoryBudgetStore(), { maxPerMin: options.maxPerMin, agentShare: 0.5, monthlySoftCap: 1e9, monthlyHardCap: 1e9 });
  const mcpServer = fakeMcpFetch();
  const mcp = new McpClient({ apiKey: KEY, fetchImpl: mcpServer.fetch, cache: new TtlCache(), beforeRequest: (endpoint) => budget.acquire("agent", endpoint) });
  const api = fixtureDeps({
    now: NOW,
    rateLimit: (scope, id, limit, windowSec) => checkRateLimit({ scope, identifier: id, limit, windowSec, store: counters }),
    gate: (endpoint) => budget.acquire(currentBudgetClass(), endpoint),
  });
  const deps = { api, mcp: () => mcp, auditsPerHour: () => options.auditsPerHour };
  const post = (ip: string) =>
    handleAgentAudit(new Request("http://localhost/api/agent/audit", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": ip }, body: JSON.stringify(GOOD) }), deps);
  return { post, budget, mcpServer, api };
}

describe("50 concurrent audits", () => {
  it("from one IP: only the per-IP allowance runs, the rest get 429, and no audit is lost to a crash", async () => {
    const { post, mcpServer } = harness({ maxPerMin: 480, auditsPerHour: 10 });
    const responses = await Promise.all(Array.from({ length: 50 }, () => post("203.0.113.9")));
    const statuses = responses.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(40);
    expect(statuses.every((s) => s === 200 || s === 429)).toBe(true);
    expect(responses.filter((r) => r.status === 429).every((r) => Boolean(r.headers.get("retry-after")))).toBe(true);
    // Ten audits, one shared handshake and one 30 second cache: far fewer upstream requests than ten separate audits.
    expect(mcpServer.calls.filter((c) => c.method === "tools/call").length).toBeLessThanOrEqual(10);
  });

  it("from 50 different IPs against a tiny shared budget: upstream requests never exceed the budget, the rest fail closed with RATE_BUDGET", async () => {
    const { post, mcpServer, api, budget } = harness({ maxPerMin: 12, auditsPerHour: 10 });
    const responses = await Promise.all(Array.from({ length: 50 }, (_, i) => post(`198.51.100.${i + 1}`)));
    const bodies = await Promise.all(responses.map(async (r) => ({ status: r.status, body: await r.json() as { error?: { code: string }; report?: { decision: string } } })));
    const upstream = mcpServer.calls.length + api.fetchedPaths.length;
    expect(upstream).toBeLessThanOrEqual(12); // the agent share is 6 of the 12, and nothing else asked for more
    expect((await budget.status()).callsThisMinute).toBeLessThanOrEqual(12);
    for (const { status, body } of bodies) {
      if (status === 503) expect(body.error?.code).toBe("RATE_BUDGET");
      else expect([200, 429]).toContain(status);
    }
    expect(bodies.some((b) => b.status === 503)).toBe(true);
    // Whatever succeeded did not trade on data it could not fetch: an audit that ran out of budget returned an error, not a decision.
    expect(bodies.filter((b) => b.status === 503).every((b) => b.body.report === undefined)).toBe(true);
  });
});

describe("hostile input to /api/agent/audit", () => {
  it("accepts a registry token in any letter case, and rejects an address that is not in the registry", async () => {
    const request = (token: string) => new Request("http://localhost/api/agent/audit", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": "192.0.2.1" }, body: JSON.stringify({ ...GOOD, token }) });
    const { api } = harness({ maxPerMin: 480, auditsPerHour: 10 });
    const deps = { api, mcp: () => new McpClient({ apiKey: KEY, fetchImpl: fakeMcpFetch().fetch, cache: new TtlCache() }), auditsPerHour: () => 10 };
    expect((await handleAgentAudit(request("0x4200000000000000000000000000000000000006"), deps)).status).toBe(200);
    expect((await handleAgentAudit(request("0x4200000000000000000000000000000000000006".toUpperCase().replace("0X", "0x")), deps)).status).toBe(200);
    expect((await handleAgentAudit(request("0x000000000000000000000000000000000000dEaD"), deps)).status).toBe(400);
    expect((await handleAgentAudit(request("0xnotanaddress"), deps)).status).toBe(400);
  });
});
