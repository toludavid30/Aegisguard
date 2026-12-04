import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOKEN_REGISTRY } from "@/lib/registry/tokens";
import type { StreamEvent } from "./stream-events";
import { CMC_BASE_PLATFORM_ID, CmcStreamRelay, HOLDERS_CHANNEL, LIQUIDITY_CHANNEL, type StreamSocket } from "./ws";

class FakeSocket implements StreamSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code?: number }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  sent: Array<Record<string, unknown>> = [];
  closedWith: number | undefined;
  constructor(readonly url: string, readonly headers: Record<string, string>) {}
  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }
  close(code?: number): void {
    this.closedWith = code;
    this.onclose?.({ code });
  }
  open(): void {
    this.onopen?.();
  }
  push(message: unknown): void {
    this.onmessage?.({ data: typeof message === "string" ? message : JSON.stringify(message) });
  }
}

const targets = TOKEN_REGISTRY.filter((t) => t.role === "target");
const weth = targets.find((t) => t.symbol === "WETH");
const koodog = targets.find((t) => t.symbol === "KOODOG");
if (!weth || !koodog) throw new Error("registry presets missing");

let sockets: FakeSocket[];
let relay: CmcStreamRelay;
let events: StreamEvent[];

function make(options: Partial<ConstructorParameters<typeof CmcStreamRelay>[0]> = {}): void {
  sockets = [];
  events = [];
  relay = new CmcStreamRelay({
    apiKey: "stream-test-key",
    random: () => 0.999,
    socketFactory: (url, headers) => {
      const socket = new FakeSocket(url, headers);
      sockets.push(socket);
      return socket;
    },
    ...options,
  });
  relay.onEvent((event) => events.push(event));
}

const holdersMessage = (address: string, payload: Record<string, unknown>) => ({
  type: "data",
  channel: HOLDERS_CHANNEL,
  params: { platform_id: CMC_BASE_PLATFORM_ID, address },
  data: { pid: CMC_BASE_PLATFORM_ID, a: address, ts: 1_780_000_000_000, ...payload },
  ts: 1_780_000_000_100,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  relay.stop();
  vi.useRealTimers();
});

describe("CmcStreamRelay subscriptions", () => {
  it("authenticates with the key header and subscribes to both channels for registry targets only", () => {
    make();
    relay.start();
    sockets[0]?.open();

    expect(sockets[0]?.url).toBe("wss://pro-stream.coinmarketcap.com/v1");
    expect(sockets[0]?.headers).toEqual({ "X-CMC_PRO_API_KEY": "stream-test-key" });
    const subscribes = sockets[0]?.sent.filter((m) => m.method === "subscribe") ?? [];
    expect(subscribes.map((m) => m.channel)).toEqual([HOLDERS_CHANNEL, LIQUIDITY_CHANNEL]);
    for (const message of subscribes) {
      const params = message.params as { platform_id: number; address: string[] };
      expect(params.platform_id).toBe(199);
      expect(params.address.sort()).toEqual(targets.map((t) => t.mainnetAddress.toLowerCase()).sort());
      expect(params.address).not.toContain(TOKEN_REGISTRY.find((t) => t.role === "input")?.mainnetAddress.toLowerCase());
    }
  });

  it("opens one socket however many times it is started and never duplicates a subscription", () => {
    make();
    relay.start();
    relay.start();
    sockets[0]?.open();
    sockets[0]?.open();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.sent.filter((m) => m.method === "subscribe")).toHaveLength(2);
  });

  it("resubscribes after a reconnect", () => {
    make();
    relay.start();
    sockets[0]?.open();
    sockets[0]?.close(1006);
    vi.advanceTimersByTime(30_000);
    sockets[1]?.open();
    expect(sockets).toHaveLength(2);
    expect(sockets[1]?.sent.filter((m) => m.method === "subscribe")).toHaveLength(2);
  });
});

