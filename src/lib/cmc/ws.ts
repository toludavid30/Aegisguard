import "server-only";
import { getAddress, isAddress } from "viem";
import { z } from "zod";
import { logger } from "@/lib/logger";
import { TOKEN_REGISTRY, type RegistryToken } from "@/lib/registry/tokens";
import { CohortTracker, type StreamEvent, type StreamListener, type StreamSource, type StreamState } from "./stream-events";

/**
 * Singleton upstream connection to the CMC Pro WebSocket (rules.md §3.4). One socket uses 1 of the 10 Startup slots,
 * inside the budget of 2. Subscribes to `onchain@holders_metrics` and `onchain@liquidity_event` for the registry's
 * mainnet target tokens only, then relays normalized events to the SSE fan-out.
 *
 * The message shapes below come from CMC's WebSocket reference. They are DOC-DERIVED, not live-verified: this key's
 * plan answers every subscribe with error 1006, which this relay treats as `plan_restricted` (see README feedback log).
 */
export const CMC_STREAM_URL = "wss://pro-stream.coinmarketcap.com/v1";
/** CMC platform id for Base (from `/v1/dex/platform/list`). */
export const CMC_BASE_PLATFORM_ID = 199;
export const HOLDERS_CHANNEL = "onchain@holders_metrics";
export const LIQUIDITY_CHANNEL = "onchain@liquidity_event";
const CHANNELS = [HOLDERS_CHANNEL, LIQUIDITY_CHANNEL] as const;

const DEFAULT_PING_INTERVAL_MS = 10_000;
/** A silent socket is declared dead after this many ping intervals. */
const WATCHDOG_INTERVALS = 3;
const PLAN_ERROR_CODE = 1006;

const num = z.number().nullish();
const welcomeSchema = z.object({ type: z.literal("welcome"), ping_interval_ms: z.number().positive().optional() });
const ackSchema = z.object({ type: z.literal("ack"), code: z.number(), msg: z.string().optional(), duplicate: z.boolean().optional() });
const errorSchema = z.object({ type: z.literal("error"), code: z.number(), msg: z.string().optional() });
const dataEnvelopeSchema = z.object({
  type: z.literal("data"),
  channel: z.string(),
  params: z.record(z.string(), z.unknown()),
  data: z.record(z.string(), z.unknown()),
  ts: z.number().optional(),
});

const holdersPayloadSchema = z.object({
  a: z.string(),
  tp: z.enum(["tag_distribution", "holder_count", "top_share", "tag_pnl", "tag_balance"]),
  ts: z.number().optional(),
  devp: num,
  t10p: num,
});
const liquidityPayloadSchema = z.object({
  tp: z.enum(["add", "remove", "migrate"]),
  ts: z.number().optional(),
  t0a: z.string().optional(),
  t1a: z.string().optional(),
  vu: num,
  tx: z.string().optional(),
});

/** The slice of the WebSocket API the relay needs, so tests can drive it without a network. */
export interface StreamSocket {
  send(data: string): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}
export type SocketFactory = (url: string, headers: Record<string, string>) => StreamSocket;

/** Node 22+ ships a global WebSocket that accepts request headers; CMC authenticates with `X-CMC_PRO_API_KEY`. */
export const defaultSocketFactory: SocketFactory = (url, headers) => {
  const Ctor = WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => StreamSocket;
  return new Ctor(url, { headers });
};

export interface RelayOptions {
  apiKey: string;
  tokens?: readonly RegistryToken[];
  url?: string;
  socketFactory?: SocketFactory;
  /** Returns a number in [0, 1). Injectable so backoff is deterministic in tests. */
  random?: () => number;
  now?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Reconnect cadence once the plan has rejected the stream: rarely, and never in a tight loop. */
  planRestrictedDelayMs?: number;
}

export class CmcStreamRelay implements StreamSource {
  readonly transport = "ws" as const;
  private readonly tokens: ReadonlyMap<string, RegistryToken>;
  private readonly listeners = new Set<StreamListener>();
  private readonly tracker = new CohortTracker();
  private readonly subscribed = new Set<string>();
  private readonly url: string;
  private readonly socketFactory: SocketFactory;
  private readonly random: () => number;
  private readonly now: () => number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly planRestrictedDelayMs: number;

  private socket: StreamSocket | null = null;
  private state: StreamState = "stopped";
  private running = false;
  private attempt = 0;
  private planRestricted = false;
  private pingIntervalMs = DEFAULT_PING_INTERVAL_MS;
  private lastMessageAt = 0;
  private nextId = 1;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private heartbeatTimer: ReturnType<typeof setInterval> | undefined;
  /** Counters for the log line: CMC bills 0.025 credits per message received. */
  messagesReceived = 0;
  messagesRejected = 0;

