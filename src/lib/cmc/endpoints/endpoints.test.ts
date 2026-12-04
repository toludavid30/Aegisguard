import { describe, expect, it } from "vitest";
import { TtlCache } from "@/lib/cache/lru";
import { ApiError } from "@/lib/errors";
import { jsonResponse, sequenceFetch, type FakeFetch } from "@/test/fake-fetch";
import { CmcClient } from "@/lib/cmc/client";
import errorParam400 from "@/lib/cmc/__fixtures__/error.param-400.json";
import errorPlan1006 from "@/lib/cmc/__fixtures__/error.plan-1006.json";
import holdersBrettDev from "@/lib/cmc/__fixtures__/holders.brett.dev.json";
import holdersEmptyTag from "@/lib/cmc/__fixtures__/holders.empty-tag.json";
import holdersKoodog from "@/lib/cmc/__fixtures__/holders.koodog.all.json";
import holdersWeth from "@/lib/cmc/__fixtures__/holders.weth.all.json";
import liquidationsByCrypto from "@/lib/cmc/__fixtures__/liquidations.by-crypto.json";
import liquidationsTotal from "@/lib/cmc/__fixtures__/liquidations.total.json";
import pairsEmpty from "@/lib/cmc/__fixtures__/pairs-quotes.empty.json";
import pairsWeth from "@/lib/cmc/__fixtures__/pairs-quotes.weth-usdc-pool.json";
import poolsKoodog from "@/lib/cmc/__fixtures__/pools.koodog.json";
import poolsWeth from "@/lib/cmc/__fixtures__/pools.weth.json";
import securityBrett from "@/lib/cmc/__fixtures__/security.brett-no-coverage.json";
import securityKoodog from "@/lib/cmc/__fixtures__/security.koodog.json";
import securityWeth from "@/lib/cmc/__fixtures__/security.weth.json";
import { fetchHolderTagCount } from "./holderTagCount";
import { fetchHoldersList } from "./holdersList";
import { fetchLiquidationsByCrypto, fetchLiquidationTotals } from "./liquidations";
import { fetchPairsQuotes } from "./pairsQuotes";
import { fetchSecurityDetail } from "./securityDetail";
import { fetchTokenLiquidity } from "./tokenLiquidity";
import { fetchTokenPools } from "./tokenPools";

const WETH = "0x4200000000000000000000000000000000000006";
const KOODOG = "0x959cab61a105607a344af2ae1f5621b8bd9b2e30";
const okStatus = { timestamp: "2026-11-28T00:00:00.000Z", error_code: "0", error_message: "", elapsed: 1, credit_count: 1 };

function clientFor(body: unknown, httpStatus = 200): { client: CmcClient; fetchImpl: FakeFetch } {
  const fetchImpl = sequenceFetch(() => jsonResponse(body, httpStatus));
  return { client: new CmcClient({ apiKey: "k".repeat(8), fetchImpl, cache: new TtlCache(), timeoutMs: 50, retries: 0 }), fetchImpl };
}

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("expected a failure");
}

describe("holders/list", () => {
  it("parses a real response into numeric shares and tag lists", async () => {
    const { client, fetchImpl } = clientFor(holdersWeth);
    const { data, trace } = await fetchHoldersList(client, { tokenAddress: WETH.toUpperCase().replace("0X", "0x") });
    expect(data).toHaveLength(12);
    expect(data[0]).toMatchObject({ percent: 29.29931417, tags: ["tag_whale", "tag_smart_contract"] });
    expect(JSON.parse(fetchImpl.calls[0]?.init.body as string)).toEqual({ tokenAddress: WETH, platform: "base", tag: "tag_all" });
    expect(trace).toMatchObject({ method: "POST", endpoint: "/v1/dex/holders/list", httpStatus: 200 });
  });

  it("ignores tags whose flag is 0", async () => {
    const { client } = clientFor(holdersKoodog);
    const { data } = await fetchHoldersList(client, { tokenAddress: KOODOG });
    expect(data[0]?.tags).toEqual(["tag_whale"]);
  });

  it("returns an empty list when a tag has no holders (data is {})", async () => {
    const { client } = clientFor(holdersEmptyTag);
    expect((await fetchHoldersList(client, { tokenAddress: KOODOG, tag: "tag_dev" })).data).toEqual([]);
  });

  it("parses a dev-tagged holder", async () => {
    const { client } = clientFor(holdersBrettDev);
    expect((await fetchHoldersList(client, { tokenAddress: WETH, tag: "tag_dev" })).data[0]).toMatchObject({ percent: 0.00019907, tags: ["tag_dev"] });
  });

  it("rejects a non-numeric percent", async () => {
    const bad = { data: { holders: [{ walletAddress: "0xabc", percent: "abc" }] }, status: okStatus };
    expect((await failure(fetchHoldersList(clientFor(bad).client, { tokenAddress: WETH }))).code).toBe("UPSTREAM_SCHEMA");
  });

  it("rejects an unparseable tags string", async () => {
    const bad = { data: { holders: [{ walletAddress: "0xabc", percent: "1", tags: "not json" }] }, status: okStatus };
    expect((await failure(fetchHoldersList(clientFor(bad).client, { tokenAddress: WETH }))).code).toBe("UPSTREAM_SCHEMA");
  });

  it("rejects an invalid token address before any network call", async () => {
    const { client, fetchImpl } = clientFor(holdersWeth);
    expect((await failure(fetchHoldersList(client, { tokenAddress: "0x123" }))).code).toBe("VALIDATION");
    expect(fetchImpl.calls).toHaveLength(0);
  });
});

