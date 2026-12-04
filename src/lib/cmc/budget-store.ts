import "server-only";
import { z } from "zod";

/** The few atomic counter operations the CoinMarketCap budget needs. Every method may throw; the budget then fails closed. */
export interface BudgetStore {
  /** Adds `by` to `key` (created with a TTL when new) and returns the new value. */
  incrBy(key: string, by: number, ttlSec: number): Promise<number>;
  decr(key: string): Promise<void>;
  /** Current value, 0 when missing. */
  get(key: string): Promise<number>;
  /** Seconds left on `key`, 0 when missing. */
  ttl(key: string): Promise<number>;
  /** Sets `key` to a marker that disappears after `ttlSec`. */
  setEx(key: string, ttlSec: number): Promise<void>;
}

interface Entry {
  value: number;
  expiresAt: number;
}

/** Process-local store. Outside production only: a serverless instance would reset it (see getCmcBudget). */
export class MemoryBudgetStore implements BudgetStore {
  private readonly entries = new Map<string, Entry>();
  constructor(private readonly now: () => number = Date.now) {}

  private live(key: string): Entry | undefined {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  async incrBy(key: string, by: number, ttlSec: number): Promise<number> {
    const entry = this.live(key);
    if (!entry) {
      this.entries.set(key, { value: by, expiresAt: this.now() + ttlSec * 1000 });
      return by;
    }
    entry.value += by;
    return entry.value;
  }
  async decr(key: string): Promise<void> {
    const entry = this.live(key);
    if (entry) entry.value -= 1;
  }
  async get(key: string): Promise<number> {
    return this.live(key)?.value ?? 0;
  }
  async ttl(key: string): Promise<number> {
    const entry = this.live(key);
    return entry ? Math.max(1, Math.ceil((entry.expiresAt - this.now()) / 1000)) : 0;
  }
  async setEx(key: string, ttlSec: number): Promise<void> {
    this.entries.set(key, { value: 1, expiresAt: this.now() + ttlSec * 1000 });
  }
}

const pipelineSchema = z.array(z.object({ result: z.unknown().optional(), error: z.string().optional() }));

/** Upstash Redis REST store. Each operation is one atomic pipeline round trip. */
export class UpstashBudgetStore implements BudgetStore {
  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async run(commands: Array<Array<string | number>>): Promise<unknown[]> {
    const response = await this.fetchImpl(`${this.url.replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) throw new Error(`Upstash pipeline failed with HTTP ${response.status}`);
    const parsed = pipelineSchema.parse(await response.json());
    const failed = parsed.find((item) => item.error !== undefined);
    if (failed) throw new Error("Upstash rejected a budget command");
    return parsed.map((item) => item.result);
  }

  async incrBy(key: string, by: number, ttlSec: number): Promise<number> {
    const [value] = await this.run([["INCRBY", key, by], ["EXPIRE", key, ttlSec, "NX"]]);
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error("Upstash returned an invalid counter");
    return n;
  }
  async decr(key: string): Promise<void> {
    await this.run([["DECR", key]]);
  }
  async get(key: string): Promise<number> {
    const [value] = await this.run([["GET", key]]);
    if (value === null || value === undefined) return 0;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new Error("Upstash returned an invalid counter");
    return n;
  }
  async ttl(key: string): Promise<number> {
    const [value] = await this.run([["TTL", key]]);
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  async setEx(key: string, ttlSec: number): Promise<void> {
    await this.run([["SET", key, "1", "EX", ttlSec]]);
  }
}
