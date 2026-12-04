import "server-only";
import { z } from "zod";
import { getServerEnv } from "@/lib/env";

export interface RateLimitResult {
  allowed: boolean;
  /** Calls left in the current window after this one (0 when blocked). */
  remaining: number;
  /** Seconds until the window resets. */
  resetSec: number;
}

/** Minimal counter store: atomically increments `key` and reports its TTL. */
export interface CounterStore {
  incr(key: string, windowSec: number): Promise<{ count: number; ttlSec: number }>;
}

interface MemoryEntry {
  count: number;
  expiresAt: number;
}

/** Process-local store. Development only: serverless cold starts reset it (Locked Decision D9). */
export class MemoryCounterStore implements CounterStore {
  private readonly entries = new Map<string, MemoryEntry>();

  constructor(private readonly now: () => number = Date.now) {}

  async incr(key: string, windowSec: number): Promise<{ count: number; ttlSec: number }> {
    const now = this.now();
    const existing = this.entries.get(key);
    if (!existing || existing.expiresAt <= now) {
      this.entries.set(key, { count: 1, expiresAt: now + windowSec * 1000 });
      return { count: 1, ttlSec: windowSec };
    }
    existing.count += 1;
    return { count: existing.count, ttlSec: Math.max(1, Math.ceil((existing.expiresAt - now) / 1000)) };
  }
}

const pipelineSchema = z.array(z.object({ result: z.unknown().optional(), error: z.string().optional() }));

/** Upstash Redis REST store: INCR + EXPIRE NX + TTL in one atomic pipeline round trip. */
export class UpstashCounterStore implements CounterStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async incr(key: string, windowSec: number): Promise<{ count: number; ttlSec: number }> {
    const response = await this.fetchImpl(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify([
        ["INCR", key],
        ["EXPIRE", key, windowSec, "NX"],
        ["TTL", key],
      ]),
    });
    if (!response.ok) throw new Error(`Upstash pipeline failed with HTTP ${response.status}`);
    const parsed = pipelineSchema.parse(await response.json());
    const count = Number(parsed[0]?.result);
    const ttl = Number(parsed[2]?.result);
    if (!Number.isFinite(count) || count < 1) throw new Error("Upstash returned an invalid counter");
    return { count, ttlSec: Number.isFinite(ttl) && ttl > 0 ? ttl : windowSec };
  }
}

let defaultStore: CounterStore | undefined;

/**
 * Upstash when configured; an in-memory store only outside production. In production a missing Upstash config is
 * rejected by `getServerEnv()` before this point.
 */
export function getDefaultStore(): CounterStore {
  if (defaultStore) return defaultStore;
  const env = getServerEnv();
  defaultStore =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
      ? new UpstashCounterStore(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
      : new MemoryCounterStore();
  return defaultStore;
}

export interface RateLimitOptions {
  /** Bucket name, for example `attest` or `agent`. */
  scope: string;
  /** Client identifier, normally the platform-provided IP. */
  identifier: string;
  limit: number;
  windowSec: number;
  store?: CounterStore;
}

/** Counts one call for `identifier` in `scope` and reports whether it is within `limit`. */
export async function checkRateLimit(options: RateLimitOptions): Promise<RateLimitResult> {
  const store = options.store ?? getDefaultStore();
  const { count, ttlSec } = await store.incr(`rl:${options.scope}:${options.identifier}`, options.windowSec);
  return {
    allowed: count <= options.limit,
    remaining: Math.max(0, options.limit - count),
    resetSec: ttlSec,
  };
}
