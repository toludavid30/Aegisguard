"use client";

import { useCallback, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { useAccount, usePublicClient, useReadContract } from "wagmi";
import { aegisGuardVaultAbi } from "@/lib/contracts/abis";
import { approveRequest, deployed, depositRequest, withdrawRequest } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { useWriteFlow } from "./useWriteFlow";

/** The wallet's balance of `token` held in the vault, in base units. */
export function useVaultBalance(token: Address, user?: Address) {
  const { address } = useAccount();
  const owner = user ?? address;
  return useReadContract({
    address: deployed("AegisGuardVault"),
    abi: aegisGuardVaultAbi,
    functionName: "balances",
    args: owner ? [owner, token] : undefined,
    chainId: EXECUTION_CHAIN.id,
    query: { enabled: owner !== undefined },
  });
}

export type DepositStep = "idle" | "approve" | "deposit";

/** Deposit: approves the vault first when the allowance is short, then deposits. Amounts are bigint base units. */
export function useDeposit() {
  const { address } = useAccount();
  const publicClient = usePublicClient({ chainId: EXECUTION_CHAIN.id });
  const flow = useWriteFlow();
  const [step, setStep] = useState<DepositStep>("idle");

  const deposit = useCallback(
    async (token: Address, amount: bigint) => {
      if (!address || !publicClient || amount <= 0n) return;
      const allowance = await publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [address, deployed("AegisGuardVault")] });
      if (allowance < amount) {
        setStep("approve");
        if ((await flow.run(approveRequest(token, amount))) !== "confirmed") return setStep("idle");
      }
      setStep("deposit");
      await flow.run(depositRequest(token, amount));
      setStep("idle");
    },
    [address, publicClient, flow],
  );
  return { deposit, step, state: flow.state, reset: flow.reset, busy: flow.busy };
}

export function useWithdraw() {
  const flow = useWriteFlow();
  const withdraw = useCallback((token: Address, amount: bigint) => (amount > 0n ? flow.run(withdrawRequest(token, amount)) : Promise.resolve(flow.state.status)), [flow]);
  return { withdraw, state: flow.state, reset: flow.reset, busy: flow.busy };
}
