"use client";

import { useCallback } from "react";
import type { Address } from "viem";
import { useAccount, useReadContract } from "wagmi";
import { agentBudgetGuardAbi } from "@/lib/contracts/abis";
import { deployed, grantRequest, revokeRequest } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { useWriteFlow } from "./useWriteFlow";

/** The grant `owner` gave `agent`. `isActive` also checks the expiry against `nowSec`. */
export function useAgentGrant(agent?: Address, owner?: Address, nowSec: bigint = BigInt(Math.floor(Date.now() / 1000))) {
  const { address } = useAccount();
  const holder = owner ?? address;
  const query = useReadContract({
    address: deployed("AgentBudgetGuard"),
    abi: agentBudgetGuardAbi,
    functionName: "getGrant",
    args: holder && agent ? [holder, agent] : undefined,
    chainId: EXECUTION_CHAIN.id,
    query: { enabled: holder !== undefined && agent !== undefined },
  });
  const grant = query.data;
  const remaining = grant ? grant.totalBudget - grant.spentAmount : undefined;
  return { ...query, grant, remaining, isActive: grant !== undefined && grant.active && BigInt(grant.expiresAt) >= nowSec };
}

export function useGrant() {
  const flow = useWriteFlow();
  const grant = useCallback((input: Parameters<typeof grantRequest>[0]) => flow.run(grantRequest(input)), [flow]);
  return { grant, state: flow.state, reset: flow.reset, busy: flow.busy };
}

export function useRevoke() {
  const flow = useWriteFlow();
  const revoke = useCallback((agent: Address) => flow.run(revokeRequest(agent)), [flow]);
  return { revoke, state: flow.state, reset: flow.reset, busy: flow.busy };
}