describe("CmcStreamRelay events", () => {
  it("emits cohort events with deltas from top_share and tag_distribution pushes", () => {
    make();
    relay.start();
    sockets[0]?.open();
    sockets[0]?.push({ type: "ack", id: 1, code: 0, msg: "ok" });
    const address = weth.mainnetAddress.toLowerCase();

    sockets[0]?.push(holdersMessage(address, { tp: "top_share", t10p: 61.5 }));
    sockets[0]?.push(holdersMessage(address, { tp: "top_share", t10p: 63 }));
    sockets[0]?.push(holdersMessage(address, { tp: "tag_distribution", devp: 12 }));
    sockets[0]?.push(holdersMessage(address, { tp: "tag_distribution", devp: 10 }));
    sockets[0]?.push(holdersMessage(address, { tp: "top_share", t10p: 63 })); // unchanged: no event

    const cohort = events.filter((e) => e.kind === "cohort");
    expect(cohort).toHaveLength(4);
    expect(cohort[0]).toMatchObject({ symbol: "WETH", t10p: 61.5, initial: true });
    expect(cohort[1]).toMatchObject({ t10p: 63, t10pDelta: 1.5, initial: false, source: "ws" });
    expect(cohort[2]).toMatchObject({ devp: 12, initial: false });
    expect(cohort[3]).toMatchObject({ devp: 10, devpDelta: -2 });
  });

  it("raises an alert for liquidity removal and migration, not for additions", () => {
    make();
    relay.start();
    sockets[0]?.open();
    const push = (tp: string) =>
      sockets[0]?.push({
        type: "data",
        channel: LIQUIDITY_CHANNEL,
        params: { platform_id: 199, address: koodog.mainnetAddress.toLowerCase() },
        data: { pid: 199, ts: 1_780_000_000_000, tp, t0a: koodog.mainnetAddress, vu: 1234.5, tx: "0xabc" },
        ts: 1,
      });
    push("add");
    push("remove");
    push("migrate");

    const liquidity = events.filter((e) => e.kind === "liquidity");
    expect(liquidity.map((e) => (e.kind === "liquidity" ? [e.action, e.alert] : []))).toEqual([
      ["add", false],
      ["remove", true],
      ["migrate", true],
    ]);
    expect(liquidity[1]).toMatchObject({ symbol: "KOODOG", usd: 1234.5, tx: "0xabc" });
  });

  it("drops malformed, unknown and unregistered messages without throwing", () => {
    make();
    relay.start();
    sockets[0]?.open();
    const other = "0x2222222222222222222222222222222222222222";
    for (const bad of [
      "not json",
      { type: "mystery" },
      { type: "data", channel: HOLDERS_CHANNEL },
      holdersMessage(weth.mainnetAddress.toLowerCase(), { tp: "top_share", t10p: "sixty" }),
      holdersMessage(other, { tp: "top_share", t10p: 5 }),
      { type: "data", channel: "market@crypto_latest_price", params: {}, data: {}, ts: 1 },
    ]) {
      expect(() => sockets[0]?.push(bad)).not.toThrow();
    }
    expect(events.filter((e) => e.kind === "cohort")).toHaveLength(0);
    expect(relay.messagesRejected).toBe(6);
  });

  it("ignores holder metrics it does not chart (holder_count, tag_pnl)", () => {
    make();
    relay.start();
    sockets[0]?.open();
    sockets[0]?.push(holdersMessage(weth.mainnetAddress.toLowerCase(), { tp: "holder_count" }));
    expect(events.filter((e) => e.kind === "cohort")).toHaveLength(0);
    expect(relay.messagesRejected).toBe(0);
  });
});

describe("CmcStreamRelay connection management", () => {
  it("backs off exponentially with full jitter and caps at the maximum", () => {
    make({ random: () => 0.999, baseDelayMs: 1_000, maxDelayMs: 30_000 });
    expect([0, 1, 2, 3, 4, 5, 6, 10].map((n) => relay.backoffDelay(n))).toEqual([999, 1998, 3996, 7992, 15984, 29970, 29970, 29970]);
    make({ random: () => 0 });
    expect(relay.backoffDelay(5)).toBe(0);
    make({ random: () => 0.5 });
    expect(relay.backoffDelay(2)).toBe(2_000);
  });

  it("reconnects after a drop, backs off further on repeated failures, and resets once an ack arrives", () => {
    make({ random: () => 0.999, baseDelayMs: 1_000, maxDelayMs: 30_000 });
    relay.start();
    sockets[0]?.close(1006);
    expect(relay.getState()).toBe("reconnecting");
    vi.advanceTimersByTime(998);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(2);
    expect(sockets).toHaveLength(2);

    sockets[1]?.close(1006); // second failure: ceiling doubles
    vi.advanceTimersByTime(1_997);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(3);
    expect(sockets).toHaveLength(3);

    sockets[2]?.open();
    sockets[2]?.push({ type: "ack", id: 1, code: 0, msg: "ok" });
    expect(relay.getState()).toBe("live");
    sockets[2]?.close(1006);
    vi.advanceTimersByTime(1_000); // back to the first-attempt ceiling
    expect(sockets).toHaveLength(4);
  });

  it("pings at the interval from the welcome message and reconnects a silent socket", () => {
    let clock = 0;
    make({ now: () => clock });
    relay.start();
    sockets[0]?.open();
    sockets[0]?.push({ type: "welcome", ping_interval_ms: 5_000 });

    clock = 5_000;
    vi.advanceTimersByTime(5_000);
    expect(sockets[0]?.sent.some((m) => m.method === "ping")).toBe(true);

    clock = 25_000; // silent for 20s with a 5s interval: past the 3-interval watchdog
    vi.advanceTimersByTime(5_000);
    expect(sockets[0]?.closedWith).toBe(4000);
    vi.advanceTimersByTime(30_000);
    expect(sockets.length).toBeGreaterThan(1);
  });

  it("treats error 1006 as plan_restricted and retries rarely instead of in a loop", () => {
    make({ random: () => 0, planRestrictedDelayMs: 300_000 });
    relay.start();
    sockets[0]?.open();
    sockets[0]?.push({ type: "error", code: 1006, msg: "Your API Key subscription plan doesn't support this endpoint." });
    sockets[0]?.close(1002);

    expect(relay.getState()).toBe("plan_restricted");
    expect(events.some((e) => e.kind === "status" && e.state === "plan_restricted")).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1); // 5 minute cadence, half-jittered at least 2.5 minutes
    vi.advanceTimersByTime(250_000);
    expect(sockets).toHaveLength(2);
  });

  it("stop() closes the socket, cancels timers and does not reconnect", () => {
    make();
    relay.start();
    sockets[0]?.open();
    relay.stop();
    expect(sockets[0]?.closedWith).toBe(1000);
    vi.advanceTimersByTime(600_000);
    expect(sockets).toHaveLength(1);
    expect(relay.getState()).toBe("stopped");
  });

  it("survives the socket factory throwing and schedules a retry", () => {
    let attempts = 0;
    make({
      socketFactory: () => {
        attempts += 1;
        throw new Error("boom");
      },
    });
    relay.start();
    vi.advanceTimersByTime(60_000);
    expect(attempts).toBeGreaterThan(1);
  });
});
