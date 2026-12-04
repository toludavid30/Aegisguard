import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/errors";
import { jsonResponse, sequenceFetch } from "@/test/fake-fetch";
import { z } from "zod";
import { BREAKER_SEC, CmcBudget, type BudgetClass } from "./budget";
import { TtlCache } from "@/lib/cache/lru";
import { MemoryBudgetStore, UpstashBudgetStore, type BudgetStore } from "./budget-store";
import { CmcClient, MAX_429_RETRIES } from "./client";

const CONFIG = { maxPerMin: 40, agentShare: 0.4, monthlySoftCap: 12_000, monthlyHardCap: 15_000 };
const T0 = Date.UTC(2026, 11, 2, 10, 0, 5);

function make(config = CONFIG, start = T0) {
  let now = start;
  const store = new MemoryBudgetStore(() => now);
  const budget = new CmcBudget(store, config, () => now);
  return { budget, store, advance: (ms: number) => { now += ms; }, set: (ms: number) => { now = ms; } };
}
async function outcome(budget: CmcBudget, cls: BudgetClass): Promise<"ok" | "denied"> {
  try {
    await budget.acquire(cls, "/x");
    return "ok";
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).code).toBe("RATE_BUDGET");
    return "denied";
  }
}
const count = (list: string[], value: string) => list.filter((entry) => entry === value).length;

describe("the shared minute budget", () => {
  it("never admits more than the budget, however many calls arrive at once", async () => {
    const { budget } = make();
    const results = await Promise.all(Array.from({ length: 300 }, () => outcome(budget, "critical")));
    expect(count(results, "ok")).toBe(40);
    expect(count(results, "denied")).toBe(260);
    expect((await budget.status()).callsThisMinute).toBe(40);
  });

  it("holds when every class competes in parallel: total 40, agent at most 16, stream at most 8", async () => {
    const { budget } = make();
    const classes: BudgetClass[] = ["agent", "stream", "critical"];
    const calls = Array.from({ length: 450 }, (_, i) => ({ cls: classes[i % 3] as BudgetClass }));
    const results = await Promise.all(calls.map(async ({ cls }) => ({ cls, result: await outcome(budget, cls) })));
    const admitted = results.filter((r) => r.result === "ok");
    expect(admitted).toHaveLength(40);
    expect(admitted.filter((r) => r.cls === "agent").length).toBeLessThanOrEqual(16);
    expect(admitted.filter((r) => r.cls === "stream").length).toBeLessThanOrEqual(8);
  });

  it("reserves by class: agent 16 and stream 8 of the 40, while critical may use whatever is left, up to everything", async () => {
    const { budget } = make();
    const agent = await Promise.all(Array.from({ length: 30 }, () => outcome(budget, "agent")));
    const stream = await Promise.all(Array.from({ length: 30 }, () => outcome(budget, "stream")));
    expect(count(agent, "ok")).toBe(16);
    expect(count(stream, "ok")).toBe(8);
    const critical = await Promise.all(Array.from({ length: 30 }, () => outcome(budget, "critical")));
    expect(count(critical, "ok")).toBe(16); // 40 - 16 - 8
    const fresh = make();
    const all = await Promise.all(Array.from({ length: 60 }, () => outcome(fresh.budget, "critical")));
    expect(count(all, "ok")).toBe(40); // critical alone can use the full budget
  });

  it("a denied call frees what it reserved, so denials never eat the budget", async () => {
    const { budget } = make();
    for (let i = 0; i < 40; i += 1) await outcome(budget, "critical");
    for (let i = 0; i < 20; i += 1) expect(await outcome(budget, "agent")).toBe("denied");
    expect((await budget.status()).callsThisMinute).toBe(40);
  });

  it("starts a fresh budget each minute and says how long to wait", async () => {
    const { budget, advance } = make();
    for (let i = 0; i < 40; i += 1) await budget.acquire("critical", "/x");
    const error = await budget.acquire("critical", "/x").catch((e: ApiError) => e);
    expect(error).toMatchObject({ code: "RATE_BUDGET", details: { retryAfterSec: expect.any(Number) } });
    expect((error as ApiError).details.retryAfterSec).toBeGreaterThan(0);
    expect((error as ApiError).details.retryAfterSec).toBeLessThanOrEqual(60);
    advance(60_000);
    expect(await outcome(budget, "critical")).toBe("ok");
  });
});

