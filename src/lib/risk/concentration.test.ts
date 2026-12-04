import { describe, expect, it } from "vitest";
import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import { FIXTURES, loadHolders } from "@/test/cmc-loaders";
import { computeConcentration, computeDevSniperPct } from "./concentration";

const holder = (address: string, percent: number, tags: string[] = []): Holder => ({ address, percent, tags });

describe("computeConcentration: contract exclusion safeguards (D11)", () => {
  it("safeguard 1 and 2: excludes only tagged contracts and returns BOTH numbers (real WETH data)", async () => {
    const result = computeConcentration(await loadHolders(FIXTURES.holders.weth));
    expect(result.rawTop10Pct).toBeGreaterThan(60);
    expect(result.nonContractTop10Pct).toBeLessThan(result.rawTop10Pct);
    expect(result.excludedContractCount).toBeGreaterThan(0);
    expect(result.excludedContractPct).toBeGreaterThan(40);
    expect(result.implausible).toBe(false);
  });

  it("safeguard 3: an unlabeled holder always counts, even when it is large", () => {
    const result = computeConcentration([
      holder("0xa1", 60, []), // could be a contract, but CMC does not say so
      holder("0xa2", 20, ["tag_lp_contract"]),
      holder("0xa3", 5, ["tag_whale"]),
    ]);
    expect(result.nonContractTop10Pct).toBe(65);
    expect(result.excludedContractPct).toBe(20);
  });

  it("does not exclude holders whose contract tag is absent or merely related", () => {
    const result = computeConcentration([holder("0xa1", 30, ["tag_whale", "tag_smart_money"]), holder("0xa2", 10, ["tag_dev"])]);
    expect(result.nonContractTop10Pct).toBe(40);
    expect(result.excludedContractCount).toBe(0);
  });

  it("takes the top ten non-contract holders, not the top ten minus contracts", () => {
    const rows = [
      holder("0xc1", 40, ["tag_smart_contract"]),
      ...Array.from({ length: 12 }, (_, i) => holder(`0x${(i + 1).toString(16).padStart(40, "0")}`, 2)),
    ];
    const result = computeConcentration(rows);
    expect(result.rawTop10Pct).toBe(40 + 9 * 2);
    expect(result.nonContractTop10Pct).toBe(20); // ten holders of 2% each
  });

  it("sorts defensively, so input order cannot change the result", () => {
    const rows = [holder("0xa", 1), holder("0xb", 30), holder("0xc", 5)];
    expect(computeConcentration(rows)).toEqual(computeConcentration([...rows].reverse()));
  });

  it("flags implausible data: a row above 100% or rows summing past 100%", () => {
    expect(computeConcentration([holder("0xa", 105.5)]).implausible).toBe(true);
    expect(computeConcentration([holder("0xa", 60), holder("0xb", 50)]).implausible).toBe(true);
    expect(computeConcentration([holder("0xa", 60), holder("0xb", 40.3)]).implausible).toBe(false); // within tolerance
  });

  it("handles a token with no holders", () => {
    expect(computeConcentration([])).toMatchObject({ rawTop10Pct: 0, nonContractTop10Pct: 0, holdersConsidered: 0, implausible: false });
  });
});

describe("computeDevSniperPct", () => {
  it("counts a wallet tagged both dev and sniper only once", () => {
    expect(computeDevSniperPct([holder("0xAA", 4)], [holder("0xaa", 4), holder("0xbb", 6)])).toBe(10);
  });

  it("is zero for empty cohorts, which CMC reports as data: {}", () => {
    expect(computeDevSniperPct([], [])).toBe(0);
  });
});
