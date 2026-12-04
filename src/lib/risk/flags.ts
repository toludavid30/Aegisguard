import type { SecurityDetail, SecurityItem } from "@/lib/cmc/endpoints/securityDetail";

/** `criticalRiskFlags` layout (Locked Decision D6). Must stay in sync with `RiskTypes.sol`. */
export const FLAGS = {
  HONEYPOT: 0x01,
  MINTABLE: 0x02,
  SELL_TAX: 0x04,
  HIDDEN_OWNER: 0x08,
  PROXY_UPGRADEABLE: 0x10,
  HIGH_BUY_TAX: 0x20,
  RESERVED: 0x40,
  DATA_UNAVAILABLE: 0x80,
} as const;

/** Bits the score treats as critical (+40) versus medium (+15 each). */
export const FLAG_MASKS = {
  CRITICAL: FLAGS.HONEYPOT | FLAGS.MINTABLE | FLAGS.SELL_TAX,
  MEDIUM: FLAGS.HIDDEN_OWNER | FLAGS.PROXY_UPGRADEABLE | FLAGS.HIGH_BUY_TAX,
} as const;

/**
 * CMC `securityItems[].riskCode` to flag bit. Codes were taken from live scans (memory.md, CMC Schema Notes).
 * D6 has no bit for several families, so they fold into the nearest bit rather than being ignored:
 *  - 0x01 covers "cannot exit or known scam": honeypot, sell_all_forbidden, scam, fake_token, rug_pull, hack,
 *    malicious_creator, selfdestruct, gas_abuse, spam.
 *  - 0x08 covers owner privileges: hidden_owner (never observed live), blacklist_function, whitelist_function,
 *    pausable_transfer, tax_modifiable, cooldown_function, unverified_contract.
 * `contract_not_renounced`, `antiwhale` and `low_liquidity` are informational here (pool depth has its own check).
 */
const RISK_CODE_TO_FLAG: Readonly<Record<string, number>> = {
  honeypot: FLAGS.HONEYPOT,
  sell_all_forbidden: FLAGS.HONEYPOT,
  scam: FLAGS.HONEYPOT,
  fake_token: FLAGS.HONEYPOT,
  rug_pull: FLAGS.HONEYPOT,
  hack: FLAGS.HONEYPOT,
  malicious_creator: FLAGS.HONEYPOT,
  selfdestruct: FLAGS.HONEYPOT,
  gas_abuse: FLAGS.HONEYPOT,
  spam: FLAGS.HONEYPOT,
  mintable: FLAGS.MINTABLE,
  unusual_sell_tax: FLAGS.SELL_TAX,
  hidden_owner: FLAGS.HIDDEN_OWNER,
  blacklist_function: FLAGS.HIDDEN_OWNER,
  whitelist_function: FLAGS.HIDDEN_OWNER,
  pausable_transfer: FLAGS.HIDDEN_OWNER,
  tax_modifiable: FLAGS.HIDDEN_OWNER,
  cooldown_function: FLAGS.HIDDEN_OWNER,
  unverified_contract: FLAGS.HIDDEN_OWNER,
  upgradeable: FLAGS.PROXY_UPGRADEABLE,
  unusual_buy_tax: FLAGS.HIGH_BUY_TAX,
};

const INFORMATIONAL_CODES: ReadonlySet<string> = new Set(["contract_not_renounced", "antiwhale", "low_liquidity"]);

/** CMC marks the highest severity with a red level. Seen so far: `g` (green) and `y` (yellow). */
const RED_LEVEL = "r";

export interface FlagResult {
  /** The attested `criticalRiskFlags` byte. `0x80` means CMC has no security scan for the token. */
  flags: number;
  hasCoverage: boolean;
  /** Hit items that could not be mapped to a bit (kept for the inspector, never silently dropped). */
  unmappedHits: string[];
}

function labelOf(item: SecurityItem): string {
  return item.riskCode ?? item.code;
}

/**
 * Maps a CMC security scan to the D6 bitmask. No scan (no items) sets `0x80`: unknown is never "clean"
 * (rules.md §2.3). A hit with an unrecognised code is mapped to critical only if CMC rates it red.
 */
export function mapSecurityToFlags(security: SecurityDetail): FlagResult {
  if (!security.hasCoverage) {
    return { flags: FLAGS.DATA_UNAVAILABLE, hasCoverage: false, unmappedHits: [] };
  }
  let flags = 0;
  const unmappedHits: string[] = [];
  for (const item of security.hits) {
    const code = item.riskCode;
    const bit = code === undefined ? undefined : RISK_CODE_TO_FLAG[code];
    if (bit !== undefined) {
      flags |= bit;
    } else if (item.riskyLevel === RED_LEVEL) {
      flags |= FLAGS.HONEYPOT;
      unmappedHits.push(labelOf(item));
    } else if (code === undefined || !INFORMATIONAL_CODES.has(code)) {
      unmappedHits.push(labelOf(item));
    }
  }
  return { flags, hasCoverage: true, unmappedHits };
}
