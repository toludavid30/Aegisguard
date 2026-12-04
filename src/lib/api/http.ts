import "server-only";
import { isIP } from "node:net";
import { ZodError } from "zod";
import { getServerEnv } from "@/lib/env";
import { ApiError, isApiError, toErrorBody, toHttpStatus } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { UnknownTokenError } from "@/lib/registry/tokens";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** JSON response that must never be cached by a CDN or the browser (rules.md §4.3). */
export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE, ...headers },
  });
}

/** Error text for the server log with URLs removed: RPC and API URLs routinely embed provider keys. */
function describeUnexpected(error: unknown): string {
  if (!(error instanceof Error)) return "unknown";
  return `${error.name}: ${error.message.replace(/https?:\/\/\S+/gi, "[url]").slice(0, 300)}`;
}

/**
 * Maps any failure to a structured, secret-free response. Upstream-data failures are 503 with `failClosed: true`;
 * bad input is 400; unexpected errors are a generic 500 whose detail goes to the log, never to the client.
 */
export function errorResponse(error: unknown, route: string): Response {
  if (isApiError(error)) {
    const headers: Record<string, string> = {};
    if (error.details.retryAfterSec !== undefined) headers["Retry-After"] = String(error.details.retryAfterSec);
    if (toHttpStatus(error.code) >= 500) logger.warn("route failed closed", { route, code: error.code, ...error.details });
    return jsonResponse(toErrorBody(error), toHttpStatus(error.code), headers);
  }
  if (error instanceof ZodError) {
    const message = error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ");
    return jsonResponse(toErrorBody(new ApiError("VALIDATION", message)), 400);
  }
  if (error instanceof UnknownTokenError) {
    return jsonResponse(toErrorBody(new ApiError("VALIDATION", error.message)), 400);
  }
  logger.error("unexpected route error", { route, error: describeUnexpected(error) });
  return jsonResponse({ error: { code: "INTERNAL", message: "Internal error", failClosed: true, details: {} } }, 500);
}

// Headers a hosting edge sets itself and overwrites when a client sends them, so they cannot be spoofed from outside.
const PLATFORM_IP_HEADERS = ["x-vercel-forwarded-for", "cf-connecting-ip", "fly-client-ip", "x-nf-client-connection-ip"] as const;

function trustedProxyHops(): number {
  try {
    return getServerEnv().TRUSTED_PROXY_HOPS;
  } catch {
    return 0;
  }
}

/**
 * The caller's IP for rate limiting, trusting only what the platform proves.
 * 1. A header the hosting edge overwrites (Vercel, Cloudflare, Fly, Netlify), if present and a valid IP.
 * 2. `x-forwarded-for`, but only when `TRUSTED_PROXY_HOPS` says how many proxies sit in front of the app. Each trusted
 *    proxy appends the address it saw, so the client is the hop that many places from the END of the list. Entries to
 *    its left are client-controlled and are ignored. With the default of 0 the header is ignored entirely.
 * Anything else shares the single "unknown" bucket, which fails closed (strict) rather than letting a spoofed value
 * pick a fresh bucket.
 */
export function clientIp(request: Request, hops: number = trustedProxyHops()): string {
  for (const name of PLATFORM_IP_HEADERS) {
    const value = request.headers.get(name)?.split(",")[0]?.trim();
    if (value && isIP(value) !== 0) return value;
  }
  if (hops > 0) {
    const chain = (request.headers.get("x-forwarded-for") ?? "").split(",").map((part) => part.trim()).filter(Boolean);
    const candidate = chain[chain.length - hops];
    if (candidate && isIP(candidate) !== 0) return candidate;
  }
  return "unknown";
}

/**
 * Reads a JSON request body with a hard size cap, refusing anything that is not `application/json` (so a cross-site
 * form post cannot reach a handler). The cap is enforced while streaming, so a lying or missing Content-Length cannot
 * make the server buffer an oversized body.
 */
export async function readJsonBody(request: Request, maxBytes: number): Promise<unknown> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type)) throw new ApiError("UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json");
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new ApiError("PAYLOAD_TOO_LARGE", `Request body is larger than ${maxBytes} bytes`);
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError("VALIDATION", "Request body must be valid JSON");
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ApiError("PAYLOAD_TOO_LARGE", `Request body is larger than ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const text = new TextDecoder("utf-8", { fatal: true });
  try {
    const joined = new Uint8Array(received);
    let offset = 0;
    for (const chunk of chunks) {
      joined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(text.decode(joined));
  } catch {
    throw new ApiError("VALIDATION", "Request body must be valid JSON");
  }
}

export interface LimitRule {
  limit: number;
  windowSec: number;
}

/**
 * Applies a per-IP limit and a route-wide limit. The route-wide one caps the damage if a caller does manage to present
 * many IPs, because the paid upstream calls behind these routes cost the same whoever asks.
 */
export async function enforceLimits(
  rateLimit: (scope: string, identifier: string, limit: number, windowSec: number) => Promise<{ allowed: boolean; resetSec: number; remaining?: number }>,
  scope: string,
  ip: string,
  perIp: LimitRule,
  routeWide: LimitRule,
): Promise<{ remaining: number | undefined }> {
  const own = await rateLimit(scope, ip, perIp.limit, perIp.windowSec);
  if (!own.allowed) throw new ApiError("RATE_LIMITED", `Too many ${scope} requests`, { retryAfterSec: own.resetSec });
  const global = await rateLimit(`${scope}:all`, "all", routeWide.limit, routeWide.windowSec);
  if (!global.allowed) throw new ApiError("RATE_LIMITED", `${scope} is busy, try again shortly`, { retryAfterSec: global.resetSec });
  return { remaining: own.remaining };
}

/** Rolling latency window used to log a p95 per route against the 2.0s target (rules.md §3, task 2.6). */
export class LatencyTracker {
  private readonly samples: number[] = [];

  constructor(private readonly maxSamples = 200) {}

  record(ms: number): void {
    this.samples.push(ms);
    if (this.samples.length > this.maxSamples) this.samples.shift();
  }

  get count(): number {
    return this.samples.length;
  }

  /** Nearest-rank 95th percentile, or undefined with no samples. */
  p95(): number | undefined {
    if (this.samples.length === 0) return undefined;
    const sorted = [...this.samples].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)];
  }
}

const trackers = new Map<string, LatencyTracker>();

/** Records a request duration and logs it with the route's current p95. */
export function logLatency(route: string, ms: number, extra: Record<string, unknown> = {}): void {
  let tracker = trackers.get(route);
  if (!tracker) {
    tracker = new LatencyTracker();
    trackers.set(route, tracker);
  }
  tracker.record(ms);
  logger.info("route timing", { route, ms: Math.round(ms), p95Ms: tracker.p95() === undefined ? undefined : Math.round(tracker.p95() ?? 0), samples: tracker.count, ...extra });
}
