/**
 * The MCP server formats many figures for humans ("2.09 T", "+2.13%", "425,140.12", "20.84 M"). These helpers turn them
 * back into numbers, and return NaN for anything they do not recognise so the caller can fail closed.
 */
const SUFFIX: Record<string, number> = { K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

export function parseHumanNumber(input: unknown): number {
  if (typeof input === "number") return Number.isFinite(input) ? input : Number.NaN;
  if (typeof input !== "string") return Number.NaN;
  const text = input.trim().replaceAll(",", "");
  const match = /^([+-]?)\$?(\d+(?:\.\d+)?)\s*([KMBT])?\s*%?$/i.exec(text);
  if (!match) return Number.NaN;
  const [, sign, digits, suffix] = match;
  // toPrecision drops binary float noise (2.09 * 1e12 is 2089999999999.9998) without changing real digits.
  const value = Number((Number(digits) * (suffix ? (SUFFIX[suffix.toUpperCase()] ?? 1) : 1)).toPrecision(15));
  return sign === "-" ? -value : value;
}
