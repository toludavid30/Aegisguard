import { formatUsdc, parseUsdc } from "@/onchain-money";

/** Parses what a user typed into a 6-decimal USDC amount in base units, or undefined when it is not a usable amount. */
export function tryParseUsdc(text: string): bigint | undefined {
  const trimmed = text.trim().replaceAll(",", "");
  if (trimmed === "" || !/^\d*\.?\d*$/.test(trimmed) || trimmed === ".") return undefined;
  try {
    const amount = parseUsdc(trimmed);
    return amount > 0n ? amount : undefined;
  } catch {
    return undefined;
  }
}

/** Base units to a readable amount with thousands separators and at least two decimals. */
export function showUsdc(units: bigint | undefined): string {
  if (units === undefined) return "…";
  const [whole = "0", fraction = ""] = formatUsdc(units).split(".");
  return `${BigInt(whole).toLocaleString("en-US")}.${fraction.padEnd(2, "0")}`;
}

/** Formats an 18-decimal (or other) token amount for display: up to `digits` decimals, no trailing zeros. */
export function showToken(units: bigint | undefined, decimals: number, digits = 6): string {
  if (units === undefined) return "…";
  const base = 10n ** BigInt(decimals);
  const whole = units / base;
  const fraction = (units % base).toString().padStart(decimals, "0").slice(0, digits).replace(/0+$/, "");
  return fraction ? `${whole.toLocaleString("en-US")}.${fraction}` : whole.toLocaleString("en-US");
}
