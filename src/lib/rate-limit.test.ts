import { describe, expect, it, vi } from "vitest";
import { MemoryCounterStore, UpstashCounterStore, checkRateLimit } from "./rate-limit";

describe("checkRateLimit (memory store)", () => {
  it("allows up to the limit then blocks", async () => {
    const store = new MemoryCounterStore();
    const opts = { scope: "attest", identifier: "203.0.113.7", limit: 2, windowSec: 60, store };
    expect(await checkRateLimit(opts)).toMatchObject({ allowed: true, remaining: 1 });
    expect(await checkRateLimit(opts)).toMatchObject({ allowed: true, remaining: 0 });
    expect(await checkRateLimit(opts)).toMatchObject({ allowed: false, remaining: 0 });
  });

  it("tracks identifiers and scopes independently", async () => {
    const store = new MemoryCounterStore();
    await checkRateLimit({ scope: "a", identifier: "ip1", limit: 1, windowSec: 60, store });
    expect((await checkRateLimit({ scope: "a", identifier: "ip2", limit: 1, windowSec: 60, store })).allowed).toBe(true);
    expect((await checkRateLimit({ scope: "b", identifier: "ip1", limit: 1, windowSec: 60, store })).allowed).toBe(true);
  });

  it("resets after the window", async () => {
    let now = 0;
    const store = new MemoryCounterStore(() => now);
    const opts = { scope: "s", identifier: "ip", limit: 1, windowSec: 10, store };
    await checkRateLimit(opts);
    expect((await checkRateLimit(opts)).allowed).toBe(false);
    now = 10_001;
    expect((await checkRateLimit(opts)).allowed).toBe(true);
  });

  it("counts a burst of parallel calls exactly once each", async () => {
    const store = new MemoryCounterStore();
    const results = await Promise.all(
      Array.from({ length: 10 }, () => checkRateLimit({ scope: "s", identifier: "ip", limit: 3, windowSec: 60, store })),
    );
    expect(results.filter((r) => r.allowed)).toHaveLength(3);
  });
});

describe("UpstashCounterStore", () => {
  const pipelineResponse = (count: number, ttl: number) =>
    new Response(JSON.stringify([{ result: count }, { result: 1 }, { result: ttl }]), { status: 200 });

  it("sends INCR, EXPIRE NX and TTL in one pipeline with a bearer token", async () => {
    const fetchImpl = vi.fn(async () => pipelineResponse(1, 59));
    const store = new UpstashCounterStore("https://redis.example.test/", "tok-value", fetchImpl as unknown as typeof fetch);
    const result = await store.incr("rl:x:ip", 60);
    expect(result).toEqual({ count: 1, ttlSec: 59 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://redis.example.test/pipeline");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok-value");
    expect(JSON.parse(init.body as string)).toEqual([
      ["INCR", "rl:x:ip"],
      ["EXPIRE", "rl:x:ip", 60, "NX"],
      ["TTL", "rl:x:ip"],
    ]);
  });

  it("throws on an upstream HTTP error instead of allowing the call", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    const store = new UpstashCounterStore("https://redis.example.test", "t", fetchImpl as unknown as typeof fetch);
    await expect(store.incr("k", 60)).rejects.toThrow(/HTTP 500/);
  });

  it("blocks once the Redis counter exceeds the limit", async () => {
    const fetchImpl = vi.fn(async () => pipelineResponse(3, 30));
    const store = new UpstashCounterStore("https://redis.example.test", "t", fetchImpl as unknown as typeof fetch);
    const result = await checkRateLimit({ scope: "agent", identifier: "ip", limit: 2, windowSec: 86_400, store });
    expect(result).toEqual({ allowed: false, remaining: 0, resetSec: 30 });
  });
});
