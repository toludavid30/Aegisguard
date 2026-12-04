import { describe, expect, it } from "vitest";
import type { SecurityDetail, SecurityItem } from "@/lib/cmc/endpoints/securityDetail";
import { FIXTURES, loadSecurity } from "@/test/cmc-loaders";
import { FLAGS, mapSecurityToFlags } from "./flags";

function detail(hits: SecurityItem[], hasCoverage = true): SecurityDetail {
  return { securityLevel: "caution", hasCoverage, items: hits, hits: hits.filter((i) => i.isHit) };
}
const hit = (riskCode: string | undefined, riskyLevel = "y"): SecurityItem => ({ code: `${riskCode ?? "x"} found`, riskCode, riskyLevel, isHit: true });

describe("mapSecurityToFlags (D6)", () => {
  it("maps real CMC scans: WETH clean, KOODOG proxy/upgradeable, BRETT no coverage", async () => {
    expect(mapSecurityToFlags(await loadSecurity(FIXTURES.security.weth))).toEqual({ flags: 0, hasCoverage: true, unmappedHits: [] });
    expect(mapSecurityToFlags(await loadSecurity(FIXTURES.security.koodog))).toEqual({
      flags: FLAGS.PROXY_UPGRADEABLE,
      hasCoverage: true,
      unmappedHits: [],
    });
    expect(mapSecurityToFlags(await loadSecurity(FIXTURES.security.brett))).toEqual({
      flags: FLAGS.DATA_UNAVAILABLE,
      hasCoverage: false,
      unmappedHits: [],
    });
  });

  it("keeps the D6 bit layout", () => {
    expect(FLAGS).toEqual({
      HONEYPOT: 0x01,
      MINTABLE: 0x02,
      SELL_TAX: 0x04,
      HIDDEN_OWNER: 0x08,
      PROXY_UPGRADEABLE: 0x10,
      HIGH_BUY_TAX: 0x20,
      RESERVED: 0x40,
      DATA_UNAVAILABLE: 0x80,
    });
  });

  it("maps each documented risk code to its bit", () => {
    const cases: Array<[string, number]> = [
      ["honeypot", FLAGS.HONEYPOT],
      ["mintable", FLAGS.MINTABLE],
      ["unusual_sell_tax", FLAGS.SELL_TAX],
      ["unusual_buy_tax", FLAGS.HIGH_BUY_TAX],
      ["upgradeable", FLAGS.PROXY_UPGRADEABLE],
      ["hidden_owner", FLAGS.HIDDEN_OWNER],
    ];
    for (const [code, bit] of cases) expect(mapSecurityToFlags(detail([hit(code)])).flags).toBe(bit);
  });

  it("folds scam and trading-restriction families into existing bits instead of ignoring them", () => {
    for (const code of ["scam", "rug_pull", "fake_token", "sell_all_forbidden", "malicious_creator"]) {
      expect(mapSecurityToFlags(detail([hit(code)])).flags).toBe(FLAGS.HONEYPOT);
    }
    for (const code of ["blacklist_function", "pausable_transfer", "tax_modifiable"]) {
      expect(mapSecurityToFlags(detail([hit(code)])).flags).toBe(FLAGS.HIDDEN_OWNER);
    }
  });

  it("combines multiple hits with OR and never sets the reserved bit", () => {
    const { flags } = mapSecurityToFlags(detail([hit("mintable"), hit("upgradeable"), hit("unusual_buy_tax")]));
    expect(flags).toBe(FLAGS.MINTABLE | FLAGS.PROXY_UPGRADEABLE | FLAGS.HIGH_BUY_TAX);
    expect(flags & FLAGS.RESERVED).toBe(0);
  });

  it("treats a red-rated unknown code as critical and reports every unmapped hit", () => {
    const red = mapSecurityToFlags(detail([hit("brand_new_risk", "r")]));
    expect(red.flags).toBe(FLAGS.HONEYPOT);
    expect(red.unmappedHits).toEqual(["brand_new_risk"]);

    const yellow = mapSecurityToFlags(detail([hit("brand_new_risk", "y"), hit(undefined, "y")]));
    expect(yellow.flags).toBe(0);
    expect(yellow.unmappedHits).toHaveLength(2);
  });

  it("ignores informational codes", () => {
    const result = mapSecurityToFlags(detail([hit("contract_not_renounced"), hit("low_liquidity"), hit("antiwhale")]));
    expect(result).toEqual({ flags: 0, hasCoverage: true, unmappedHits: [] });
  });

  it("sets 0x80 whenever coverage is missing, even if hits somehow exist", () => {
    expect(mapSecurityToFlags(detail([hit("mintable")], false)).flags).toBe(FLAGS.DATA_UNAVAILABLE);
  });
});
