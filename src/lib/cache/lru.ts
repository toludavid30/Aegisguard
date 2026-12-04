import "server-only";
import { LRUCache } from "lru-cache";

/** TTLs in milliseconds (rules.md §3.4). */
export const QUOTES_15S = 15_000;
export const LIQUIDATIONS_15S = 15_000;
export const HOLDERS_20S = 20_000;
export const POOLS_20S = 20_000;
export const SECURITY_60S = 60_000;
export const MCP_TTL = 30_000;

interface Entry {
  value: unknown;
  expiresAt: number;
}

export interface CacheResult<T> {
  value: T;
  /** True when no upstream call was made for this caller (stored value or a joined in-flight request). */
  cacheHit: boolean;
}

export interface TtlCacheOptions {
  max?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

/**
 * LRU cache with a TTL per call and in-flight de-duplication: concurrent callers with the same key share one
 * promise, so a burst of identical requests costs a single upstream credit. Failed loads are never cached.
 */
export class TtlCache {
  private readonly store: LRUCache<string, Entry>;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private readonly now: () => number;

  constructor(options: TtlCacheOptions = {}) {
    this.store = new LRUCache<string, Entry>({ max: options.max ?? 500 });
    this.now = options.now ?? Date.now;
  }

  async getOrLoad<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<CacheResult<T>> {
    const entry = this.store.get(key);
    if (entry && entry.expiresAt > this.now()) {
      return { value: entry.value as T, cacheHit: true };
    }
    if (entry) this.store.delete(key);

    const pending = this.inflight.get(key);
    if (pending) return { value: (await pending) as T, cacheHit: true };

    const promise = loader().then(
      (value) => {
        this.store.set(key, { value, expiresAt: this.now() + ttlMs });
        this.inflight.delete(key);
        return value;
      },
      (error: unknown) => {
        this.inflight.delete(key);
        throw error;
      },
    );
    this.inflight.set(key, promise);
    return { value: await promise, cacheHit: false };
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  get size(): number {
    return this.store.size;
  }
}

let shared: TtlCache | undefined;

/** Process-wide cache shared by all route handlers. */
export function getSharedCache(): TtlCache {
  shared ??= new TtlCache();
  return shared;
}
