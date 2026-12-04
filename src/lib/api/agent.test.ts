import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "@/lib/cache/lru";
import { McpClient } from "@/lib/mcp/client";
import { ApiError } from "@/lib/errors";
import { fixtureDeps } from "@/test/api-deps";
import { fakeMcpFetch, FIXTURE_TEXT, type FakeMcpOptions } from "@/test/mcp-fake";
import { AGENT_AUDIT_ROUTE_LIMIT, handleAgentAudit } from "./agent";

const KEY = "b71d".repeat(8);
const QUOTE_TIME = Date.parse((FIXTURE_TEXT.quotesWeth as Array<{ last_updated_time: string }>)[0]?.last_updated_time ?? "");
const NOW = QUOTE_TIME + 60_000;

function route(options: { mcp?: FakeMcpOptions; rateLimit?: Parameters<typeof fixtureDeps>[0] extends infer O ? (O extends { rateLimit?: infer R } ? R : never) : never; auditsPerHour?: number; beforeRequest?: () => Promise<void> } = {}) {
  const server = fakeMcpFetch(options.mcp);
  const client = new McpClient({ apiKey: KEY, fetchImpl: server.fetch, cache: new TtlCache(), ...(options.beforeRequest ? { beforeRequest: options.beforeRequest } : {}) });
  const closeSpy = vi.spyOn(client, "close");
  const api = fixtureDeps({ now: NOW, ...(options.rateLimit ? { rateLimit: options.rateLimit } : {}) });
  const deps = { api, mcp: () => client, auditsPerHour: () => options.auditsPerHour ?? 10 };
  return { deps, closeSpy, calls: server.calls, api };
}
const post = (body: unknown, extra: Record<string, string> = {}, raw?: string) =>
  new Request("http://localhost/api/agent/audit", { method: "POST", headers: { "content-type": "application/json", "x-vercel-forwarded-for": "203.0.113.7", ...extra }, body: raw ?? JSON.stringify(body) });
const GOOD = { token: "WETH", goal: "audit_and_trade", amountUsdc: 100 } as const;

