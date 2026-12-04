/**
 * Client-side redaction for the API Inspector Drawer (defense in depth). The server already sanitises every trace
 * (rules.md §3.5); this independent pass runs again before anything is stored or rendered in the browser.
 */
export const REDACTED = "[REDACTED]";

const SENSITIVE_KEY =
  /api[_-]?key|authorization|cookie|secret|private|password|mnemonic|pro_api|x-api|bearer|access[_-]?token|rpc[_-]?token|credential|passphrase|seed/i;

// Key-shaped values. 0x-prefixed hashes and addresses are public onchain data and stay readable.
const KEY_LIKE_VALUE: readonly RegExp[] = [
  /(?<![0-9a-fA-Fx])[0-9a-fA-F]{32}(?![0-9a-fA-F])/g,
  /\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:sk|pk|api|key|tok)[_-][A-Za-z0-9_-]{16,}\b/gi,
];

const MAX_DEPTH = 12;

function redactTokens(value: string): string {
  let out = value;
  for (const pattern of KEY_LIKE_VALUE) out = out.replace(pattern, REDACTED);
  return out;
}

/** Redacts key-shaped values, including opaque tokens inside any URL that appears in the text. */
export function redactString(value: string): string {
  return redactTokens(value.replace(/https?:\/\/[^\s"'<>)]+/g, (url) => redactUrl(url)));
}

/** Masks sensitive query values and opaque token-looking path segments (RPC URLs embed their key in the path). */
export function redactUrl(url: string): string {
  const queryIndex = url.indexOf("?");
  const rawPath = queryIndex === -1 ? url : url.slice(0, queryIndex);
  const path = rawPath
    .split("/")
    .map((segment) => (/^[A-Za-z0-9_-]{24,}$/.test(segment) && !segment.startsWith("0x") ? REDACTED : segment))
    .join("/");
  if (queryIndex === -1) return redactTokens(path);
  const query = url
    .slice(queryIndex + 1)
    .split("&")
    .map((pair) => {
      const eq = pair.indexOf("=");
      if (eq === -1) return redactTokens(pair);
      const name = pair.slice(0, eq);
      let decoded = name;
      try {
        decoded = decodeURIComponent(name);
      } catch {
        // keep the raw name
      }
      return SENSITIVE_KEY.test(decoded) ? `${name}=${REDACTED}` : `${name}=${redactTokens(pair.slice(eq + 1))}`;
    })
    .join("&");
  return `${redactTokens(path)}?${query}`;
}

/** Deep copy with sensitive keys masked and key-shaped strings replaced. Safe on cycles and deep trees. */
export function redactDeep(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === "string") return redactString(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[TRUNCATED]";
  if (seen.has(value)) return "[CIRCULAR]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactDeep(inner, depth + 1, seen);
  }
  return out;
}
