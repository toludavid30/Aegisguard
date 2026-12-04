/** Pure helpers for the Phase 2 integration script (percentiles, leak scan). Kept apart so they are unit tested. */

/** Nearest-rank percentile of `values` (0 < p <= 100). Throws on an empty list. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) throw new Error("percentile of an empty list");
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] as number;
}

const SECRET_ENV_NAMES = [
  "CMC_PRO_API_KEY",
  "RELAYER_PRIVATE_KEY",
  "DEPLOYER_PRIVATE_KEY",
  "BASESCAN_API_KEY",
  "BASE_SEPOLIA_RPC_URL",
  "BASE_MAINNET_RPC_URL",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
] as const;

/** Secret values currently set in `env`, paired with their names. Values shorter than 8 characters are ignored. */
export function secretValues(env: Record<string, string | undefined>): Array<{ name: string; value: string }> {
  const found: Array<{ name: string; value: string }> = [];
  for (const name of SECRET_ENV_NAMES) {
    const value = env[name];
    if (value && value.length >= 8) found.push({ name, value });
  }
  return found;
}

/** Names of every secret whose value, or a key-shaped string, appears in `body`. Never returns a value. */
export function findLeaks(body: string, secrets: ReadonlyArray<{ name: string; value: string }>): string[] {
  const leaks = secrets.filter((s) => body.includes(s.value)).map((s) => s.name);
  if (/x-cmc_pro_api_key/i.test(body)) leaks.push("x-cmc_pro_api_key header name");
  if (/payment-signature/i.test(body)) leaks.push("payment-signature header name");
  if (/(private|secret)[^\n]{0,40}0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/i.test(body)) leaks.push("private-key shaped value");
  return [...new Set(leaks)];
}
