import { afterEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent, StreamListener, StreamSource, StreamState } from "@/lib/cmc/stream-events";
import { fixtureDeps } from "@/test/api-deps";
import { createSseStream, formatSse, handleStream, MAX_STREAM_CLIENTS, StreamHub } from "./stream";

class FakeSource implements StreamSource {
  starts = 0;
  stops = 0;
  state: StreamState = "stopped";
  private readonly listeners = new Set<StreamListener>();
  constructor(readonly transport: "ws" | "poll") {}
  start(): void {
    this.starts += 1;
  }
  stop(): void {
    this.stops += 1;
  }
  getState(): StreamState {
    return this.state;
  }
  onEvent(listener: StreamListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  emit(event: StreamEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}

const status = (state: StreamState, source: "ws" | "poll" = "ws"): StreamEvent => ({ kind: "status", source, ts: 1, state });
const cohort = (t10p: number): StreamEvent => ({
  kind: "cohort",
  source: "ws",
  ts: 1,
  token: `0x${"1".repeat(40)}`,
  symbol: "WETH",
  t10p,
  initial: true,
});

async function readAvailable(reader: ReadableStreamDefaultReader<Uint8Array>, count: number): Promise<string> {
  const decoder = new TextDecoder();
  let out = "";
  for (let i = 0; i < count; i += 1) {
    const { value, done } = await reader.read();
    if (done) break;
    out += decoder.decode(value);
  }
  return out;
}

afterEach(() => vi.useRealTimers());

describe("StreamHub", () => {
  it("starts the upstream with the first client and stops it with the last", () => {
    const primary = new FakeSource("ws");
    const hub = new StreamHub({ primary, fallback: new FakeSource("poll") });
    const first = hub.subscribe(() => undefined);
    const second = hub.subscribe(() => undefined);
    expect(primary.starts).toBe(1);

    first();
    expect(primary.stops).toBe(0);
    second();
    second(); // idempotent
    expect(primary.stops).toBe(1);
    expect(hub.clientCount).toBe(0);
  });

  it("fans one upstream event out to every client and keeps a bounded replay buffer", () => {
    const primary = new FakeSource("ws");
    const hub = new StreamHub({ primary, fallback: null });
    const a: StreamEvent[] = [];
    const b: StreamEvent[] = [];
    hub.subscribe((event) => a.push(event));
    hub.subscribe((event) => b.push(event));
    for (let i = 0; i < 25; i += 1) primary.emit(cohort(i));
    primary.emit(status("live"));

    expect(a).toHaveLength(26);
    expect(b).toEqual(a);
    expect(hub.snapshot().recent).toHaveLength(20); // status events are not replayed
  });

  it("falls back to polling when the plan rejects the stream, and hands back when the socket is live", () => {
    const primary = new FakeSource("ws");
    const fallback = new FakeSource("poll");
    const hub = new StreamHub({ primary, fallback });
    hub.subscribe(() => undefined);

    primary.emit(status("plan_restricted"));
    expect(fallback.starts).toBe(1);
    expect(hub.snapshot().transport).toBe("poll");

    primary.emit(status("live"));
    expect(fallback.stops).toBe(1);
    expect(hub.snapshot().transport).toBe("ws");
  });

  it("falls back after repeated failed reconnects, not after the first", () => {
    const primary = new FakeSource("ws");
    const fallback = new FakeSource("poll");
    const hub = new StreamHub({ primary, fallback });
    hub.subscribe(() => undefined);
    primary.emit(status("reconnecting"));
    primary.emit(status("reconnecting"));
    expect(fallback.starts).toBe(0);
    primary.emit(status("reconnecting"));
    expect(fallback.starts).toBe(1);
  });

  it("polls only when no socket can be held (serverless)", () => {
    const fallback = new FakeSource("poll");
    const hub = new StreamHub({ primary: null, fallback });
    const off = hub.subscribe(() => undefined);
    expect(fallback.starts).toBe(1);
    off();
    expect(fallback.stops).toBe(1);
  });
});

describe("SSE stream", () => {
  it("formats frames with an id, event name and one JSON line", () => {
    expect(formatSse("cohort", { a: 1 }, 7)).toBe('id: 7\nevent: cohort\ndata: {"a":1}\n\n');
    expect(formatSse("hello", { multi: "line\nbreak" })).toBe('event: hello\ndata: {"multi":"line\\nbreak"}\n\n');
  });

  it("sends retry and hello first, then live events, and unsubscribes when the client disconnects", async () => {
    const primary = new FakeSource("ws");
    const hub = new StreamHub({ primary, fallback: null });
    const abort = new AbortController();
    const reader = createSseStream(hub, { signal: abort.signal }).getReader();

    const head = await readAvailable(reader, 2);
    expect(head).toContain("retry: 3000");
    expect(head).toContain("event: hello");
    expect(JSON.parse(/event: hello\ndata: (.+)\n/.exec(head)?.[1] ?? "{}")).toMatchObject({ tokens: expect.arrayContaining(["WETH", "KOODOG"]) });

    primary.emit(cohort(61.5));
    const frame = await readAvailable(reader, 1);
    expect(frame).toContain("id: 1\nevent: cohort");
    expect(frame).toContain('"t10p":61.5');

    expect(hub.clientCount).toBe(1);
    abort.abort();
    expect(hub.clientCount).toBe(0);
    expect(primary.stops).toBe(1);
  });

  it("drops events for a slow client instead of buffering without bound, then reports the lag", async () => {
    const primary = new FakeSource("ws");
    const hub = new StreamHub({ primary, fallback: null });
    const abort = new AbortController();
    const reader = createSseStream(hub, { signal: abort.signal, queueSize: 4 }).getReader();

    for (let i = 0; i < 50; i += 1) primary.emit(cohort(i)); // the client reads nothing
    let text = await readAvailable(reader, 4);
    expect(text.match(/event: cohort/g)?.length ?? 0).toBeLessThan(5); // bounded by the queue
    primary.emit(cohort(99));
    text = await readAvailable(reader, 2);
    expect(text).toContain("event: lag");
    expect(text).toMatch(/"dropped":\d+/);
    abort.abort();
  });

  it("sends keep-alive comments so idle proxies keep the connection open", async () => {
    vi.useFakeTimers();
    const hub = new StreamHub({ primary: new FakeSource("ws"), fallback: null });
    const abort = new AbortController();
    const reader = createSseStream(hub, { signal: abort.signal, keepAliveMs: 1_000 }).getReader();
    await readAvailable(reader, 2);
    vi.advanceTimersByTime(1_000);
    expect(await readAvailable(reader, 1)).toBe(": keep-alive\n\n");
    abort.abort();
  });

  it("releases everything when the client cancels the body", async () => {
    const primary = new FakeSource("ws");
    const hub = new StreamHub({ primary, fallback: null });
    const reader = createSseStream(hub, { signal: new AbortController().signal }).getReader();
    await readAvailable(reader, 2);
    await reader.cancel();
    expect(hub.clientCount).toBe(0);
    expect(primary.stops).toBe(1);
  });
});

describe("GET /api/stream", () => {
  it("returns an event-stream response with no-store headers", async () => {
    const hub = new StreamHub({ primary: new FakeSource("ws"), fallback: null });
    const abort = new AbortController();
    const response = await handleStream(new Request("http://localhost/api/stream", { signal: abort.signal }), fixtureDeps(), hub);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    expect(response.headers.get("cache-control")).toContain("no-store");
    abort.abort();
    await response.body?.cancel();
  });

  it("rate limits connections per IP and caps total clients", async () => {
    const hub = new StreamHub({ primary: new FakeSource("ws"), fallback: null });
    const limited = await handleStream(
      new Request("http://localhost/api/stream"),
      fixtureDeps({ rateLimit: async () => ({ allowed: false, remaining: 0, resetSec: 9 }) }),
      hub,
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("9");

    for (let i = 0; i < MAX_STREAM_CLIENTS; i += 1) hub.subscribe(() => undefined);
    const full = await handleStream(new Request("http://localhost/api/stream"), fixtureDeps(), hub);
    expect(full.status).toBe(429);
  });
});
