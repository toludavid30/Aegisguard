import "server-only";

export type LogLevel = "debug" | "info" | "warn" | "error";

export const REDACTED = "[REDACTED]";
const SENSITIVE_KEY = /key|secret|private|authorization/i;
// A bare 32-byte hex string is almost certainly a private key.
const PRIVATE_KEY_VALUE = /0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/g;
const MAX_DEPTH = 8;

function redactString(value: string): string {
  return value.replace(PRIVATE_KEY_VALUE, REDACTED);
}

function redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactString(value);
  if (typeof value === "bigint") return value.toString();
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_DEPTH) return "[Truncated]";
  if (seen.has(value)) return "[Circular]";
  seen.add(value);

  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message) };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactValue(inner, depth + 1, seen);
  }
  return out;
}

/** Returns a deep copy of `fields` with sensitive keys and private-key-shaped values masked. */
export function redact(fields: Record<string, unknown>): Record<string, unknown> {
  const result = redactValue(fields, 0, new WeakSet());
  return result as Record<string, unknown>;
}

function write(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({
    ...redact(fields),
    level,
    message: redactString(message),
    timestamp: new Date().toISOString(),
  });
  const stream = level === "error" || level === "warn" ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
}

export const logger = {
  debug: (message: string, fields?: Record<string, unknown>) => write("debug", message, fields),
  info: (message: string, fields?: Record<string, unknown>) => write("info", message, fields),
  warn: (message: string, fields?: Record<string, unknown>) => write("warn", message, fields),
  error: (message: string, fields?: Record<string, unknown>) => write("error", message, fields),
};
