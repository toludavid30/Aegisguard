import { describe, expect, it, vi } from "vitest";
import { backoffDelay, StreamClient, type ConnectionStatus, type EventSourceLike, type StreamEvent } from "./client";
import { INITIAL_STREAM, MAX_EVENTS, streamReducer } from "@/hooks/useStream";

const TOKEN = "0x4200000000000000000000000000000000000006";

class FakeSource implements EventSourceLike {
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(event: MessageEvent<string>) => void>>();
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data: typeof data === "string" ? data : JSON.stringify(data) } as MessageEvent<string>);
  }
}

function setup(random = () => 1) {
  const sources: FakeSource[] = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const events: StreamEvent[] = [];
  const statuses: ConnectionStatus[] = [];
  const spies = { hello: vi.fn(), lag: vi.fn(), invalid: vi.fn() };
  const client = new StreamClient({
    createSource: () => {
      const source = new FakeSource();
      sources.push(source);
      return source;
    },
    onEvent: (e) => events.push(e),
    onStatus: (s) => statuses.push(s),
    onHello: spies.hello,
    onLag: spies.lag,
    onInvalid: spies.invalid,
    random,
    setTimer: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimer: () => undefined,
  });
  return { client, sources, timers, events, statuses, spies };
}

const COHORT = { kind: "cohort", source: "poll", ts: 1, token: TOKEN, symbol: "WETH", t10p: 62.4, devp: 0, initial: true };

describe("StreamClient", () => {
  it("goes live on open and delivers validated events", () => {
    const t = setup();
    t.client.start();
    t.sources[0]?.onopen?.(new Event("open"));
    t.sources[0]?.emit("hello", { transport: "poll", state: "live", tokens: ["WETH"], recent: [] });
    t.sources[0]?.emit("cohort", COHORT);
    t.sources[0]?.emit("liquidity", { kind: "liquidity", source: "ws", ts: 2, token: TOKEN, symbol: "WETH", action: "remove", usd: 1000, alert: true });
    t.sources[0]?.emit("status", { kind: "status", source: "poll", ts: 3, state: "live" });
    expect(t.statuses).toEqual(["connecting", "live"]);
    expect(t.events.map((e) => e.kind)).toEqual(["cohort", "liquidity", "status"]);
    expect(t.spies.hello).toHaveBeenCalledWith(expect.objectContaining({ transport: "poll" }));
  });

  it("drops and counts malformed frames instead of throwing", () => {
    const t = setup();
    t.client.start();
    t.sources[0]?.emit("cohort", "{not json");
    t.sources[0]?.emit("cohort", { ...COHORT, token: "nope" });
    t.sources[0]?.emit("liquidity", { kind: "cohort" });
    t.sources[0]?.emit("hello", { nonsense: true });
    expect(t.events).toEqual([]);
    expect(t.spies.invalid).toHaveBeenCalledTimes(4);
  });

  it("reports lag frames", () => {
    const t = setup();
    t.client.start();
    t.sources[0]?.emit("lag", { dropped: 7 });
    expect(t.spies.lag).toHaveBeenCalledWith(7);
  });

  it("reconnects with exponential backoff and resets after a successful open", () => {
    const t = setup(() => 1);
    t.client.start();
    for (let i = 0; i < 3; i += 1) {
      t.sources.at(-1)?.onerror?.(new Event("error"));
      t.timers.at(-1)?.fn();
    }
    expect(t.timers.map((x) => x.ms)).toEqual([1000, 2000, 4000]);
    expect(t.sources).toHaveLength(4);
    expect(t.sources.slice(0, 3).every((s) => s.closed)).toBe(true);
    expect(t.statuses).toContain("reconnecting");
    t.sources.at(-1)?.onopen?.(new Event("open"));
    t.sources.at(-1)?.onerror?.(new Event("error"));
    expect(t.timers.at(-1)?.ms).toBe(1000);
  });

  it("stops everything on close and never reconnects afterwards", () => {
    const t = setup();
    t.client.start();
    t.sources[0]?.onerror?.(new Event("error"));
    t.client.close();
    t.timers[0]?.fn();
    expect(t.sources).toHaveLength(1);
    expect(t.statuses.at(-1)).toBe("closed");
  });
});

describe("backoffDelay", () => {
  it("is full-jitter, exponential and capped", () => {
    expect(backoffDelay(0, 1)).toBe(1000);
    expect(backoffDelay(3, 1)).toBe(8000);
    expect(backoffDelay(20, 1)).toBe(30000);
    expect(backoffDelay(5, 0.5)).toBe(15000);
    expect(backoffDelay(2, 0)).toBe(0);
  });
});

describe("streamReducer", () => {
  it("keeps the newest cohort reading per symbol and a capped, newest-first event list", () => {
    let state = INITIAL_STREAM;
    for (let i = 0; i < MAX_EVENTS + 10; i += 1) {
      state = streamReducer(state, { type: "event", event: { ...COHORT, ts: i, t10p: i } as StreamEvent });
    }
    expect(state.events).toHaveLength(MAX_EVENTS);
    expect(state.events[0]?.ts).toBe(MAX_EVENTS + 9);
    expect(state.cohort.WETH?.t10p).toBe(MAX_EVENTS + 9);
  });

  it("collects only alerting liquidity events and tallies lag and invalid frames", () => {
    let state = INITIAL_STREAM;
    const add = { kind: "liquidity", source: "ws", ts: 1, token: TOKEN, symbol: "WETH", action: "add", usd: 5, alert: false } as StreamEvent;
    const remove = { ...add, action: "remove", alert: true } as StreamEvent;
    state = streamReducer(state, { type: "event", event: add });
    state = streamReducer(state, { type: "event", event: remove });
    state = streamReducer(state, { type: "lag", dropped: 3 });
    state = streamReducer(state, { type: "invalid" });
    expect(state.alerts).toHaveLength(1);
    expect(state.events).toHaveLength(2);
    expect(state.lagged).toBe(3);
    expect(state.invalid).toBe(1);
  });

  it("reports the transport that is actually live, not the one the server hoped for", () => {
    let state = INITIAL_STREAM;
    expect(state.transport).toBeNull();
    const status = (source: "ws" | "poll", value: string) => ({ kind: "status", source, ts: 1, state: value }) as StreamEvent;
    state = streamReducer(state, { type: "event", event: status("ws", "plan_restricted") });
    expect(state.transport).toBeNull(); // a refused socket is not a live transport
    state = streamReducer(state, { type: "event", event: status("poll", "live") });
    expect(state.transport).toBe("poll");
    state = streamReducer(state, { type: "event", event: status("ws", "live") });
    expect(state.transport).toBe("ws");
    state = streamReducer(state, { type: "event", event: status("ws", "reconnecting") });
    expect(state.transport).toBe("ws"); // keeps the last live source until another reports live
  });
});
