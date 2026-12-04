import "server-only";

export type AuthMode = "startup-key" | "mcp-key";

/** One live upstream call, safe to ship to the browser's API Inspector Drawer (rules.md §3.5). */
export interface InspectorTrace {
  endpoint: string;
  method: "GET" | "POST";
  authMode: AuthMode;
  httpStatus: number;
  latencyMs: number;
  cacheHit: boolean;
  timestamp: string;
  sanitizedPayload: unknown;
}

export const REDACTED = "[REDACTED]";

// Header, query and body key names whose values must never leave the server.
const SENSITIVE_KEY =
  /api[_-]?key|authorization|cookie|secret|private|password|mnemonic|pro_api|x-api|bearer|access[_-]?token|rpc[_-]?token|credential|x-cmc-mcp-api-key/i;

// Key-shaped values: 32-hex CMC keys, UUIDs, JWTs, bearer tokens. 0x-prefixed hashes are public and stay.
const KEY_LIKE_VALUE = [
  /\b(?<![0-9a-fA-Fx])[0-9a-fA-F]{32}(?![0-9a-fA-F])\b/g,
  /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
];

const MAX_DEPTH = 12;

function redactString(value: string): string {
  let out = value;
  for (const pattern of KEY_LIKE_VALUE) out = out.replace(pattern, REDACTED);
  return out;
}

/** Redacts sensitive query-string values in a URL or path, leaving the rest intact. */
export function sanitizeUrl(url: string): string {
  const queryIndex = url.indexOf("?");
  if (queryIndex === -1) return redactString(url);
  const base = url.slice(0, queryIndex);
  const query = url
    .slice(queryIndex + 1)
    .split("&")
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq === -1) return redactString(pair);
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      return SENSITIVE_KEY.test(decodeURIComponent(name)) ? `${name}=${REDACTED}` : `${name}=${redactString(value)}`;
    })
    .join("&");
  return `${redactString(base)}?${query}`;
}

/** Deep-copies `value`, masking sensitive keys and key-shaped values. Never throws on cycles. */
export function sanitize(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") {
    return /^https?:\/\/|^\/.*\?/.test(value) ? sanitizeUrl(value) : redactString(value);
  }
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[Truncated]";
  if (seen.has(value)) return "[Circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => sanitize(item, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : sanitize(inner, depth + 1, seen);
  }
  return out;
}

/**
 * Sanitizes `payload` and, when its JSON exceeds `maxChars`, replaces it with a marker plus a short preview so
 * the browser is never sent an 85 KB holder list.
 */
export function sanitizeForTrace(payload: unknown, maxChars = 20_000): unknown {
  const clean = sanitize(payload);
  const json = JSON.stringify(clean) ?? "";
  if (json.length <= maxChars) return clean;
  return { truncated: true, originalChars: json.length, preview: json.slice(0, 1_000) };
}

export interface BuildTraceInput {
  endpoint: string;
  method: "GET" | "POST";
  authMode: AuthMode;
  httpStatus: number;
  latencyMs: number;
  cacheHit: boolean;
  payload: unknown;
  now?: () => Date;
}

export function buildTrace(input: BuildTraceInput): InspectorTrace {
  return {
    endpoint: sanitizeUrl(input.endpoint),
    method: input.method,
    authMode: input.authMode,
    httpStatus: input.httpStatus,
    latencyMs: input.latencyMs,
    cacheHit: input.cacheHit,
    timestamp: (input.now ?? (() => new Date()))().toISOString(),
    sanitizedPayload: sanitizeForTrace(input.payload),
  };
}