describe("security/detail", () => {
  it("reports coverage and no hits for a clean covered token", async () => {
    const { data } = await fetchSecurityDetail(clientFor(securityWeth).client, WETH);
    expect(data).toMatchObject({ securityLevel: "safe", hasCoverage: true });
    expect(data.items).toHaveLength(27);
    expect(data.hits).toEqual([]);
  });

  it("surfaces hit items with their risk codes", async () => {
    const { data } = await fetchSecurityDetail(clientFor(securityKoodog).client, KOODOG);
    expect(data.securityLevel).toBe("caution");
    expect(data.hits.map((h) => h.riskCode)).toEqual(["upgradeable"]);
    expect(data.buyTax).toBe(0);
    expect(data.sellTax).toBe(0);
  });

  it("reports no coverage when CMC has no scan for the token", async () => {
    const { data } = await fetchSecurityDetail(clientFor(securityBrett).client, WETH);
    expect(data).toMatchObject({ securityLevel: "unknown", hasCoverage: false, items: [], hits: [] });
  });

  it("treats an empty data array as no coverage, never as safe", async () => {
    const { data } = await fetchSecurityDetail(clientFor({ data: [], status: okStatus }).client, WETH);
    expect(data.hasCoverage).toBe(false);
  });

  it("rejects an item without isHit", async () => {
    const bad = { data: [{ securityLevel: "safe", securityItems: [{ code: "x" }] }], status: okStatus };
    expect((await failure(fetchSecurityDetail(clientFor(bad).client, WETH))).code).toBe("UPSTREAM_SCHEMA");
  });
});

describe("token/pools", () => {
  it("parses pool liquidity as numbers, deepest pool first", async () => {
    const { data } = await fetchTokenPools(clientFor(poolsWeth).client, { tokenAddress: WETH });
    expect(data).toHaveLength(3);
    expect(data[0]).toMatchObject({ exchange: "Uniswap v3 (Base)", token0: { symbol: "WETH" }, token1: { symbol: "USDC" } });
    expect(data[0]?.liquidityUsd).toBeGreaterThan(data[1]?.liquidityUsd ?? Infinity);
  });

  it("parses a thin pool", async () => {
    const { data } = await fetchTokenPools(clientFor(poolsKoodog).client, { tokenAddress: KOODOG });
    expect(data[0]?.liquidityUsd).toBeLessThan(50_000);
  });

  it("rejects a pool with a non-numeric liquidity", async () => {
    const bad = { data: [{ addr: "0x1", liqUsd: "n/a", t0: { addr: "0x2" }, t1: { addr: "0x3" } }], status: okStatus };
    expect((await failure(fetchTokenPools(clientFor(bad).client, { tokenAddress: WETH }))).code).toBe("UPSTREAM_SCHEMA");
  });
});

