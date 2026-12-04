import "server-only";
import { z } from "zod";
import { TtlCache, getSharedCache } from "@/lib/cache/lru";
import { ApiError } from "@/lib/errors";
import { getServerEnv } from "@/lib/env";
import { buildTrace, type InspectorTrace } from "@/lib/inspector/trace";
import { budgetGate, getCmcBudget } from "./budget";
import { currentBudgetClass } from "./budget-context";

export const CMC_BASE_URL = "https://pro-api.coinmarketcap.com";
export const CMC_TIMEOUT_MS = 3_000;

/** Envelope present on every CMC response. `error_code` is a number or a string (`"0"`) depending on endpoint. */
export const statusSchema = z.object({
  timestamp: z.string(),
  error_code: z.union([z.number(), z.string()]),
  error_message: z.string().nullable().optional(),
  elapsed: z.number().optional(),
  credit_count: z.number().optional(),
});

const envelopeSchema = z.object({ status: statusSchema });

export type QueryValue = string | number | boolean | undefined;

export interface CmcRequest<T> {
  method: "GET" | "POST";
  path: string;
  query?: Record<string, QueryValue>;
  body?: unknown;
  /** Validates the full JSON response body (`{ data, status }`). */
  schema: z.ZodType<T, unknown>;
  ttlMs: number;
}

export interface CmcResult<T> {
  data: T;
  trace: InspectorTrace;
}

export interface CmcClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  cache?: TtlCache;
  timeoutMs?: number;
  /** Extra attempts after the first on timeout, network failure or 5xx. */
  retries?: number;
  now?: () => number;
  /** Awaited before every network request (never for a cache hit). May throw RATE_BUDGET. */
  gate?: (endpoint: string) => Promise<void>;
  /** Told the credits CoinMarketCap says a successful response cost. */
  onCredits?: (credits: number) => void;
  /** Told when CoinMarketCap answers HTTP 429 after the retries; returns the seconds the breaker will stay open. */
  onRateLimited?: (info: { endpoint: string; retryAfterSec?: number }) => Promise<number>;
  /** Waits between 429 retries. Injected so tests do not sleep. */
  sleep?: (ms: number) => Promise<void>;
}

/** Longest wait a request will absorb on a 429 before it gives up and lets the breaker take over. */
export const MAX_429_WAIT_MS = 2_000;
export const MAX_429_RETRIES = 2;

interface CachedResponse<T> {
  data: T;
  raw: unknown;
  httpStatus: number;
  latencyMs: number;
}

function buildQuery(query: Record<string, QueryValue> | undefined): string {
  if (!query) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const text = params.toString();
  return text ? `?${text}` : "";
}

