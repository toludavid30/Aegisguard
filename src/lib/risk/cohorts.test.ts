import { describe, expect, it } from "vitest";
import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import { computeCohortShares } from "./cohorts";

function holder(address: string, percent: number, tags: string[] = []): Holder {
  return { address, percent, tags } as Holder;
}

describe("computeCohortShares", () => {
  it("classifies by tag precedence and reports the remainder as retail and other", () => {
    const all = [
      holder("0xA", 30, ["tag_lp_contract"]),
      holder("0xB", 10, ["tag_whale"]),
      holder("0xC", 5, ["tag_smart_money", "tag_whale"]),
      holder("0xD", 2),
      holder("0xDev", 3, ["tag_dev"]),
    ];
    const shares = computeCohortShares(all, [holder("0xDev", 3)], [holder("0xS", 4), holder("0xdev", 3)]);
    expect(shares.contracts).toBe(30);
    expect(shares.whales).toBe(10);
    expect(shares.smartMoney).toBe(5);
    expect(shares.dev).toBe(3);
    expect(shares.snipers).toBe(4); // a wallet that is both dev and sniper counts once, as dev
    expect(shares.retail).toBeCloseTo(100 - 30 - 10 - 5 - 3 - 4, 6);
    expect(shares.implausible).toBe(false);
  });

  it("returns all supply as retail and other when nothing is tagged", () => {
    const shares = computeCohortShares([holder("0xA", 1)], [], []);
    expect(shares).toMatchObject({ smartMoney: 0, whales: 0, contracts: 0, snipers: 0, dev: 0, retail: 100 });
  });

  it("flags implausible data instead of trusting it", () => {
    expect(computeCohortShares([holder("0xA", 105.5)], [], []).implausible).toBe(true);
    expect(computeCohortShares([holder("0xA", 60), holder("0xB", 45)], [], []).implausible).toBe(true);
  });

  it("never lets retail go negative", () => {
    const shares = computeCohortShares([holder("0xA", 99)], [holder("0xDev", 5)], []);
    expect(shares.retail).toBeGreaterThanOrEqual(0);
  });
});
