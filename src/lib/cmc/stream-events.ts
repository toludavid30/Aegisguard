import "server-only";
import type { Address } from "viem";

/**
 * Normalized live events, identical whether they come from the CMC WebSocket or from the polling fallback.
 * The browser only ever sees these, through `/api/stream` (rules.md §3.4).
 */
export type StreamTransport = "ws" | "poll";
export type StreamState = "connecting" | "live" | "reconnecting" | "plan_restricted" | "degraded" | "stopped";

interface EventBase {
  source: StreamTransport;
  /** Event time in epoch milliseconds. */
  ts: number;
}

/** Holder-concentration update. Percentages are on CMC's 0-100 scale. Deltas are versus the previous reading. */
export interface CohortEvent extends EventBase {
  kind: "cohort";
  token: Address;
  symbol: string;
  /** Top-10 holders share (raw, contracts included, as CMC defines `t10p`). */
  t10p?: number;
  t10pDelta?: number;
  /** Dev wallet share. */
  devp?: number;
  devpDelta?: number;
  /** True for the first reading of a token, which has no delta. */
  initial: boolean;
}

/** Liquidity-pool event. `alert` is true for anything that removes liquidity. */
export interface LiquidityStreamEvent extends EventBase {
  kind: "liquidity";
  token: Address;
  symbol: string;
  /** `drop` is only produced by the polling fallback (a measured fall in pool depth, not a decoded event). */
  action: "add" | "remove" | "migrate" | "drop";
  usd: number | null;
  tx?: string;
  alert: boolean;
}

export interface StatusEvent extends EventBase {
  kind: "status";
  state: StreamState;
  detail?: string;
}

export type StreamEvent = CohortEvent | LiquidityStreamEvent | StatusEvent;
export type StreamListener = (event: StreamEvent) => void;

/** Anything that produces `StreamEvent`s: the WebSocket relay or the polling fallback. */
export interface StreamSource {
  readonly transport: StreamTransport;
  start(): void;
  stop(): void;
  onEvent(listener: StreamListener): () => void;
  getState(): StreamState;
}

/** Remembers the last reading per token so each new reading carries a delta. */
export class CohortTracker {
  private readonly last = new Map<string, { t10p?: number; devp?: number }>();

  /** Returns the event fields for a reading, or null when nothing changed since the previous reading. */
  observe(token: Address, reading: { t10p?: number; devp?: number }): Omit<CohortEvent, "kind" | "source" | "ts" | "symbol" | "token"> | null {
    const previous = this.last.get(token);
    const next = { ...previous, ...stripUndefined(reading) };
    this.last.set(token, next);

    if (!previous) {
      return { ...stripUndefined(reading), initial: true };
    }
    const t10pDelta = reading.t10p !== undefined && previous.t10p !== undefined ? reading.t10p - previous.t10p : undefined;
    const devpDelta = reading.devp !== undefined && previous.devp !== undefined ? reading.devp - previous.devp : undefined;
    const changed = (t10pDelta ?? 0) !== 0 || (devpDelta ?? 0) !== 0 || (previous.t10p === undefined && reading.t10p !== undefined) || (previous.devp === undefined && reading.devp !== undefined);
    if (!changed) return null;
    return {
      ...stripUndefined(reading),
      ...(t10pDelta !== undefined ? { t10pDelta } : {}),
      ...(devpDelta !== undefined ? { devpDelta } : {}),
      initial: false,
    };
  }
}

function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