describe("the circuit breaker", () => {
  it("opens on a 429, refuses every class for the wait, then closes", async () => {
    const { budget, advance } = make();
    const waitSec = await budget.onRateLimited({ endpoint: "/x", class: "critical" });
    expect(waitSec).toBe(BREAKER_SEC);
    for (const cls of ["critical", "agent", "stream"] as const) expect(await outcome(budget, cls)).toBe("denied");
    expect((await budget.status()).breakerOpenSec).toBeGreaterThan(0);
    advance((BREAKER_SEC - 1) * 1000);
    expect(await outcome(budget, "critical")).toBe("denied");
    advance(2_000);
    expect(await outcome(budget, "critical")).toBe("ok");
    expect((await budget.status()).breakerOpenSec).toBe(0);
  });

  it("honours a longer Retry-After than the default 30 seconds", async () => {
    const { budget } = make();
    expect(await budget.onRateLimited({ endpoint: "/x", class: "agent", retryAfterSec: 75 })).toBe(75);
  });
});

describe("the monthly credit allowance", () => {
  it("counts credits, pauses agent and stream past the soft cap, and keeps critical working", async () => {
    const { budget } = make({ ...CONFIG, monthlySoftCap: 100, monthlyHardCap: 150 });
    await budget.recordCredits(60);
    await budget.recordCredits(41);
    expect((await budget.status()).creditsUsedThisMonth).toBe(101);
    expect((await budget.status()).creditsLow).toBe(true);
    expect(await outcome(budget, "agent")).toBe("denied");
    expect(await outcome(budget, "stream")).toBe("denied");
    expect(await outcome(budget, "critical")).toBe("ok");
  });

  it("refuses everything at the hard cap, and ignores junk credit counts", async () => {
    const { budget } = make({ ...CONFIG, monthlySoftCap: 100, monthlyHardCap: 150 });
    await budget.recordCredits(Number.NaN);
    await budget.recordCredits(-5);
    await budget.recordCredits(0);
    expect((await budget.status()).creditsUsedThisMonth).toBe(0);
    await budget.recordCredits(150);
    expect((await budget.status()).creditsExhausted).toBe(true);
    expect(await outcome(budget, "critical")).toBe("denied");
  });

  it("starts a new count in a new month", async () => {
    const { budget, set } = make({ ...CONFIG, monthlySoftCap: 10, monthlyHardCap: 20 });
    await budget.recordCredits(15);
    expect((await budget.status()).creditsLow).toBe(true);
    set(Date.UTC(2027, 0, 2));
    expect((await budget.status()).creditsLow).toBe(false);
  });
});

describe("failing closed when the store is down", () => {
  const broken = (): BudgetStore => {
    const fail = async (): Promise<never> => {
      throw new Error("redis down");
    };
    return { incrBy: fail, decr: fail, get: fail, ttl: fail, setEx: fail };
  };

  it("refuses the call with a short retry instead of letting it through", async () => {
    const budget = new CmcBudget(broken(), CONFIG, () => T0);
    const error = await budget.acquire("critical", "/v1/dex/holders/list").catch((e: ApiError) => e);
    expect(error).toMatchObject({ code: "RATE_BUDGET", details: { retryAfterSec: 5 } });
    expect((error as ApiError).message).toMatch(/could not be checked/);
  });

  it("refuses when only the counter write fails", async () => {
    const memory = new MemoryBudgetStore(() => T0);
    const store: BudgetStore = { ...memory, get: (k) => memory.get(k), ttl: (k) => memory.ttl(k), decr: (k) => memory.decr(k), setEx: (k, t) => memory.setEx(k, t), incrBy: async () => { throw new Error("write failed"); } };
    expect(await outcome(new CmcBudget(store, CONFIG, () => T0), "critical")).toBe("denied");
  });

  it("the Upstash store sends atomic commands, and a non-200 or an error entry is a failure", async () => {
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const commands = JSON.parse(String(init?.body)) as string[][];
      return jsonResponse(commands.map((command) => ({ result: command[0] === "INCRBY" ? 7 : command[0] === "TTL" ? 42 : command[0] === "GET" ? "9" : "OK" })));
    });
    const store = new UpstashBudgetStore("https://redis.example", "t", fetchImpl as unknown as typeof fetch);
    expect(await store.incrBy("k", 1, 120)).toBe(7);
    expect(JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body))).toEqual([["INCRBY", "k", 1], ["EXPIRE", "k", 120, "NX"]]);
    expect(await store.ttl("k")).toBe(42);
    expect(await store.get("k")).toBe(9);
    await expect(new UpstashBudgetStore("https://redis.example", "t", (async () => new Response("no", { status: 500 })) as typeof fetch).incrBy("k", 1, 1)).rejects.toThrow();
    await expect(new UpstashBudgetStore("https://redis.example", "t", (async () => jsonResponse([{ error: "ERR" }])) as typeof fetch).get("k")).rejects.toThrow();
  });
});

