import "server-only";
import { runWithBudgetClass } from "./budget-context";
import type { Address } from "viem";
import type { CmcData } from "@/lib/api/deps";
import { logger } from "@/lib/logger";
import { TOKEN_REGISTRY, type RegistryToken } from "@/lib/registry/tokens";
import { computeConcentration } from "@/lib/risk/concentration";
import { CohortTracker, type StreamEvent, type StreamListener, type StreamSource, type StreamState } from "./stream-events";

export const DEFAULT_POLL_INTERVAL_MS = 20_000; // the holders and pools cache TTL, so polling adds no credits beyond it
/** A fall in the deepest pool's liquidity of at least this share between two polls raises an LP alert. */
export const DEFAULT_LIQUIDITY_DROP_PCT = 20;

export interface PollerOptions {
  cmc: Pick<CmcData, "holders" | "pools">;
  tokens?: readonly RegistryToken[];
  intervalMs?: number;
  liquidityDropPct?: number;
  now?: () => number;
}

/**
 * Fallback stream source (task 2.7). It serves the same `StreamEvent` contract as the WebSocket relay from short
 * interval, cache-aligned REST polling, so a host that cannot hold a long-lived socket (Vercel serverless) still
 * gets live cohort and LP-removal updates. One poller per process; browsers never trigger their own polls.
 */
export class PollingStreamSource implements StreamSource {
  readonly transport = "poll" as const;
  private readonly tokens: readonly RegistryToken[];
  private readonly listeners = new Set<StreamListener>();
  private readonly tracker = new CohortTracker();
  private readonly lastLiquidity = new Map<Address, number>();
  private readonly intervalMs: number;
  private readonly dropPct: number;
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private state: StreamState = "stopped";
  private ticking = false;

  constructor(private readonly options: PollerOptions) {
    this.tokens = (options.tokens ?? TOKEN_REGISTRY).filter((token) => token.role === "target");
    this.intervalMs = options.intervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.dropPct = options.liquidityDropPct ?? DEFAULT_LIQUIDITY_DROP_PCT;
    this.now = options.now ?? Date.now;
  }

  getState(): StreamState {
    return this.state;
  }

  onEvent(listener: StreamListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.timer) return;
    this.setState("live");
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    void this.tick();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
    this.setState("stopped");
  }

  /** One polling pass over every token. Exposed so tests can drive it without timers. */
  async tick(): Promise<void> {
    if (this.ticking) return; // never overlap passes
    this.ticking = true;
    try {
      // Charged to the stream class, so live-feed polling can never take more than its share of the CoinMarketCap budget.
      const results = await runWithBudgetClass("stream", () => Promise.allSettled(this.tokens.map((token) => this.pollToken(token))));
      const failed = results.filter((result) => result.status === "rejected").length;
      if (failed > 0) {
        logger.warn("cmc poller: some tokens failed", { failed, total: results.length });
        this.setState("degraded", `${failed} of ${results.length} tokens could not be refreshed`);
      } else if (this.timer) {
        this.setState("live");
      }
    } finally {
      this.ticking = false;
    }
  }

  private async pollToken(token: RegistryToken): Promise<void> {
    const address = token.mainnetAddress;
    const [all, dev, pools] = await Promise.all([
      this.options.cmc.holders(address, "tag_all"),
      this.options.cmc.holders(address, "tag_dev"),
      this.options.cmc.pools(address),
    ]);

    // Same definition CMC streams as `t10p`: raw top-10 share. `devp` is the dev wallet share.
    const change = this.tracker.observe(address, {
      t10p: computeConcentration(all.data).rawTop10Pct,
      devp: dev.data.reduce((sum, holder) => sum + holder.percent, 0),
    });
    if (change) {
      this.emit({ kind: "cohort", source: "poll", ts: this.now(), token: address, symbol: token.symbol, ...change });
    }

    const deepest = pools.data.reduce((max, pool) => Math.max(max, pool.liquidityUsd), 0);
    const previous = this.lastLiquidity.get(address);
    this.lastLiquidity.set(address, deepest);
    if (previous !== undefined && previous > 0) {
      const dropPct = ((previous - deepest) / previous) * 100;
      if (dropPct >= this.dropPct) {
        this.emit({
          kind: "liquidity",
          source: "poll",
          ts: this.now(),
          token: address,
          symbol: token.symbol,
          action: "drop",
          usd: previous - deepest,
          alert: true,
        });
      }
    }
  }

  private setState(state: StreamState, detail?: string): void {
    if (this.state === state && detail === undefined) return;
    this.state = state;
    this.emit({ kind: "status", source: "poll", ts: this.now(), state, ...(detail ? { detail } : {}) });
  }

  private emit(event: StreamEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.warn("cmc poller: listener threw", { error: error instanceof Error ? error.name : "unknown" });
      }
    }
  }
}
