import "server-only";
import type { StreamEvent, StreamListener, StreamSource } from "@/lib/cmc/stream-events";
import { ApiError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { TOKEN_REGISTRY } from "@/lib/registry/tokens";
import type { ApiDeps } from "./deps";
import { clientIp, errorResponse, enforceLimits } from "./http";

export const STREAM_ROUTE_LIMIT = { limit: 120, windowSec: 60 } as const;
export const STREAM_RATE_LIMIT = { limit: 10, windowSec: 60 } as const;
export const MAX_STREAM_CLIENTS = 200;
const RECENT_EVENTS = 20;
const CLIENT_QUEUE = 64;
const KEEP_ALIVE_MS = 15_000;
/** Primary reconnect attempts without ever going live before the polling fallback takes over. */
const FALLBACK_AFTER_RECONNECTS = 3;

export interface HubOptions {
  /** The WebSocket relay. Null when the host cannot hold a long-lived socket. */
  primary: StreamSource | null;
  /** Cached REST polling behind the same contract. Null only when the mode is forced to `ws`. */
  fallback: StreamSource | null;
  now?: () => number;
}

export interface HubSnapshot {
  transport: "ws" | "poll" | "none";
  state: string;
  clients: number;
  recent: StreamEvent[];
}

/**
 * Fans one upstream (the WebSocket relay, or the polling fallback) out to every SSE client. The upstream starts with
 * the first client and stops with the last, so an idle server holds no socket and polls nothing. Nothing here opens
 * a socket per request: each browser gets a queue, never its own CMC connection.
 */
export class StreamHub {
  private readonly clients = new Set<StreamListener>();
  private readonly recent: StreamEvent[] = [];
  private readonly detach: Array<() => void> = [];
  private fallbackActive = false;
  private reconnects = 0;
  private running = false;

  constructor(private readonly options: HubOptions) {}

  get clientCount(): number {
    return this.clients.size;
  }

  snapshot(): HubSnapshot {
    const active = this.fallbackActive || !this.options.primary ? this.options.fallback : this.options.primary;
    return {
      transport: active?.transport ?? "none",
      state: this.running ? (active?.getState() ?? "stopped") : "starting",
      clients: this.clients.size,
      recent: [...this.recent],
    };
  }

  /** Registers a client. Returns its unsubscribe function, which is idempotent. */
  subscribe(listener: StreamListener): () => void {
    this.clients.add(listener);
    if (!this.running) this.startUpstream();
    return () => {
      if (!this.clients.delete(listener)) return;
      if (this.clients.size === 0) this.stopUpstream();
    };
  }

  private startUpstream(): void {
    this.running = true;
    const { primary, fallback } = this.options;
    if (primary) {
      this.detach.push(primary.onEvent((event) => this.onPrimaryEvent(event)));
      primary.start();
    } else if (fallback) {
      this.startFallback();
    }
  }

  private stopUpstream(): void {
    this.running = false;
    this.fallbackActive = false;
    this.reconnects = 0;
    for (const off of this.detach.splice(0)) off();
    this.options.primary?.stop();
    this.options.fallback?.stop();
  }

  private startFallback(): void {
    const { fallback } = this.options;
    if (!fallback || this.fallbackActive) return;
    this.fallbackActive = true;
    logger.info("stream: polling fallback active");
    this.detach.push(fallback.onEvent((event) => this.publish(event)));
    fallback.start();
  }

  private onPrimaryEvent(event: StreamEvent): void {
    if (event.kind === "status") {
      if (event.state === "live") {
        this.reconnects = 0;
        if (this.fallbackActive) {
          this.fallbackActive = false;
          this.options.fallback?.stop();
        }
      } else if (event.state === "plan_restricted") {
        this.startFallback();
      } else if (event.state === "reconnecting" && ++this.reconnects >= FALLBACK_AFTER_RECONNECTS) {
        this.startFallback();
      }
    }
    this.publish(event);
  }

  private publish(event: StreamEvent): void {
    if (event.kind !== "status") {
      this.recent.push(event);
      if (this.recent.length > RECENT_EVENTS) this.recent.shift();
    }
    for (const client of this.clients) client(event);
  }
}

const encoder = new TextEncoder();

/** One SSE frame. `data` is a single JSON line, so no escaping of newlines is needed. */
export function formatSse(name: string, data: unknown, id?: number): string {
  return `${id !== undefined ? `id: ${id}\n` : ""}event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

export interface SseOptions {
  signal: AbortSignal;
  keepAliveMs?: number;
  queueSize?: number;
}

/**
 * Builds the SSE response body for one client. Backpressure: the stream has a bounded queue, and when a slow client
 * lets it fill the newest events are dropped and counted; the client is told with a `lag` event as soon as it
 * catches up. Cleanup runs on client disconnect (abort), stream cancel and server-side close.
 */
export function createSseStream(hub: StreamHub, options: SseOptions): ReadableStream<Uint8Array> {
  let unsubscribe: (() => void) | undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  let controllerRef: ReadableStreamDefaultController<Uint8Array> | undefined;
  let dropped = 0;
  let nextId = 1;
  let closed = false;

  const cleanup = (): void => {
    if (closed) return;
    closed = true;
    unsubscribe?.();
    clearInterval(keepAlive);
    try {
      controllerRef?.close();
    } catch {
      // already closed by the runtime
    }
  };

  const write = (frame: string): void => {
    const controller = controllerRef;
    if (closed || !controller) return;
    if (controller.desiredSize !== null && controller.desiredSize <= 0) {
      dropped += 1;
      return;
    }
    if (dropped > 0) {
      const lag = formatSse("lag", { dropped });
      dropped = 0;
      controller.enqueue(encoder.encode(lag));
    }
    controller.enqueue(encoder.encode(frame));
  };

  return new ReadableStream<Uint8Array>(
    {
      start(controller) {
        controllerRef = controller;
        const snapshot = hub.snapshot();
        controller.enqueue(encoder.encode(`retry: 3000\n\n`));
        controller.enqueue(
          encoder.encode(
            formatSse("hello", {
              transport: snapshot.transport,
              state: snapshot.state,
              tokens: TOKEN_REGISTRY.filter((t) => t.role === "target").map((t) => t.symbol),
              recent: snapshot.recent,
            }),
          ),
        );
        unsubscribe = hub.subscribe((event) => write(formatSse(event.kind, event, nextId++)));
        keepAlive = setInterval(() => write(`: keep-alive\n\n`), options.keepAliveMs ?? KEEP_ALIVE_MS);
        if (options.signal.aborted) cleanup();
        else options.signal.addEventListener("abort", cleanup, { once: true });
      },
      cancel: cleanup,
    },
    new CountQueuingStrategy({ highWaterMark: options.queueSize ?? CLIENT_QUEUE }),
  );
}

/** GET /api/stream. Server-Sent Events: `hello`, then `cohort`, `liquidity` and `status` events. */
export async function handleStream(request: Request, deps: Pick<ApiDeps, "rateLimit">, hub: StreamHub): Promise<Response> {
  try {
    await enforceLimits(deps.rateLimit, "stream", clientIp(request), STREAM_RATE_LIMIT, STREAM_ROUTE_LIMIT);
    if (hub.clientCount >= MAX_STREAM_CLIENTS) throw new ApiError("RATE_LIMITED", "Stream is at capacity", { retryAfterSec: 5 });
    return new Response(createSseStream(hub, { signal: request.signal }), {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-store, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (error) {
    return errorResponse(error, "/api/stream");
  }
}
