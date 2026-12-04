"use client";

import { RECEIPT_POLL_MS } from "@/lib/contracts/transport";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { calldataOf, protectedSwapRequest } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { useInspector } from "@/components/inspector/InspectorProvider";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";
import { fetchAttestation } from "@/lib/swap/attestClient";
import { runProtectedSwap, type SwapDeps, type SwapInput } from "@/lib/swap/runProtectedSwap";
import { useTxLifecycle } from "./useTxLifecycle";

/** Gas for a deliberately bypassed swap: enough for the vault to run its checks and revert on-chain. */
const FORCED_GAS = 800_000n;

type WriteArgs = Parameters<ReturnType<typeof useWriteContract>["writeContractAsync"]>[0];

/**
 * The protected swap: fresh attestation, optional pre-check, wallet, confirmation, decoded revert. Everything the flow
 * needs is injected into `runProtectedSwap`, which is tested without a wallet.
 */
export function useProtectedSwap() {
  const { address } = useAccount();
  const publicClient = usePublicClient({ chainId: EXECUTION_CHAIN.id });
  const { writeContractAsync } = useWriteContract();
  const { state, dispatch, reset, busy } = useTxLifecycle();
  const queryClient = useQueryClient();
  const { recordingFetch, recordTx } = useInspector();
  /** What the pre-check said when it was bypassed: the decoded error the vault is about to return, or null. */
  const [simulation, setSimulation] = useState<DecodedContractError | null | undefined>(undefined);
  const recorded = useRef<string | null>(null);

  useEffect(() => {
    if (state.status === "confirmed") void queryClient.invalidateQueries();
    if ((state.status === "confirmed" || state.status === "reverted") && state.txHash && recorded.current !== state.txHash) {
      recorded.current = state.txHash;
      recordTx(state.status === "confirmed" ? "Protected swap confirmed" : "Protected swap reverted", state.txHash, EXECUTION_CHAIN.id);
    }
  }, [state.status, state.txHash, queryClient, recordTx]);

  const deps = useMemo<SwapDeps | null>(() => {
    if (!publicClient) return null;
    return {
      fetchAttestation: (input) => fetchAttestation(input, recordingFetch),
      onSimulation: (result) => setSimulation(result),
      simulate: async (request, user) => {
        await publicClient.simulateContract({ ...protectedSwapRequest(request), account: user });
      },
      send: (request, { forceGas }) =>
        writeContractAsync({ ...protectedSwapRequest(request), chainId: EXECUTION_CHAIN.id, ...(forceGas ? { gas: FORCED_GAS } : {}) } as unknown as WriteArgs),
      waitForReceipt: async (hash) => {
        const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: RECEIPT_POLL_MS });
        return { status: receipt.status, blockNumber: receipt.blockNumber };
      },
      replay: async (request, user, blockNumber) => {
        const { to, data } = calldataOf(protectedSwapRequest(request));
        await publicClient.call({ account: user, to, data, blockNumber });
      },
      nowSec: () => BigInt(Math.floor(Date.now() / 1000)),
    };
  }, [publicClient, writeContractAsync, recordingFetch]);

  const swap = useCallback(
    async (input: Omit<SwapInput, "user">) => {
      if (!address || !deps) {
        dispatch({ type: "START" });
        dispatch({ type: "STOPPED", notice: address ? "The network client is not ready yet." : "Connect a wallet first." });
        return;
      }
      setSimulation(undefined);
      await runProtectedSwap(deps, { ...input, user: address }, dispatch);
    },
    [address, deps, dispatch],
  );

  const resetAll = useCallback(() => {
    setSimulation(undefined);
    reset();
  }, [reset]);

  return { swap, state, reset: resetAll, busy, simulation };
}
