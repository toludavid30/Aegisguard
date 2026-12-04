import { z } from "zod";

/** Browser-side contract for `/api/stream`. Every frame is validated; anything malformed is dropped and counted. */
const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const base = { source: z.enum(["ws", "poll"]), ts: z.number() };

export const cohortSchema = z.object({
  kind: z.literal("cohort"),
  ...base,
  token: address,
  symbol: z.string(),
  t10p: z.number().optional(),
  t10pDelta: z.number().optional(),
  devp: z.number().optional(),
  devpDelta: z.number().optional(),
  initial: z.boolean(),
});

export const liquiditySchema = z.object({
  kind: z.literal("liquidity"),
  ...base,
  token: address,
  symbol: z.string(),
  action: z.enum(["add", "remove", "migrate", "drop"]),
  usd: z.number().nullable(),
  tx: z.string().optional(),
  alert: z.boolean(),
});

export const statusSchema = z.object({
  kind: z.literal("status"),
  ...base,
  state: z.enum(["connecting", "live", "reconnecting", "plan_restricted", "degraded", "stopped"]),
  detail: z.string().optional(),
});

export const streamEventSchema = z.discriminatedUnion("kind", [cohortSchema, liquiditySchema, statusSchema]);
export type StreamEvent = z.infer<typeof streamEventSchema>;
export type CohortStreamEvent = z.infer<typeof cohortSchema>;
export type LiquidityStreamEvent = z.infer<typeof liquiditySchema>;

export const helloSchema = z.object({
  transport: z.enum(["ws", "poll"]).optional(),
  state: z.string(),
  tokens: z.array(z.string()),
  recent: z.array(z.unknown()),
});
export type Hello = z.infer<typeof helloSchema>;

export interface EventSourceLike {
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void;
  onopen: ((event: Event) => void) | null;
  onerror: ((event: Event) => void) | null;
  close(): void;
}

export type ConnectionStatus = "connecting" | "live" | "reconnecting" | "closed";

export interface StreamClientOptions {
  url?: string;
  createSource?: (url: string) => EventSourceLike;
  onEvent(event: StreamEvent): void;
  onHello?(hello: Hello): void;
  onStatus(status: ConnectionStatus): void;
  onLag?(dropped: number): void;
  onInvalid?(): void;
  random?: () => number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

/** Full-jitter exponential backoff delay for the n-th retry (0-based). */
export function backoffDelay(attempt: number, random: number, baseMs = 1_000, maxMs = 30_000): number {
  return Math.floor(random * Math.min(maxMs, baseMs * 2 ** attempt));
}

export class StreamClient {
  private source: EventSourceLike | null = null;
  private attempt = 0;
  private timer: unknown = null;
  private closed = false;

  constructor(private readonly options: StreamClientOptions) {}

  start(): void {
    this.closed = false;
    this.connect();
  }

  close(): void {
    this.closed = true;
    const { clearTimer = (h) => clearTimeout(h as ReturnType<typeof setTimeout>) } = this.options;
    if (this.timer !== null) clearTimer(this.timer);
    this.timer = null;
    this.source?.close();
    this.source = null;
    this.options.onStatus("closed");
  }

  private connect(): void {
    const { url = "/api/stream", createSource = (u: string) => new EventSource(u) as unknown as EventSourceLike } = this.options;
    this.options.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    const source = createSource(url);
    this.source = source;

    source.onopen = () => {
      this.attempt = 0;
      this.options.onStatus("live");
    };
    source.onerror = () => {
      // An HTTP error (rate limit, capacity) leaves a native EventSource closed for good, so own the retry.
      source.close();
      if (this.source === source) this.source = null;
      if (!this.closed) this.scheduleReconnect();
    };
    source.addEventListener("hello", (event) => {
      const parsed = helloSchema.safeParse(this.json(event.data));
      if (parsed.success) this.options.onHello?.(parsed.data);
      else this.options.onInvalid?.();
    });
    for (const name of ["cohort", "liquidity", "status"] as const) {
      source.addEventListener(name, (event) => this.handle(event.data));
    }
    source.addEventListener("lag", (event) => {
      const parsed = z.object({ dropped: z.number() }).safeParse(this.json(event.data));
      if (parsed.success) this.options.onLag?.(parsed.data.dropped);
    });
  }

  private json(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  private handle(raw: string): void {
    const parsed = streamEventSchema.safeParse(this.json(raw));
    if (parsed.success) this.options.onEvent(parsed.data);
    else this.options.onInvalid?.();
  }

  private scheduleReconnect(): void {
    const { random = Math.random, baseDelayMs, maxDelayMs, setTimer = (fn, ms) => setTimeout(fn, ms) } = this.options;
    const delay = backoffDelay(this.attempt, random(), baseDelayMs, maxDelayMs);
    this.attempt += 1;
    this.options.onStatus("reconnecting");
    this.timer = setTimer(() => {
      this.timer = null;
      if (!this.closed) this.connect();
    }, delay);
  }
}
