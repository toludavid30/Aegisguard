/**
 * Faucet rate limit. The mock tokens have an open `mint`, so nothing on-chain can stop a determined caller; this guard
 * keeps the UI honest and stops accidental double clicks. It is stored per wallet address in the browser.
 */

export const FAUCET_COOLDOWN_MS = 5 * 60 * 1000;
const KEY_PREFIX = "aegisguard.faucet.";

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface FaucetStatus {
  ready: boolean;
  retryInMs: number;
}

export function faucetStatus(store: KeyValueStore, address: string, now: number): FaucetStatus {
  const raw = store.getItem(KEY_PREFIX + address.toLowerCase());
  const last = raw === null ? Number.NaN : Number(raw);
  if (!Number.isFinite(last) || last > now) return { ready: true, retryInMs: 0 };
  const retryInMs = Math.max(0, last + FAUCET_COOLDOWN_MS - now);
  return { ready: retryInMs === 0, retryInMs };
}

export function markFaucetUsed(store: KeyValueStore, address: string, now: number): void {
  store.setItem(KEY_PREFIX + address.toLowerCase(), String(now));
}

export function formatCooldown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s` : `${seconds}s`;
}