  constructor(private readonly options: RelayOptions) {
    const targets = (options.tokens ?? TOKEN_REGISTRY).filter((token) => token.role === "target");
    this.tokens = new Map(targets.map((token) => [token.mainnetAddress.toLowerCase(), token]));
    this.url = options.url ?? CMC_STREAM_URL;
    this.socketFactory = options.socketFactory ?? defaultSocketFactory;
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
    this.baseDelayMs = options.baseDelayMs ?? 1_000;
    this.maxDelayMs = options.maxDelayMs ?? 30_000;
    this.planRestrictedDelayMs = options.planRestrictedDelayMs ?? 5 * 60_000;
  }

  getState(): StreamState {
    return this.state;
  }

  onEvent(listener: StreamListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.connect();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.reconnectTimer);
    clearInterval(this.heartbeatTimer);
    this.reconnectTimer = undefined;
    this.heartbeatTimer = undefined;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      socket.close(1000);
    }
    this.subscribed.clear();
    this.setState("stopped");
  }

  /** Full-jitter exponential backoff: random in [0, min(max, base * 2^attempt)). Exposed for tests. */
  backoffDelay(attempt: number): number {
    const ceiling = Math.min(this.maxDelayMs, this.baseDelayMs * 2 ** attempt);
    return Math.floor(this.random() * ceiling);
  }

  private connect(): void {
    if (!this.running) return;
    this.setState(this.attempt === 0 ? "connecting" : "reconnecting");
    this.subscribed.clear();
    let socket: StreamSocket;
    try {
      socket = this.socketFactory(this.url, { "X-CMC_PRO_API_KEY": this.options.apiKey });
    } catch (error) {
      logger.warn("cmc stream: could not open socket", { error: error instanceof Error ? error.name : "unknown" });
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    this.lastMessageAt = this.now();
    socket.onopen = () => this.handleOpen(socket);
    socket.onmessage = (event) => this.handleMessage(event.data);
    socket.onerror = () => undefined; // `onclose` always follows and drives the reconnect
    socket.onclose = () => this.handleClose(socket);
  }

  private handleOpen(socket: StreamSocket): void {
    if (socket !== this.socket) return;
    this.lastMessageAt = this.now();
    this.subscribeAll();
    this.startHeartbeat();
  }

  /** Sends one subscribe per channel with every registry token. Pairs already sent on this connection are skipped. */
  private subscribeAll(): void {
    for (const channel of CHANNELS) {
      const fresh = [...this.tokens.keys()].filter((address) => !this.subscribed.has(`${channel}|${address}`));
      if (fresh.length === 0) continue;
      this.send({ id: this.nextId++, method: "subscribe", channel, params: { platform_id: CMC_BASE_PLATFORM_ID, address: fresh } });
      for (const address of fresh) this.subscribed.add(`${channel}|${address}`);
    }
  }

  private startHeartbeat(): void {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.now() - this.lastMessageAt > this.pingIntervalMs * WATCHDOG_INTERVALS) {
        logger.warn("cmc stream: silent socket, reconnecting");
        this.socket?.close(4000);
        return;
      }
      this.send({ id: this.nextId++, method: "ping" });
    }, this.pingIntervalMs);
  }

  private send(message: Record<string, unknown>): void {
    try {
      this.socket?.send(JSON.stringify(message));
    } catch {
      // A failed send means the socket is dying; `onclose` handles recovery.
    }
  }

  private handleClose(socket: StreamSocket): void {
    if (socket !== this.socket) return;
    this.socket = null;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = undefined;
    if (!this.running) return;
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (!this.running) return;
    const delay = this.planRestricted
      ? Math.floor(this.planRestrictedDelayMs * (0.5 + this.random() / 2))
      : this.backoffDelay(this.attempt);
    this.attempt += 1;
    this.setState(this.planRestricted ? "plan_restricted" : "reconnecting", `retrying in ${Math.round(delay / 1000)}s`);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private handleMessage(raw: unknown): void {
    this.lastMessageAt = this.now();
    this.messagesReceived += 1;
    let json: unknown;
    try {
      json = JSON.parse(String(raw));
    } catch {
      this.reject("not JSON");
      return;
    }
    const type = (json as { type?: unknown } | null)?.type;
    if (type === "welcome") return this.onWelcome(json);
    if (type === "ack") return this.onAck(json);
    if (type === "error") return this.onError(json);
    if (type === "pong") return;
    if (type === "data") return this.onData(json);
    this.reject("unknown message type");
  }

  private onWelcome(json: unknown): void {
    const parsed = welcomeSchema.safeParse(json);
    if (!parsed.success) return this.reject("bad welcome");
    if (parsed.data.ping_interval_ms && parsed.data.ping_interval_ms !== this.pingIntervalMs) {
      this.pingIntervalMs = parsed.data.ping_interval_ms;
      if (this.heartbeatTimer) this.startHeartbeat();
    }
  }

  private onAck(json: unknown): void {
    const parsed = ackSchema.safeParse(json);
    if (!parsed.success) return this.reject("bad ack");
    if (parsed.data.code === 0) {
      this.attempt = 0; // a healthy connection resets the backoff
      this.planRestricted = false;
      this.setState("live");
    } else {
      logger.warn("cmc stream: subscribe rejected", { code: parsed.data.code });
    }
  }

  private onError(json: unknown): void {
    const parsed = errorSchema.safeParse(json);
    if (!parsed.success) return this.reject("bad error");
    if (parsed.data.code === PLAN_ERROR_CODE) {
      this.planRestricted = true;
      logger.warn("cmc stream: plan does not include the WebSocket stream", { code: PLAN_ERROR_CODE });
      this.setState("plan_restricted", "API key plan does not support the stream");
      return;
    }
    logger.warn("cmc stream: upstream error", { code: parsed.data.code });
  }

  private onData(json: unknown): void {
    const envelope = dataEnvelopeSchema.safeParse(json);
    if (!envelope.success) return this.reject("bad data envelope");
    const { channel, params, data } = envelope.data;
    const address = typeof params.address === "string" ? params.address : undefined;
    if (channel === HOLDERS_CHANNEL) this.onHolders(data, address);
    else if (channel === LIQUIDITY_CHANNEL) this.onLiquidity(data, address);
    else this.reject("unsubscribed channel");
  }

  private tokenFor(...candidates: Array<string | undefined>): RegistryToken | undefined {
    for (const candidate of candidates) {
      if (candidate && isAddress(candidate, { strict: false })) {
        const token = this.tokens.get(getAddress(candidate).toLowerCase());
        if (token) return token;
      }
    }
    return undefined;
  }

  private onHolders(data: Record<string, unknown>, paramAddress: string | undefined): void {
    const parsed = holdersPayloadSchema.safeParse(data);
    if (!parsed.success) return this.reject("bad holders payload");
    const token = this.tokenFor(parsed.data.a, paramAddress);
    if (!token) return this.reject("holders for an unregistered token");
    // Only two metrics matter to the Radar: top-10 share and dev share. Other `tp` kinds are valid but ignored.
    const reading =
      parsed.data.tp === "top_share" && parsed.data.t10p != null
        ? { t10p: parsed.data.t10p }
        : parsed.data.tp === "tag_distribution" && parsed.data.devp != null
          ? { devp: parsed.data.devp }
          : null;
    if (!reading) return;
    const change = this.tracker.observe(token.mainnetAddress, reading);
    if (!change) return;
    this.emit({
      kind: "cohort",
      source: "ws",
      ts: parsed.data.ts ?? this.now(),
      token: token.mainnetAddress,
      symbol: token.symbol,
      ...change,
    });
  }

  private onLiquidity(data: Record<string, unknown>, paramAddress: string | undefined): void {
    const parsed = liquidityPayloadSchema.safeParse(data);
    if (!parsed.success) return this.reject("bad liquidity payload");
    const token = this.tokenFor(paramAddress, parsed.data.t0a, parsed.data.t1a);
    if (!token) return this.reject("liquidity for an unregistered token");
    this.emit({
      kind: "liquidity",
      source: "ws",
      ts: parsed.data.ts ?? this.now(),
      token: token.mainnetAddress,
      symbol: token.symbol,
      action: parsed.data.tp,
      usd: parsed.data.vu ?? null,
      ...(parsed.data.tx ? { tx: parsed.data.tx } : {}),
      // Removing or migrating liquidity can strand holders, so both raise the alert.
      alert: parsed.data.tp !== "add",
    });
  }

  private reject(reason: string): void {
    this.messagesRejected += 1;
    logger.debug("cmc stream: dropped a message", { reason });
  }

  private setState(state: StreamState, detail?: string): void {
    if (this.state === state && detail === undefined) return;
    this.state = state;
    this.emit({ kind: "status", source: "ws", ts: this.now(), state, ...(detail ? { detail } : {}) });
  }

  private emit(event: StreamEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.warn("cmc stream: listener threw", { error: error instanceof Error ? error.name : "unknown" });
      }
    }
  }
}
