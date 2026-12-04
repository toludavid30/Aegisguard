"use client";

import { useCallback } from "react";
import type { Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { aegisGuardVaultAbi } from "@/lib/contracts/abis";
import { deployed, setPolicyRequest, type PolicyInput } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { useWriteFlow } from "./useWriteFlow";

/** The connected wallet's on-chain circuit breakers. `isSet` is false until `setPolicy` has been called once. */
export function usePolicy(user?: Address) {
  const { address } = useAccount();
  const owner = user ?? address;
  const query = useReadContract({
    address: deployed("AegisGuardVault"),
    abi: aegisGuardVaultAbi,
    functionName: "getPolicy",
    args: owner ? [owner] : undefined,
    chainId: EXECUTION_CHAIN.id,
    query: { enabled: owner !== undefined },
  });
  const policy: PolicyInput | undefined = query.data
    ? {
        maxDevSniperBps: query.data.maxDevSniperBps,
        maxTop10Bps: query.data.maxTop10Bps,
        blockCriticalGoPlus: query.data.blockCriticalGoPlus,
        minSafetyScore: query.data.minSafetyScore,
        maxMacroLiq1hUsd: query.data.maxMacroLiq1hUsd,
        minPoolLiquidityUsd: query.data.minPoolLiquidityUsd,
        maxSingleSwapUsd: query.data.maxSingleSwapUsd,
      }
    : undefined;
  return { ...query, policy, isSet: policy !== undefined && policy.maxSingleSwapUsd > 0n };
}

export function useSetPolicy() {
  const flow = useWriteFlow();
  const setPolicy = useCallback((policy: PolicyInput) => flow.run(setPolicyRequest(policy)), [flow]);
  return { setPolicy, state: flow.state, reset: flow.reset, busy: flow.busy };
}
