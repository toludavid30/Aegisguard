import "server-only";
import { getServerEnv } from "@/lib/env";
import { ApiError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { MemoryBudgetStore, UpstashBudgetStore, type BudgetStore } from "./budget-store";
import { currentBudgetClass } from "./budget-context";

/**
 * The one gate every outbound CoinMarketCap request passes through, REST and MCP alike (initialize and tools/list
 * included). The key is on a plan with a per-minute limit and a monthly credit allowance, and CoinMarketCap meters
 * the key, not the route. The per-IP and per-route limits stop one visitor; this is the global safety net behind them.
 *
 * Classes: `critical` (attest, radar, regime) may use the whole minute budget; `stream` (live-feed polling) at most
 * 20%; `agent` (MCP audits and the REST read behind them) at most CMC_AGENT_SHARE. A cache hit never reaches the gate.
 * When the gate says no, the caller gets a RATE_BUDGET error (HTTP 503 + Retry-After) and signs nothing.
 */
export type BudgetClass = "critical" | "stream" | "agent";

export const STREAM_SHARE = 0.2;
const MINUTE_KEY_TTL_SEC = 120;
const MONTH_KEY_TTL_SEC = 40 * 24 * 3_600;
export const BREAKER_SEC = 30;

export interface BudgetConfig {
  maxPerMin: number;
  agentShare: number;
  monthlySoftCap: number;
  monthlyHardCap: number;
}

export interface BudgetStatus {
  maxPerMin: number;
  callsThisMinute: number;
  agentLimitPerMin: number;
  streamLimitPerMin: number;
  creditsUsedThisMonth: number;
  creditsLow: boolean;
  creditsExhausted: boolean;
  breakerOpenSec: number;
}

const monthKeyOf = (ms: number) => `cmc:credits:${new Date(ms).toISOString().slice(0, 7)}`;

export class CmcBudget {
  constructor(
    private readonly store: BudgetStore,
    private readonly config: BudgetConfig,
    private readonly now: () => number = Date.now,
  ) {}

  private minute(): number {
    return Math.floor(this.now() / 60_000);
  }
  private secondsToNextMinute(): number {
    return Math.max(1, 60 - Math.floor((this.now() % 60_000) / 1000));
  }
  private classLimit(cls: BudgetClass): number {
    if (cls === "agent") return Math.floor(this.config.maxPerMin * this.config.agentShare);
    if (cls === "stream") return Math.floor(this.config.maxPerMin * STREAM_SHARE);
    return this.config.maxPerMin;
  }

  /**
   * Reserves one outbound request. Throws RATE_BUDGET when the breaker is open, the credit allowance is gone for
   * this class, the class share is used up or the minute budget is used up. Any store failure also throws: with
   * no way to count, no call is allowed.
   */
  async acquire(cls: BudgetClass, endpoint: string): Promise<void> {
    const deny = (message: string, retryAfterSec: number): never => {
      throw new ApiError("RATE_BUDGET", message, { endpoint, retryAfterSec });
    };
    let reservedClass = false;
    try {
      const breaker = await this.store.ttl("cmc:breaker");
      if (breaker > 0) return deny("CoinMarketCap rate limited this app recently; waiting before trying again", breaker);

      const used = await this.store.get(monthKeyOf(this.now()));
      if (used >= this.config.monthlyHardCap) return deny("The monthly CoinMarketCap credit allowance is used up", 3_600);
      if (cls !== "critical" && used >= this.config.monthlySoftCap) return deny("Credits are low, so this feature is paused to keep the core checks working", 3_600);

      const minute = this.minute();
      if (cls !== "critical") {
        const own = await this.store.incrBy(`cmc:min:${minute}:${cls}`, 1, MINUTE_KEY_TTL_SEC);
        reservedClass = true;
        if (own > this.classLimit(cls)) {
          await this.store.decr(`cmc:min:${minute}:${cls}`);
          reservedClass = false;
          return deny(`The ${cls} share of the CoinMarketCap budget for this minute is used up`, this.secondsToNextMinute());
        }
      }
      const total = await this.store.incrBy(`cmc:min:${minute}`, 1, MINUTE_KEY_TTL_SEC);
      if (total > this.config.maxPerMin) {
        await this.store.decr(`cmc:min:${minute}`);
        if (reservedClass) await this.store.decr(`cmc:min:${minute}:${cls}`);
        return deny("The CoinMarketCap budget for this minute is used up", this.secondsToNextMinute());
      }
    } catch (error) {
      if (error instanceof ApiError) throw error;
      logger.error("cmc budget store unavailable, failing closed", { endpoint, class: cls });
      throw new ApiError("RATE_BUDGET", "The CoinMarketCap budget could not be checked, so no call was made", { endpoint, retryAfterSec: 5 });
    }
  }

  /** Adds credits CoinMarketCap reported (REST `status.credit_count`) or estimated (MCP calls times a factor). */
  async recordCredits(credits: number): Promise<void> {
    if (!Number.isFinite(credits) || credits <= 0) return;
    try {
      await this.store.incrBy(monthKeyOf(this.now()), Math.ceil(credits), MONTH_KEY_TTL_SEC);
    } catch {
      /* a lost count only makes the credit guard more lenient for one call; the minute budget still holds */
    }
  }

  /** CoinMarketCap answered HTTP 429: stop every outbound call for a while and say why. */
  async onRateLimited(info: { endpoint: string; class: BudgetClass; retryAfterSec?: number | undefined }): Promise<number> {
    const waitSec = Math.max(BREAKER_SEC, Math.ceil(info.retryAfterSec ?? 0));
    let callsLast60s: number | null = null;
    try {
      callsLast60s = await this.store.get(`cmc:min:${this.minute()}`);
      await this.store.setEx("cmc:breaker", waitSec);
    } catch {
      /* the breaker is best effort; the caller still fails closed for this request */
    }
    logger.warn("cmc 429", { at: new Date(this.now()).toISOString(), endpoint: info.endpoint, class: info.class, callsThisMinute: callsLast60s, breakerSec: waitSec });
    return waitSec;
  }

  async status(): Promise<BudgetStatus> {
    const minute = this.minute();
    const [calls, used, breaker] = await Promise.all([this.store.get(`cmc:min:${minute}`), this.store.get(monthKeyOf(this.now())), this.store.ttl("cmc:breaker")]);
    return {
      maxPerMin: this.config.maxPerMin,
      callsThisMinute: calls,
      agentLimitPerMin: this.classLimit("agent"),
      streamLimitPerMin: this.classLimit("stream"),
      creditsUsedThisMonth: used,
      creditsLow: used >= this.config.monthlySoftCap,
      creditsExhausted: used >= this.config.monthlyHardCap,
      breakerOpenSec: breaker,
    };
  }
}

let shared: CmcBudget | undefined;

/** Redis-backed in production; in memory only outside production (or for the end-to-end harness). */
export function getCmcBudget(): CmcBudget {
  if (shared) return shared;
  const env = getServerEnv();
  const redis = env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN;
  if (!redis && env.NODE_ENV === "production" && env.AEGIS_E2E_VOLATILE_STORES !== "1") {
    throw new Error("The CoinMarketCap budget needs Redis in production");
  }
  const store = redis ? new UpstashBudgetStore(env.UPSTASH_REDIS_REST_URL as string, env.UPSTASH_REDIS_REST_TOKEN as string) : new MemoryBudgetStore();
  shared = new CmcBudget(store, {
    maxPerMin: env.CMC_MAX_CALLS_PER_MIN,
    agentShare: env.CMC_AGENT_SHARE,
    monthlySoftCap: env.CMC_MONTHLY_CREDIT_SOFT_CAP,
    monthlyHardCap: env.CMC_MONTHLY_CREDIT_HARD_CAP,
  });
  return shared;
}

/** The gate function the REST and MCP clients call before every network request. */
export function budgetGate(): (endpoint: string) => Promise<void> {
  return (endpoint) => getCmcBudget().acquire(currentBudgetClass(), endpoint);
}
