import { describe, expect, it, vi } from "vitest";
import { HOLDERS_20S, QUOTES_15S, SECURITY_60S, TtlCache } from "./lru";

describe("TtlCache", () => {
  it("loads once and serves later calls from the cache", async () => {
    const cache = new TtlCache();
    const loader = vi.fn(async () => 42);
    const first = await cache.getOrLoad("k", HOLDERS_20S, loader);
    const second = await cache.getOrLoad("k", HOLDERS_20S, loader);
    expect(first).toEqual({ value: 42, cacheHit: false });
    expect(second).toEqual({ value: 42, cacheHit: true });
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("expires entries after their TTL", async () => {
    let now = 1_000;
    const cache = new TtlCache({ now: () => now });
    const loader = vi.fn(async () => now);
    await cache.getOrLoad("k", QUOTES_15S, loader);
    now += QUOTES_15S - 1;
    expect((await cache.getOrLoad("k", QUOTES_15S, loader)).cacheHit).toBe(true);
    now += 1;
    const expired = await cache.getOrLoad("k", QUOTES_15S, loader);
    expect(expired.cacheHit).toBe(false);
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("honours a different TTL per call", async () => {
    let now = 0;
    const cache = new TtlCache({ now: () => now });
    await cache.getOrLoad("short", QUOTES_15S, async () => 1);
    await cache.getOrLoad("long", SECURITY_60S, async () => 2);
    now = QUOTES_15S + 1;
    expect((await cache.getOrLoad("short", QUOTES_15S, async () => 1)).cacheHit).toBe(false);
    expect((await cache.getOrLoad("long", SECURITY_60S, async () => 2)).cacheHit).toBe(true);
  });

  it("shares one in-flight request between concurrent callers", async () => {
    const cache = new TtlCache();
    let release: (value: string) => void = () => undefined;
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const calls = [cache.getOrLoad("k", 1_000, loader), cache.getOrLoad("k", 1_000, loader), cache.getOrLoad("k", 1_000, loader)];
    release("shared");
    const results = await Promise.all(calls);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.value)).toEqual(["shared", "shared", "shared"]);
    expect(results.filter((r) => !r.cacheHit)).toHaveLength(1);
  });

  it("never caches a failed load and lets the next caller retry", async () => {
    const cache = new TtlCache();
    await expect(
      cache.getOrLoad("k", 1_000, async () => {
        throw new Error("upstream down");
      }),
    ).rejects.toThrow("upstream down");
    expect(cache.size).toBe(0);
    const retry = await cache.getOrLoad("k", 1_000, async () => "ok");
    expect(retry).toEqual({ value: "ok", cacheHit: false });
  });

  it("propagates a failure to every concurrent waiter", async () => {
    const cache = new TtlCache();
    const loader = () => Promise.reject(new Error("boom"));
    const results = await Promise.allSettled([cache.getOrLoad("k", 1_000, loader), cache.getOrLoad("k", 1_000, loader)]);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
  });

  it("evicts least-recently-used entries beyond max", async () => {
    const cache = new TtlCache({ max: 2 });
    await cache.getOrLoad("a", 1_000, async () => 1);
    await cache.getOrLoad("b", 1_000, async () => 2);
    await cache.getOrLoad("c", 1_000, async () => 3);
    expect(cache.size).toBe(2);
    expect((await cache.getOrLoad("a", 1_000, async () => 9)).cacheHit).toBe(false);
  });
});
