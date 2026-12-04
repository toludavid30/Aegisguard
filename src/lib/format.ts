/** Display formatting for the dApp screens. Pure and locale-stable (always en-US) so server and browser render identically. */

const COMPACT = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const WHOLE = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function fmtPct(value: number, digits = 1): string {
  return `${value.toFixed(digits)}%`;
}

/** Basis points as a percent: 1500 becomes "15.0%". */
export function fmtBps(bps: number): string {
  return fmtPct(bps / 100, 1);
}

export function fmtUsd(value: number): string {
  return `$${WHOLE.format(value)}`;
}

/** $22.8M, $150M, $1.2B. */
export function fmtUsdCompact(value: number): string {
  return `$${COMPACT.format(value)}`;
}

export function shortAddress(address: string): string {
  return address.length > 12 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
}
