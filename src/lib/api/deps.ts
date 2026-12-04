import "server-only";
import type { Address } from "viem";
import { getCmcClient, type CmcResult } from "@/lib/cmc/client";
import { fetchHolderTagCount, type HolderTagCount } from "@/lib/cmc/endpoints/holderTagCount";
import { fetchHoldersList, type Holder, type HolderTag } from "@/lib/cmc/endpoints/holdersList";
import {
  fetchLiquidationsByCrypto,
  fetchLiquidationTotals,
  type AssetLiquidation,
  type LiquidationTotals,
} from "@/lib/cmc/endpoints/liquidations";
import { fetchSecurityDetail, type SecurityDetail } from "@/lib/cmc/endpoints/securityDetail";
import { fetchTokenPools, type TokenPool } from "@/lib/cmc/endpoints/tokenPools";
import { BASE_SEPOLIA_CHAIN_ID } from "@/lib/contracts/addresses";
import { getExecutionPublicClient, getVerifierAddress, readUserNonce } from "@/lib/contracts/client";
import { checkRateLimit, type RateLimitResult } from "@/lib/rate-limit";
import { getAttestationSigner, type AttestationSigner } from "@/lib/risk/signer";

/** Every CMC read the routes need. Routes depend on this interface so tests can supply real-shaped fixtures. */
export interface CmcData {
  holders(token: Address, tag: HolderTag): Promise<CmcResult<Holder[]>>;
  tagCount(token: Address): Promise<CmcResult<HolderTagCount[]>>;
  security(token: Address): Promise<CmcResult<SecurityDetail>>;
  pools(token: Address): Promise<CmcResult<TokenPool[]>>;
  liquidations(): Promise<CmcResult<LiquidationTotals>>;
  liquidationsByCrypto(symbols: string[]): Promise<CmcResult<AssetLiquidation[]>>;
}

export interface ApiDeps {
  cmc: CmcData;
  readNonce(user: Address): Promise<bigint>;
  signer(): AttestationSigner;
  executionChainId: number;
  verifier(): Address;
  rateLimit(scope: string, identifier: string, limit: number, windowSec: number): Promise<RateLimitResult>;
  /** Wall clock in epoch milliseconds. */
  now(): number;
}

/** Production wiring. Everything is resolved lazily so importing a route never reads env or opens a connection. */
export function createDefaultDeps(): ApiDeps {
  const client = () => getCmcClient();
  return {
    cmc: {
      holders: (token, tag) => fetchHoldersList(client(), { tokenAddress: token, tag }),
      tagCount: (token) => fetchHolderTagCount(client(), token),
      security: (token) => fetchSecurityDetail(client(), token),
      pools: (token) => fetchTokenPools(client(), { tokenAddress: token }),
      liquidations: () => fetchLiquidationTotals(client()),
      liquidationsByCrypto: (symbols) => fetchLiquidationsByCrypto(client(), { symbols }),
    },
    readNonce: (user) => readUserNonce(getExecutionPublicClient(), user),
    signer: getAttestationSigner,
    executionChainId: BASE_SEPOLIA_CHAIN_ID,
    verifier: getVerifierAddress,
    rateLimit: (scope, identifier, limit, windowSec) => checkRateLimit({ scope, identifier, limit, windowSec }),
    now: () => Date.now(),
  };
}