function describeIssues(error: z.ZodError): string {
  // Paths and messages only, never received values.
  return error.issues
    .slice(0, 5)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

function upstreamCode(body: unknown): string | undefined {
  const parsed = envelopeSchema.safeParse(body);
  return parsed.success ? String(parsed.data.status.error_code) : undefined;
}

/**
 * Server-side CoinMarketCap REST client: injects the key, enforces a 3s timeout with one retry on timeout/5xx,
 * caches through a TTL LRU with in-flight de-duplication, validates every response with Zod, and returns an
 * inspector trace for each call. The API key never appears in traces, errors or cache keys.
 */
export class CmcClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly cache: TtlCache;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly now: () => number;
  private readonly gate: ((endpoint: string) => Promise<void>) | undefined;
  private readonly onCredits: ((credits: number) => void) | undefined;
  private readonly onRateLimited: CmcClientOptions["onRateLimited"];
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: CmcClientOptions) {
    this.gate = options.gate;
    this.onCredits = options.onCredits;
    this.onRateLimited = options.onRateLimited;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? CMC_BASE_URL;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cache = options.cache ?? getSharedCache();
    this.timeoutMs = options.timeoutMs ?? CMC_TIMEOUT_MS;
    this.retries = options.retries ?? 1;
    this.now = options.now ?? (() => performance.now());
  }

  async request<T>(req: CmcRequest<T>): Promise<CmcResult<T>> {
    const endpoint = `${req.path}${buildQuery(req.query)}`;
    const cacheKey = `cmc:${req.method}:${endpoint}:${req.body === undefined ? "" : JSON.stringify(req.body)}`;

    const { value, cacheHit } = await this.cache.getOrLoad<CachedResponse<T>>(cacheKey, req.ttlMs, () =>
      this.fetchWithRetry(req, endpoint),
    );

    return {
      data: value.data,
      trace: buildTrace({
        endpoint,
        method: req.method,
        authMode: "startup-key",
        httpStatus: value.httpStatus,
        latencyMs: cacheHit ? 0 : value.latencyMs,
        cacheHit,
        payload: value.raw,
      }),
    };
  }

  private async fetchWithRetry<T>(req: CmcRequest<T>, endpoint: string): Promise<CachedResponse<T>> {
    let lastError: ApiError | undefined;
    let rateLimitRetries = 0;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      try {
        return await this.fetchOnce(req, endpoint);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        lastError = error;
        if (error.code === "RATE_BUDGET" && error.details.httpStatus === 429) {
          // Read-only calls only: wait out a short Retry-After (or back off with jitter), at most twice, then let the breaker close the door.
          const header = error.details.retryAfterSec;
          const waitMs = header !== undefined ? header * 1_000 : 400 * 2 ** rateLimitRetries + Math.floor(Math.random() * 200);
          if (rateLimitRetries < MAX_429_RETRIES && waitMs <= MAX_429_WAIT_MS) {
            rateLimitRetries += 1;
            await this.sleep(waitMs);
            attempt -= 1; // a 429 retry does not use up the timeout and 5xx retry
            continue;
          }
          const breakerSec = (await this.onRateLimited?.({ endpoint: req.path, ...(header !== undefined ? { retryAfterSec: header } : {}) })) ?? header ?? 30;
          throw new ApiError("RATE_BUDGET", "CoinMarketCap rate limited this app", { endpoint: req.path, httpStatus: 429, retryAfterSec: breakerSec });
        }
        const retryable = error.code === "UPSTREAM_TIMEOUT" || error.code === "UPSTREAM_5XX";
        if (!retryable) throw error;
      }
    }
    throw lastError ?? new ApiError("UPSTREAM_5XX", "CMC request failed", { endpoint: req.path });
  }

  private async fetchOnce<T>(req: CmcRequest<T>, endpoint: string): Promise<CachedResponse<T>> {
    await this.gate?.(req.path);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = this.now();
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
        method: req.method,
        headers: {
          "X-CMC_PRO_API_KEY": this.apiKey,
          accept: "application/json",
          ...(req.body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: controller.signal,
      });
    } catch (error) {
      if (controller.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
        throw new ApiError("UPSTREAM_TIMEOUT", `CMC did not answer within ${this.timeoutMs}ms`, { endpoint: req.path });
      }
      throw new ApiError("UPSTREAM_5XX", "CMC request failed before a response was received", { endpoint: req.path });
    } finally {
      clearTimeout(timer);
    }
    const latencyMs = Math.round(this.now() - started);

    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }

    if (response.status === 429) {
      const header = Number(response.headers.get("retry-after"));
      throw new ApiError("RATE_BUDGET", "CoinMarketCap rate limited this request", {
        endpoint: req.path,
        httpStatus: 429,
        ...(Number.isFinite(header) && header > 0 ? { retryAfterSec: Math.ceil(header) } : {}),
      });
    }
    if (response.status >= 500) {
      throw new ApiError("UPSTREAM_5XX", `CMC responded with HTTP ${response.status}`, {
        endpoint: req.path,
        httpStatus: response.status,
        upstreamCode: upstreamCode(body),
      });
    }
    if (response.status >= 400) {
      throw new ApiError("UPSTREAM_4XX", `CMC rejected the request with HTTP ${response.status}`, {
        endpoint: req.path,
        httpStatus: response.status,
        upstreamCode: upstreamCode(body),
      });
    }

    const envelope = envelopeSchema.safeParse(body);
    if (!envelope.success) {
      throw new ApiError("UPSTREAM_SCHEMA", `CMC response is missing its status envelope (${describeIssues(envelope.error)})`, {
        endpoint: req.path,
        httpStatus: response.status,
      });
    }
    const code = String(envelope.data.status.error_code);
    if (code !== "0") {
      throw new ApiError("UPSTREAM_4XX", `CMC reported error ${code}`, {
        endpoint: req.path,
        httpStatus: response.status,
        upstreamCode: code,
      });
    }

    const parsed = req.schema.safeParse(body);
    if (!parsed.success) {
      throw new ApiError("UPSTREAM_SCHEMA", `CMC response did not match the expected schema (${describeIssues(parsed.error)})`, {
        endpoint: req.path,
        httpStatus: response.status,
      });
    }
    const credits = envelope.data.status.credit_count;
    if (credits !== undefined) this.onCredits?.(credits);
    return { data: parsed.data, raw: body, httpStatus: response.status, latencyMs };
  }
}

let defaultClient: CmcClient | undefined;

/** Process-wide client using `CMC_PRO_API_KEY` from validated server env. */
export function getCmcClient(): CmcClient {
  defaultClient ??= new CmcClient({
    apiKey: getServerEnv().CMC_PRO_API_KEY,
    gate: budgetGate(),
    onCredits: (credits) => void getCmcBudget().recordCredits(credits),
    onRateLimited: (info) => getCmcBudget().onRateLimited({ ...info, class: currentBudgetClass() }),
  });
  return defaultClient;
}
