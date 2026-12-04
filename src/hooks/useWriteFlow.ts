"use client";

import { RECEIPT_POLL_MS } from "@/lib/contracts/transport";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import type { Address } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { calldataOf } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { IDLE, txReducer, type TxEvent, type TxState, type TxStatus } from "@/lib/tx/lifecycle";
import { runWrite } from "@/lib/tx/runWrite";
import { useTxLifecycle } from "./useTxLifecycle";

type WriteArgs = Parameters<ReturnType<typeof useWriteContract>["writeContractAsync"]>[0];
export type WriteRequest = { address: Address } & Record<string, unknown>;

/**
 * One contract write with the shared lifecycle. `run` resolves with the final status so callers can chain steps
 * (approve, then deposit). Reads are refreshed after a confirmed write.
 */
export function useWriteFlow() {
  const { address: account } = useAccount();
  const publicClient = usePublicClient({ chainId: EXECUTION_CHAIN.id });
  const { writeContractAsync } = useWriteContract();
  const { state, dispatch, reset, busy } = useTxLifecycle();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (state.status === "confirmed") void queryClient.invalidateQueries();
  }, [state.status, queryClient]);

  const run = useCallback(
    async (request: WriteRequest): Promise<TxStatus> => {
      let local: TxState = IDLE;
      const track = (event: TxEvent) => {
        local = txReducer(local, event);
        dispatch(event);
      };
      if (!publicClient) {
        track({ type: "START" });
        track({ type: "STOPPED", notice: "The network client is not ready yet." });
        return local.status;
      }
      await runWrite(
        {
          send: () => writeContractAsync({ ...request, chainId: EXECUTION_CHAIN.id } as unknown as WriteArgs),
          waitForReceipt: async (hash) => {
            const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: RECEIPT_POLL_MS });
            return { status: receipt.status, blockNumber: receipt.blockNumber };
          },
          replay: async (blockNumber) => {
            const { to, data } = calldataOf(request);
            await publicClient.call({ ...(account ? { account } : {}), to, data, blockNumber });
          },
        },
        track,
      );
      return local.status;
    },
    [publicClient, writeContractAsync, account, dispatch],
  );

  return { state, run, reset, busy };
}
