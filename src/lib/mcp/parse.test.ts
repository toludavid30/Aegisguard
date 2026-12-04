import { describe, expect, it } from "vitest";
import derivatives from "./__fixtures__/derivatives.json";
import globalMetrics from "./__fixtures__/global-metrics.json";
import onchain from "./__fixtures__/onchain.weth.json";
import quotes from "./__fixtures__/quotes.weth.json";
import searchEmpty from "./__fixtures__/search.empty.json";
import search from "./__fixtures__/search.weth.json";
import { parseHumanNumber } from "./parse";
import { derivativesSchema, globalMetricsSchema, onchainMetricsSchema, quotesSchema, searchSchema } from "./tools";

describe("parseHumanNumber", () => {
  it("reads the server's formatted figures", () => {
    expect(parseHumanNumber("2.09 T")).toBe(2.09e12);
    expect(parseHumanNumber("20.84 M")).toBe(20_840_000);
    expect(parseHumanNumber("301.71 B")).toBe(301.71e9);
    expect(parseHumanNumber("425,140.12")).toBe(425_140.12);
    expect(parseHumanNumber("+2.13%")).toBe(2.13);
    expect(parseHumanNumber("-19.6%")).toBe(-19.6);
    expect(parseHumanNumber("0")).toBe(0);
    expect(parseHumanNumber("0.0070223")).toBe(0.0070223);
    expect(parseHumanNumber(12)).toBe(12);
  });

  it("returns NaN for anything it does not recognise, so callers fail closed", () => {
    for (const bad of ["", "n/a", "12 apples", "1e9", "Infinity", "NaN", "$$5", null, undefined, {}, [], Number.POSITIVE_INFINITY]) {
      expect(Number.isNaN(parseHumanNumber(bad as never)), String(bad)).toBe(true);
    }
  });
});

describe("tool result schemas accept the real recorded replies", () => {
  it("search, quotes, global metrics, derivatives and holder metrics", () => {
    expect(searchSchema.parse(search)[0]?.id).toBe(2396);
    expect(searchSchema.parse(searchEmpty)).toEqual([]);
    expect(quotesSchema.parse(quotes)[0]?.price).toBeGreaterThan(0);
    expect(parseHumanNumber(globalMetricsSchema.parse(globalMetrics).market_size.total_crypto_market_cap_usd.current)).toBeGreaterThan(1e12);
    expect(parseHumanNumber(derivativesSchema.parse(derivatives).btc_liquidations.total_usd_1h.total)).toBeGreaterThanOrEqual(0);
    expect(onchainMetricsSchema.parse(onchain).circulatingSupplyDistribution.whales.percentOfSupply).toBeGreaterThan(0);
  });

  it("rejects a quote with a non-numeric price and a whale share over 100", () => {
    expect(quotesSchema.safeParse([{ ...(quotes as unknown[])[0] as object, price: "1700" }]).success).toBe(false);
    const bad = JSON.parse(JSON.stringify(onchain)) as { circulatingSupplyDistribution: { whales: { percentOfSupply: number } } };
    bad.circulatingSupplyDistribution.whales.percentOfSupply = 140;
    expect(onchainMetricsSchema.safeParse(bad).success).toBe(false);
  });
});
