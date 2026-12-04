/** Test-only: ApiDeps backed by the real client and adapters over a fetch that serves recorded CMC fixtures. */
import type { Address, Hex } from "viem";
import { TtlCache } from "@/lib/cache/lru";
import { CmcClient } from "@/lib/cmc/client";
import { fetchHolderTagCount } from "@/lib/cmc/endpoints/holderTagCount";
import { fetchHoldersList } from "@/lib/cmc/endpoints/holdersList";
import { fetchLiquidationsByCrypto, fetchLiquidationTotals } from "@/lib/cmc/endpoints/liquidations";
import { fetchSecurityDetail } from "@/lib/cmc/endpoints/securityDetail";
import { fetchTokenPools } from "@/lib/cmc/endpoints/tokenPools";
import errorPlan from "@/lib/cmc/__fixtures__/error.plan-1006.json";
import holdersEmptyTag from "@/lib/cmc/__fixtures__/holders.empty-tag.json";
import holdersKoodog from "@/lib/cmc/__fixtures__/holders.koodog.all.json";
import holdersWeth from "@/lib/cmc/__fixtures__/holders.weth.all.json";
import liquidationsByCrypto from "@/lib/cmc/__fixtures__/liquidations.by-crypto.json";
import liquidationsTotal from "@/lib/cmc/__fixtures__/liquidations.total.json";
import poolsKoodog from "@/lib/cmc/__fixtures__/pools.koodog.json";
import poolsWeth from "@/lib/cmc/__fixtures__/pools.weth.json";
import securityBrett from "@/lib/cmc/__fixtures__/security.brett-no-coverage.json";
import securityKoodog from "@/lib/cmc/__fixtures__/security.koodog.json";
import securityWeth from "@/lib/cmc/__fixtures__/security.weth.json";
import type { ApiDeps } from "@/lib/api/deps";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import { createAttestationSigner } from "@/lib/risk/signer";
import { jsonResponse } from "./fake-fetch";

export const WETH_MAINNET = "0x4200000000000000000000000000000000000006";
export const KOODOG_MAINNET = "0x959cab61a105607a344af2ae1f5621b8bd9b2e30";
export const NOW_MS = Date.UTC(2026, 10, 28, 12, 0, 0);
/** A throwaway signing key for tests only; it has never held funds and is not a secret. */
const TEST_SIGNER_KEY = `0x${"ab".repeat(32)}` as Hex;

export interface FixtureRoutes {
  /** Responses by `METHOD path` (without query). A function receives the parsed request. */
  [route: string]: ((request: { url: URL; body: Record<string, unknown> }) => Response) | undefined;
}

function holdersFor(token: string, tag: string): unknown {
  if (tag !== "tag_all") return holdersEmptyTag;
  return token.toLowerCase() === KOODOG_MAINNET ? holdersKoodog : holdersWeth;
}

/** Default routing: WETH and KOODOG serve their recorded fixtures; tag_count answers like the real 1006 plan error. */
export function defaultRoutes(): FixtureRoutes {
  return {
    "POST /v1/dex/holders/list": ({ body }) => jsonResponse(holdersFor(String(body.tokenAddress), String(body.tag))),
    "GET /v1/dex/holders/tag_count": () => jsonResponse(errorPlan, 403),
    "GET /v1/dex/security/detail": ({ url }) => {
      const address = (url.searchParams.get("address") ?? "").toLowerCase();
      return jsonResponse(address === KOODOG_MAINNET ? securityKoodog : address === WETH_MAINNET ? securityWeth : securityBrett);
    },
    "GET /v1/dex/token/pools": ({ url }) =>
      jsonResponse((url.searchParams.get("address") ?? "").toLowerCase() === KOODOG_MAINNET ? poolsKoodog : poolsWeth),
    "GET /v5/derivatives/liquidations/quotes/latest": () => jsonResponse(liquidationsTotal),
    "GET /v5/derivatives/liquidations/cryptocurrency/list/latest": () => jsonResponse(liquidationsByCrypto),
  };
}

export interface FixtureDepsOptions {
  routes?: FixtureRoutes;
  nonce?: bigint | (() => Promise<bigint>);
  rateLimit?: ApiDeps["rateLimit"];
  now?: number;
  /** Called before every upstream request, like the shared CoinMarketCap budget. */
  gate?: (endpoint: string) => Promise<void>;
}

export function fixtureDeps(options: FixtureDepsOptions = {}): ApiDeps & { fetchedPaths: string[] } {
  const routes = { ...defaultRoutes(), ...options.routes };
  const fetchedPaths: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const url = new URL(String(input));
    const key = `${init.method ?? "GET"} ${url.pathname}`;
    fetchedPaths.push(key);
    const handler = routes[key];
    if (!handler) return jsonResponse({ status: { error_code: "500", error_message: `no fixture for ${key}` } }, 500);
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    return handler({ url, body });
  }) as typeof fetch;

  const client = new CmcClient({ apiKey: "test-key-not-real", fetchImpl, cache: new TtlCache(), timeoutMs: 500, retries: 0, ...(options.gate ? { gate: options.gate } : {}) });
  const verifier = baseSepoliaAddresses.CMCRiskVerifier as Address;
  const signer = createAttestationSigner(TEST_SIGNER_KEY);
  return {
    fetchedPaths,
    cmc: {
      holders: (token, tag) => fetchHoldersList(client, { tokenAddress: token, tag }),
      tagCount: (token) => fetchHolderTagCount(client, token),
      security: (token) => fetchSecurityDetail(client, token),
      pools: (token) => fetchTokenPools(client, { tokenAddress: token }),
      liquidations: () => fetchLiquidationTotals(client),
      liquidationsByCrypto: (symbols) => fetchLiquidationsByCrypto(client, { symbols }),
    },
    readNonce: async () => (typeof options.nonce === "function" ? options.nonce() : (options.nonce ?? 0n)),
    signer: () => signer,
    executionChainId: 84532,
    verifier: () => verifier,
    rateLimit: options.rateLimit ?? (async () => ({ allowed: true, remaining: 99, resetSec: 60 })),
    now: () => options.now ?? NOW_MS,
  };
}
