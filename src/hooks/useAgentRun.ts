"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createWalletClient } from "viem";
import { baseSepolia } from "viem/chains";
import { useAccount, usePublicClient } from "wagmi";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { agentResponseSchema, type AgentResponse } from "@/lib/agent/schema";
import { buildAgentSwapDeps, type AgentChain, type AgentSigner } from "@/lib/agent/swapDeps";
import type { AgentWallet } from "@/lib/agent/ephemeralKey";
import { deployed } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { executionTransport, RECEIPT_POLL_MS } from "@/lib/contracts/transport";
import { readPublicEnv } from "@/lib/contracts/wagmi";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";
import { currentData, IDLE as FETCH_IDLE, networkFailure, resolveFetch, type FetchState } from "@/lib/radar/fetchState";
import { runProtectedSwap } from "@/lib/swap/runProtectedSwap";
import { tryParseUsdc } from "@/lib/swap/amount";
import { useTxLifecycle } from "./useTxLifecycle";

/** Step 1 of "Run AI Agent Audit & Trade": the server-side MCP audit. No key is sent; only a registry token, a goal and an amount. */
export function useAgentAudit() {
  const { apiFetch } = useInspector();
  const [state, setState] = useState<FetchState<AgentResponse>>(FETCH_IDLE);
  const previous = useRef<AgentResponse | null>(null);
  previous.current = currentData(state);

  const run = useCallback(
    async (token: string, amountUsdc: number): Promise<AgentResponse | null> => {
      setState({ status: "loading", previous: previous.current });
      try {
        const result = await apiFetch("/api/agent/audit", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ token, goal: "audit_and_trade", amountUsdc }),
        });
        const next = resolveFetch(result, agentResponseSchema, previous.current);
        setState(next);
        return next.status === "ready" ? next.data : null;
      } catch {
        setState(networkFailure(previous.current));
        return null;
      }
    },
    [apiFetch],
  );
  return { state, run, data: currentData(state), reset: () => setState(FETCH_IDLE) };
}

export interface AgentTradeInput {
  owner: `0x${string}`;
  tokenOut: `0x${string}`;
  amountUsdc: string;
  minAmountOut: bigint;
  /** Send even if the agent's own pre-check says it will revert, so the chain returns the real error. */
  override: boolean;
}

/** Step 2: the agent signs `executeAgentSwap` locally with its own key. The key is used by viem here and nowhere else. */
export function useAgentTrade(agent: AgentWallet | null) {
  const { address: owner } = useAccount();
  const publicClient = usePublicClient({ chainId: EXECUTION_CHAIN.id });
  const { recordingFetch, recordTx } = useInspector();
  const { state, dispatch, reset, busy } = useTxLifecycle();
  const queryClient = useQueryClient();
  const [simulation, setSimulation] = useState<DecodedContractError | null | undefined>(undefined);
  const recorded = useRef<string | null>(null);

  useEffect(() => {
    if (state.status === "confirmed") void queryClient.invalidateQueries();
    if ((state.status === "confirmed" || state.status === "reverted") && state.txHash && recorded.current !== state.txHash) {
      recorded.current = state.txHash;
      recordTx(state.status === "confirmed" ? "Agent swap confirmed" : "Agent swap reverted", state.txHash, EXECUTION_CHAIN.id);
    }
  }, [state.status, state.txHash, queryClient, recordTx]);

  const signer = useMemo(
    () => (agent ? createWalletClient({ account: agent.account, chain: baseSepolia, transport: executionTransport(readPublicEnv().baseSepoliaRpcUrl), pollingInterval: RECEIPT_POLL_MS }) : null),
    [agent],
  );

  const trade = useCallback(
    async (input: AgentTradeInput) => {
      const amountIn = tryParseUsdc(input.amountUsdc);
      if (!agent || !signer || !publicClient || !owner || amountIn === undefined) {
        dispatch({ type: "START" });
        dispatch({ type: "STOPPED", notice: !agent ? "Create the test agent first." : !owner ? "Connect your wallet first." : "The network client is not ready yet." });
        return;
      }
      setSimulation(undefined);
      const deps = buildAgentSwapDeps({
        owner: input.owner,
        agent,
        chain: publicClient as unknown as AgentChain,
        signer: signer as unknown as AgentSigner,
        fetchImpl: recordingFetch,
        nowSec: () => BigInt(Math.floor(Date.now() / 1000)),
        onSimulation: setSimulation,
      });
      await runProtectedSwap(
        deps,
        { user: input.owner, tokenIn: deployed("mUSDC"), tokenOut: input.tokenOut, amountIn, minAmountOut: input.minAmountOut, deadlineSec: 300n, bypassPreCheck: input.override },
        dispatch,
      );
    },
    [agent, signer, publicClient, owner, recordingFetch, dispatch],
  );

  const resetAll = useCallback(() => {
    setSimulation(undefined);
    reset();
  }, [reset]);
  return { trade, state, reset: resetAll, busy, simulation };
}
