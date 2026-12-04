import type { Address } from "viem";
import { tryParseUsdc } from "@/lib/swap/amount";

export const MAX_GRANT_SECONDS = 30 * 24 * 60 * 60; // AgentBudgetGuard.MAX_DURATION
export const DURATION_OPTIONS = [
  { label: "1 hour", seconds: 3_600 },
  { label: "6 hours", seconds: 21_600 },
  { label: "24 hours", seconds: 86_400 },
] as const;

export interface GrantFormInput {
  agent: Address;
  token: Address;
  totalUsdc: string;
  perTxUsdc: string;
  durationSec: number;
}

export type GrantFormResult =
  | { ok: true; value: { agent: Address; token: Address; totalBudget: bigint; maxPerTx: bigint; durationSec: bigint } }
  | { ok: false; error: string };

/** Mirrors `AgentBudgetGuard.grantAgentBudget`'s own checks so a bad form never costs a wallet prompt. */
export function buildGrantInput(input: GrantFormInput): GrantFormResult {
  const total = tryParseUsdc(input.totalUsdc);
  const perTx = tryParseUsdc(input.perTxUsdc);
  if (total === undefined) return { ok: false, error: "Enter a total budget above 0 USDC." };
  if (perTx === undefined) return { ok: false, error: "Enter a per-swap cap above 0 USDC." };
  if (perTx > total) return { ok: false, error: "The per-swap cap cannot be larger than the total budget." };
  if (!Number.isInteger(input.durationSec) || input.durationSec <= 0 || input.durationSec > MAX_GRANT_SECONDS) {
    return { ok: false, error: "Choose a duration between 1 second and 30 days." };
  }
  return { ok: true, value: { agent: input.agent, token: input.token, totalBudget: total, maxPerTx: perTx, durationSec: BigInt(input.durationSec) } };
}

/** "58m 12s left", "2h 05m left", or "Expired". */
export function formatCountdown(expiresAt: bigint, nowSec: bigint): string {
  const left = expiresAt - nowSec;
  if (left < 0n) return "Expired";
  const total = Number(left);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m left`;
  if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s left`;
  return `${s}s left`;
}

/** Remaining budget as a whole percent for the progress bar, clamped to 0-100. */
export function remainingPercent(total: bigint, spent: bigint): number {
  if (total <= 0n) return 0;
  const remaining = total > spent ? total - spent : 0n;
  return Number((remaining * 100n) / total);
}
