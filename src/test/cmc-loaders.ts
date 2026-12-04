/** Test-only: runs real CMC response fixtures through the production adapters. */
import { TtlCache } from "@/lib/cache/lru";
import { CmcClient } from "@/lib/cmc/client";
import { fetchHoldersList, type Holder } from "@/lib/cmc/endpoints/holdersList";
import { fetchLiquidationTotals, type LiquidationTotals } from "@/lib/cmc/endpoints/liquidations";
import { fetchSecurityDetail, type SecurityDetail } from "@/lib/cmc/endpoints/securityDetail";
import { fetchTokenPools, type TokenPool } from "@/lib/cmc/endpoints/tokenPools";
import holdersEmptyTag from "@/lib/cmc/__fixtures__/holders.empty-tag.json";
import holdersKoodog from "@/lib/cmc/__fixtures__/holders.koodog.all.json";
import holdersWeth from "@/lib/cmc/__fixtures__/holders.weth.all.json";
import liquidationsTotal from "@/lib/cmc/__fixtures__/liquidations.total.json";
import poolsKoodog from "@/lib/cmc/__fixtures__/pools.koodog.json";
import poolsWeth from "@/lib/cmc/__fixtures__/pools.weth.json";
import securityBrett from "@/lib/cmc/__fixtures__/security.brett-no-coverage.json";
import securityKoodog from "@/lib/cmc/__fixtures__/security.koodog.json";
import securityWeth from "@/lib/cmc/__fixtures__/security.weth.json";
import { jsonResponse, sequenceFetch } from "./fake-fetch";

const WETH = "0x4200000000000000000000000000000000000006";

function clientFor(body: unknown): CmcClient {
  return new CmcClient({ apiKey: "k".repeat(8), fetchImpl: sequenceFetch(() => jsonResponse(body)), cache: new TtlCache(), timeoutMs: 50, retries: 0 });
}

export const FIXTURES = {
  holders: { weth: holdersWeth, koodog: holdersKoodog, empty: holdersEmptyTag },
  security: { weth: securityWeth, koodog: securityKoodog, brett: securityBrett },
  pools: { weth: poolsWeth, koodog: poolsKoodog },
} as const;

export async function loadHolders(body: unknown): Promise<Holder[]> {
  return (await fetchHoldersList(clientFor(body), { tokenAddress: WETH })).data;
}
export async function loadSecurity(body: unknown): Promise<SecurityDetail> {
  return (await fetchSecurityDetail(clientFor(body), WETH)).data;
}
export async function loadPools(body: unknown): Promise<TokenPool[]> {
  return (await fetchTokenPools(clientFor(body), { tokenAddress: WETH })).data;
}
export async function loadLiquidations(): Promise<LiquidationTotals> {
  return (await fetchLiquidationTotals(clientFor(liquidationsTotal))).data;
}
export { WETH };