describe("pairs/quotes/latest", () => {
  it("parses a pool quote and queries by pool address", async () => {
    const { client, fetchImpl } = clientFor(pairsWeth);
    const { data } = await fetchPairsQuotes(client, ["0x6C561B446416E1A00E8E93E221854D6EA4171372"]);
    expect(data[0]).toMatchObject({ name: "WETH/USDC", dexSlug: "uniswap-v3-base", baseSymbol: "WETH", holders: null, securityScan: null });
    expect(data[0]?.priceUsd).toBeGreaterThan(0);
    expect(fetchImpl.calls[0]?.url).toContain("contract_address=0x6c561b446416e1a00e8e93e221854d6ea4171372");
    expect(fetchImpl.calls[0]?.url).toContain("aux=holders%2Csecurity_scan");
  });

  it("returns an empty list when CMC knows no such pair (a token address, for example)", async () => {
    expect((await fetchPairsQuotes(clientFor(pairsEmpty).client, [WETH])).data).toEqual([]);
  });
});

describe("derivatives liquidations", () => {
  it("parses global totals from the USD quote", async () => {
    const { data } = await fetchLiquidationTotals(clientFor(liquidationsTotal).client);
    expect(data.total1hUsd).toBeCloseTo(22_778_165.31, 1);
    expect(data.total24hUsd).toBeGreaterThan(data.total4hUsd);
    expect(data.lastUpdated).toBe("2026-11-28T07:16:00.000Z");
  });

  it("fails with NO_COVERAGE when there is no USD quote", async () => {
    const noUsd = { data: { quotes: [{ ...liquidationsTotal.data.quotes[0], symbol: "EUR" }] }, status: okStatus };
    expect((await failure(fetchLiquidationTotals(clientFor(noUsd).client))).code).toBe("NO_COVERAGE");
  });

  it("parses per-asset liquidations and upper-cases the symbol filter", async () => {
    const { client, fetchImpl } = clientFor(liquidationsByCrypto);
    const { data } = await fetchLiquidationsByCrypto(client, { symbols: ["btc", "eth", "sol"] });
    expect(data.map((a) => a.symbol)).toEqual(["BTC", "ETH", "SOL"]);
    expect(data[0]).toMatchObject({ name: "Bitcoin", rank: 1 });
    expect(fetchImpl.calls[0]?.url).toContain("symbol=BTC%2CETH%2CSOL");
  });

  it("rejects a liquidation quote with a missing amount", async () => {
    const bad = { data: { quotes: [{ symbol: "USD", total_liquidations_1h: 1 }] }, status: okStatus };
    expect((await failure(fetchLiquidationTotals(clientFor(bad).client))).code).toBe("UPSTREAM_SCHEMA");
  });
});

describe("real CMC error responses", () => {
  it("maps the plan-restricted 403 (error 1006) to UPSTREAM_4XX with the upstream code", async () => {
    const error = await failure(fetchHolderTagCount(clientFor(errorPlan1006, 403).client, WETH));
    expect(error).toMatchObject({ code: "UPSTREAM_4XX", details: { httpStatus: 403, upstreamCode: "1006" } });
  });

  it("maps the 'Parameter error' 400 to UPSTREAM_4XX", async () => {
    const error = await failure(fetchTokenLiquidity(clientFor(errorParam400, 400).client, { tokenAddress: WETH }));
    expect(error).toMatchObject({ code: "UPSTREAM_4XX", details: { httpStatus: 400, upstreamCode: "400" } });
  });
});

// These two endpoints could not be called live (plan restriction / persistent 400), so their tests use payloads
// built from CMC's published OpenAPI schema. Re-verify against live responses after the key is upgraded.
describe("doc-derived adapters (not live-verified)", () => {
  it("parses holders/tag_count items verbatim without interpreting them", async () => {
    const body = { data: { holders: [{ tag: "tag_dev", hc: "1", tb: "10", hr: "0.5" }], platformId: 199 }, status: okStatus };
    expect((await fetchHolderTagCount(clientFor(body).client, WETH)).data).toEqual([{ tag: "tag_dev", hc: "1", tb: "10", hr: "0.5" }]);
  });

  it("parses token-liquidity snapshots", async () => {
    const body = { data: [{ snapshotTime: 1795850000, liquidityUsd: 123.4, liquidity: 5 }], status: okStatus };
    const { client, fetchImpl } = clientFor(body);
    expect((await fetchTokenLiquidity(client, { tokenAddress: WETH, interval: "1h", limit: 3 })).data).toEqual([
      { snapshotTime: 1795850000, liquidityUsd: 123.4 },
    ]);
    expect(fetchImpl.calls[0]?.url).toContain("needLatest=true");
  });
});