const quoteSchema = z.object({ data: z.object({ ok: z.boolean() }), status: z.object({ timestamp: z.string(), error_code: z.union([z.number(), z.string()]), credit_count: z.number().optional() }) });
const okBody = (credits?: number) => ({ data: { ok: true }, status: { timestamp: "2026-12-02T00:00:00Z", error_code: 0, ...(credits !== undefined ? { credit_count: credits } : {}) } });
const request = { method: "GET" as const, path: "/v1/test", schema: quoteSchema, ttlMs: 60_000 };

describe("the REST client and the gate", () => {
  it("asks the gate before every network request and never for a cache hit", async () => {
    const gate = vi.fn(async () => undefined);
    const fetchImpl = sequenceFetch(() => jsonResponse(okBody(1)));
    const client = new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl, gate, retries: 0 });
    await client.request(request);
    await client.request(request);
    expect(fetchImpl.calls).toHaveLength(1);
    expect(gate).toHaveBeenCalledTimes(1);
    expect(gate).toHaveBeenCalledWith("/v1/test");
  });

  it("makes no request at all when the gate refuses, and surfaces RATE_BUDGET", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse(okBody()));
    const client = new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl, gate: async () => { throw new ApiError("RATE_BUDGET", "used up", { retryAfterSec: 12 }); } });
    await expect(client.request(request)).rejects.toMatchObject({ code: "RATE_BUDGET", details: { retryAfterSec: 12 } });
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it("reports the credits CoinMarketCap says a call cost", async () => {
    const onCredits = vi.fn();
    const client = new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl: sequenceFetch(() => jsonResponse(okBody(3))), onCredits });
    await client.request(request);
    expect(onCredits).toHaveBeenCalledWith(3);
  });

  it("retries a short Retry-After once, then succeeds, without opening the breaker", async () => {
    const sleep = vi.fn(async () => undefined);
    const onRateLimited = vi.fn(async () => 30);
    const fetchImpl = sequenceFetch(() => new Response("{}", { status: 429, headers: { "retry-after": "1" } }), () => jsonResponse(okBody()));
    const client = new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl, sleep, onRateLimited });
    await expect(client.request(request)).resolves.toBeDefined();
    expect(sleep).toHaveBeenCalledWith(1_000);
    expect(onRateLimited).not.toHaveBeenCalled();
  });

  it("backs off with jitter when there is no Retry-After, at most twice, then opens the breaker", async () => {
    const sleeps: number[] = [];
    const onRateLimited = vi.fn(async () => 30);
    const fetchImpl = sequenceFetch(() => new Response("{}", { status: 429 }));
    const client = new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl, sleep: async (ms) => void sleeps.push(ms), onRateLimited });
    const error = await client.request(request).catch((e: ApiError) => e);
    expect(error).toMatchObject({ code: "RATE_BUDGET", details: { httpStatus: 429, retryAfterSec: 30 } });
    expect(fetchImpl.calls).toHaveLength(MAX_429_RETRIES + 1);
    expect(sleeps).toHaveLength(MAX_429_RETRIES);
    expect(sleeps[0]).toBeGreaterThanOrEqual(400);
    expect(sleeps[0]).toBeLessThan(600);
    expect(sleeps[1]).toBeGreaterThanOrEqual(800);
    expect(sleeps[1]).toBeLessThan(1_000);
    expect(onRateLimited).toHaveBeenCalledTimes(1);
  });

  it("does not wait out a long Retry-After: the breaker opens straight away", async () => {
    const sleep = vi.fn(async () => undefined);
    const onRateLimited = vi.fn(async (info: { retryAfterSec?: number }) => Math.max(30, info.retryAfterSec ?? 0));
    const fetchImpl = sequenceFetch(() => new Response("{}", { status: 429, headers: { "retry-after": "45" } }));
    const error = await new CmcClient({ apiKey: "k", cache: new TtlCache(), fetchImpl, sleep, onRateLimited }).request(request).catch((e: ApiError) => e);
    expect(error).toMatchObject({ code: "RATE_BUDGET", details: { retryAfterSec: 45 } });
    expect(sleep).not.toHaveBeenCalled();
    expect(fetchImpl.calls).toHaveLength(1);
  });
});