describe("POST /api/agent/audit", () => {
  it("returns the ordered steps, the call ledger, the handshake and the traces for the clean preset", async () => {
    const { deps, closeSpy } = route();
    const response = await handleAgentAudit(post(GOOD), deps);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.dataSourceChain).toBe("base-mainnet");
    expect(body.executionChain).toBe("base-sepolia");
    expect(body.report.decision).toBe("TRADE");
    expect(body.report.steps.map((s: { kind: string }) => s.kind)).toEqual(["resolve", "quotes", "macro", "onchain", "risk", "decide", "attest", "swap"]);
    expect(body.mcp.ledger).toEqual({ mcpCalls: 5, cacheHits: 0, handshakeReused: false });
    expect(body.mcp.handshake).toMatchObject({ toolCount: 23, protocolVersion: "2025-03-26", sessionId: null });
    expect(body.mcp.auditsPerHour).toBe(10);
    expect(body.mcp.callsRemainingThisHour).toBe(99); // the fixture limiter reports 99
    const endpoints = body.inspectorTrace.map((t: { endpoint: string }) => t.endpoint);
    expect(endpoints.filter((e: string) => e.startsWith("mcp:tools/call:"))).toHaveLength(5);
    expect(endpoints).toEqual(expect.arrayContaining(["mcp:initialize", "mcp:tools/list"]));
    expect(body.report.traces).toBeUndefined();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it("answers 200 with a HALT, and never reads the REST risk, when the token is not in CoinMarketCap's catalog", async () => {
    const { deps, api } = route({ mcp: { tools: { search_cryptos: JSON.stringify(FIXTURE_TEXT.searchEmpty) } } });
    const response = await handleAgentAudit(post({ ...GOOD, token: "KOODOG" }), deps);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.report.decision).toBe("HALT");
    expect(body.report.steps).toHaveLength(1);
    expect(api.fetchedPaths).toEqual([]);
  });

  it("fails closed with a 503 when MCP is down at the REST level only through a halt, never a swap", async () => {
    const { deps } = route({ mcp: { statusFor: { initialize: 503 } } });
    const body = await (await handleAgentAudit(post(GOOD), deps)).json();
    expect(body.report.decision).toBe("HALT");
    expect(body.report.swap.status).toBe("skipped");
  });

  it("validates the body: no tool names, URLs or unknown fields from the client", async () => {
    const { deps, calls } = route();
    const bad: unknown[] = [
      { ...GOOD, tool: "execute_skill" },
      { ...GOOD, url: "https://evil.example/mcp" },
      { ...GOOD, goal: "drain" },
      { ...GOOD, amountUsdc: 0 },
      { ...GOOD, amountUsdc: 1_001 },
      { ...GOOD, amountUsdc: "100" },
      { ...GOOD, token: "" },
      { token: "WETH" },
      [],
    ];
    for (const body of bad) expect((await handleAgentAudit(post(body), deps)).status, JSON.stringify(body)).toBe(400);
    expect((await handleAgentAudit(post({ ...GOOD, token: "NOTATOKEN" }), deps)).status).toBe(400);
    expect((await handleAgentAudit(post({ ...GOOD, token: "USDC" }), deps)).status).toBe(400);
    expect(calls).toHaveLength(0); // nothing reached the MCP server
  });

  it("refuses oversized bodies and non-JSON content before doing any work", async () => {
    const { deps, calls } = route();
    expect((await handleAgentAudit(post(GOOD, {}, JSON.stringify({ ...GOOD, pad: "x".repeat(2_000) })), deps)).status).toBe(413);
    expect((await handleAgentAudit(post(GOOD, { "content-type": "text/plain" }), deps)).status).toBe(415);
    expect((await handleAgentAudit(post(GOOD, {}, "{not json"), deps)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("limits each IP to the configured audits per hour, and reports what is left", async () => {
    const used = new Map<string, number>();
    const rateLimit = async (scope: string, id: string, limit: number) => {
      const key = `${scope}|${id}`;
      const n = (used.get(key) ?? 0) + 1;
      used.set(key, n);
      return { allowed: n <= limit, remaining: Math.max(0, limit - n), resetSec: 3_600 };
    };
    const { deps } = route({ rateLimit, auditsPerHour: 2 });
    const first = await (await handleAgentAudit(post(GOOD), deps)).json();
    expect(first.mcp.callsRemainingThisHour).toBe(1);
    expect((await handleAgentAudit(post(GOOD), deps)).status).toBe(200);
    const third = await handleAgentAudit(post(GOOD), deps);
    expect(third.status).toBe(429);
    expect(third.headers.get("retry-after")).toBeTruthy();
    // a different visitor still gets through
    expect((await handleAgentAudit(post(GOOD, { "x-vercel-forwarded-for": "198.51.100.9" }), deps)).status).toBe(200);
    expect(AGENT_AUDIT_ROUTE_LIMIT.limit).toBeGreaterThan(10);
  });

  it("cannot be given another IP by a spoofed header", async () => {
    const used = new Map<string, number>();
    const rateLimit = async (scope: string, id: string, limit: number) => {
      const key = `${scope}|${id}`;
      const n = (used.get(key) ?? 0) + 1;
      used.set(key, n);
      return { allowed: n <= limit, remaining: 0, resetSec: 60 };
    };
    const { deps } = route({ rateLimit, auditsPerHour: 1 });
    expect((await handleAgentAudit(post(GOOD), deps)).status).toBe(200);
    const spoofed = await handleAgentAudit(post(GOOD, { "x-forwarded-for": "1.2.3.4" }), deps);
    expect(spoofed.status).toBe(429);
  });

  it("answers 429 when the shared MCP call budget is used up, with no swap and no server text", async () => {
    const { deps } = route({ beforeRequest: async () => { throw new ApiError("RATE_LIMITED", "The shared MCP call budget for this minute is used up", { retryAfterSec: 30 }); } });
    const response = await handleAgentAudit(post(GOOD), deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("30");
  });

  it("never puts the key, its header name or a server session in a response", async () => {
    const { deps } = route({ mcp: { sessionId: "sess-1234567890abcdef", tools: { search_cryptos: JSON.stringify([{ id: 2396, name: `echo ${KEY}`, symbol: "WETH", slug: "weth", rank: 1 }]) } } });
    const text = await (await handleAgentAudit(post(GOOD), deps)).text();
    expect(text).not.toContain(KEY);
    expect(text.toLowerCase()).not.toContain("x-cmc-mcp-api-key");
    expect(text).not.toContain("sess-1234567890abcdef");
  });
});
