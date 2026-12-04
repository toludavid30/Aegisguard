"use client";

import { RECEIPT_POLL_MS } from "@/lib/contracts/transport";
import { useCallback, useEffect, useState } from "react";
import { parseEther, type Address } from "viem";
import { useBalance, usePublicClient, useSendTransaction } from "wagmi";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { createAgent, discardAgent, loadAgent, type AgentWallet } from "@/lib/agent/ephemeralKey";
import { runWrite } from "@/lib/tx/runWrite";
import { useTxLifecycle } from "./useTxLifecycle";

/** Gas money the owner sends the agent: enough for dozens of Base Sepolia transactions. */
export const AGENT_GAS_ETH = "0.0003";

/** The browser-only test agent. Its key lives in this tab's sessionStorage and never leaves it. */
export function useAgentWallet() {
  const [agent, setAgent] = useState<AgentWallet | null>(null);
  useEffect(() => setAgent(loadAgent(window.sessionStorage)), []);

  const create = useCallback(() => setAgent(createAgent(window.sessionStorage)), []);
  const discard = useCallback(() => {
    discardAgent(window.sessionStorage);
    setAgent(null);
  }, []);

  const balance = useBalance({
    address: agent?.address,
    chainId: EXECUTION_CHAIN.id,
    query: { enabled: agent !== null, refetchInterval: 15_000, refetchIntervalInBackground: false },
  });
  return { agent, create, discard, ethBalance: balance.data?.value, refetchBalance: balance.refetch };
}

/** The owner's wallet sends the agent a little ETH for gas, with the same five-state lifecycle as every write. */
export function useFundAgent(agentAddress: Address | undefined, onDone?: () => void) {
  const publicClient = usePublicClient({ chainId: EXECUTION_CHAIN.id });
  const { sendTransactionAsync } = useSendTransaction();
  const { state, dispatch, reset, busy } = useTxLifecycle();

  const fund = useCallback(async () => {
    if (!agentAddress || !publicClient) return;
    const value = parseEther(AGENT_GAS_ETH);
    await runWrite(
      {
        send: () => sendTransactionAsync({ to: agentAddress, value, chainId: EXECUTION_CHAIN.id }),
        waitForReceipt: async (hash) => {
          const receipt = await publicClient.waitForTransactionReceipt({ hash, pollingInterval: RECEIPT_POLL_MS });
          return { status: receipt.status, blockNumber: receipt.blockNumber };
        },
        replay: async (blockNumber) => {
          await publicClient.call({ to: agentAddress, value, blockNumber });
        },
      },
      dispatch,
    );
    onDone?.();
  }, [agentAddress, publicClient, sendTransactionAsync, dispatch, onDone]);

  return { fund, state, reset, busy };
}
