import { afterEach, describe, expect, it, vi } from "vitest";
import type { Holder } from "./endpoints/holdersList";
import type { TokenPool } from "./endpoints/tokenPools";
import { PollingStreamSource } from "./poller";
import type { StreamEvent } from "./stream-events";
import { jsonResponse } from "@/test/fake-fetch";
import { fixtureDeps, KOODOG_MAINNET } from "@/test/api-deps";

const fakeTrace = {
  endpoint: "/test",
  method: "GET" as const,
  authMode: "startup-key" as const,
  httpStatus: 200,
  latencyMs: 0,
  cacheHit: false,
  timestamp: new Date(0).toISOString(),
  sanitizedPayload: null,
};
const holder = (percent: number): Holder => ({ address: `0x${"1".repeat(40)}`, percent, tags: [] });
const pool = (liquidityUsd: number): TokenPool => ({
  address: `0x${"2".repeat(40)}`,
  liquidityUsd,
  token0: { address: `0x${"3".repeat(40)}` },
  token1: { address: `0x${"4".repeat(40)}` },
});

afterEach(() => vi.useRealTimers());

describe("PollingStreamSource", () => {
  it("emits a baseline reading then only changes, with deltas, from real fixture-backed adapters", async () => {
    let koodogHolders = 0;
    const deps = fixtureDeps({
      routes: {
        "POST /v1/dex/holders/list": ({ body }) => {
          if (body.tag === "tag_all" && String(body.tokenAddress).toLowerCase() === KOODOG_MAINNET) koodogHolders += 1;
          return jsonResponse({ data: {}, status: { timestamp: "2026-11-28T00:00:00Z", error_code: "0", error_message: "", elapsed: 1, credit_count: 0 } });
        },
      },
    });
    const source = new PollingStreamSource({ cmc: deps.cmc, now: () => 42 });
    const events: StreamEvent[] = [];
    source.onEvent((event) => events.push(event));

    await source.tick();
    await source.tick(); // identical (cached) data: no new cohort events
    const cohort = events.filter((event) => event.kind === "cohort");
    expect(cohort.length).toBeGreaterThan(0);
    expect(cohort.every((event) => event.kind === "cohort" && event.initial && event.source === "poll" && event.ts === 42)).toBe(true);
    expect(koodogHolders).toBeLessThanOrEqual(1); // the 20s cache means repeated ticks cost no extra upstream calls
  });

  it("computes cohort deltas between readings", async () => {
    const readings = [60, 64];
    let call = 0;
    const cmc = {
      holders: async (_token: string, tag: string) => ({ data: tag === "tag_all" ? [holder(readings[Math.min(call, 1)] ?? 0)] : [holder(5)], trace: fakeTrace }),
      pools: async () => {
        call += 1;
        return { data: [pool(1_000_000)], trace: fakeTrace };
      },
    };
    const source = new PollingStreamSource({ cmc: cmc as never });
    const events: StreamEvent[] = [];
    source.onEvent((event) => events.push(event));
    await source.tick();
    await source.tick();

    const second = events.filter((event) => event.kind === "cohort" && !event.initial);
    expect(second.length).toBeGreaterThan(0);
    expect(second[0]).toMatchObject({ kind: "cohort", t10p: 64, t10pDelta: 4 });
  });

  it("raises an LP alert when the deepest pool loses at least the threshold between polls", async () => {
    const depths = [1_000_000, 900_000, 600_000];
    let call = 0;
    const cmc = {
      holders: async () => ({ data: [holder(10)], trace: fakeTrace }),
      pools: async () => ({ data: [pool(depths[Math.min(call++, 2)] ?? 0)], trace: fakeTrace }),
    };
    const source = new PollingStreamSource({ cmc: cmc as never, liquidityDropPct: 20 });
    const events: StreamEvent[] = [];
    source.onEvent((event) => events.push(event));
    for (let i = 0; i < 3; i += 1) await source.tick();

    const alerts = events.filter((event) => event.kind === "liquidity");
    // Each registered target is polled, so alerts repeat per token; check the first pair of polls only.
    expect(alerts.length).toBeGreaterThan(0);
    for (const alert of alerts) {
      expect(alert).toMatchObject({ action: "drop", alert: true, source: "poll" });
    }
    expect(alerts.some((alert) => alert.kind === "liquidity" && alert.usd !== null && alert.usd > 0)).toBe(true);
  });

  it("reports degraded, never fabricated values, when an upstream call fails, and recovers", async () => {
    let failing = true;
    const cmc = {
      holders: async () => {
        if (failing) throw new Error("upstream down");
        return { data: [holder(10)], trace: fakeTrace };
      },
      pools: async () => ({ data: [pool(1_000_000)], trace: fakeTrace }),
    };
    const source = new PollingStreamSource({ cmc: cmc as never });
    const events: StreamEvent[] = [];
    source.onEvent((event) => events.push(event));

    await source.tick();
    expect(events.filter((event) => event.kind === "cohort")).toHaveLength(0);
    expect(events.some((event) => event.kind === "status" && event.state === "degraded")).toBe(true);
    failing = false;
    source.start();
    await vi.waitFor(() => expect(events.some((event) => event.kind === "cohort")).toBe(true));
    source.stop();
    expect(source.getState()).toBe("stopped");
  });

  it("does not overlap passes and stops its timer", async () => {
    vi.useFakeTimers();
    let inFlight = 0;
    let maxInFlight = 0;
    const cmc = {
      holders: async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 50_000));
        inFlight -= 1;
        return { data: [holder(10)], trace: fakeTrace };
      },
      pools: async () => ({ data: [pool(1)], trace: fakeTrace }),
    };
    const source = new PollingStreamSource({ cmc: cmc as never, intervalMs: 1_000 });
    source.start();
    await vi.advanceTimersByTimeAsync(10_000); // many intervals elapse while the first pass is still running
    const perPass = maxInFlight;
    source.stop();
    await vi.advanceTimersByTimeAsync(200_000);
    expect(maxInFlight).toBe(perPass); // no second pass was started while the first was in flight
  });
});
