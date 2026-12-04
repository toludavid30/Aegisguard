"use client";

import { useMemo } from "react";
import { erc20Abi, type Address } from "viem";
import { useAccount, useReadContracts } from "wagmi";
import { mockSwapRouterAbi } from "@/lib/contracts/abis";
import { deployed } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { expectedOut, type RouterRate } from "@/lib/swap/quote";
import { usePolicy } from "./usePolicy";
import { useVaultBalance } from "./useVault";

/** Everything the swap screen reads from Base Sepolia for one target token. */
export function useSwapData(tokenOut: Address | undefined, amountIn: bigint) {
  const { address } = useAccount();
  const usdc = deployed("mUSDC");
  const common = { chainId: EXECUTION_CHAIN.id } as const;

  // The wallet balance, the vault allowance and the router rate are read together: wagmi sends them as one multicall.
  const reads = useReadContracts({
    contracts: [
      { address: usdc, abi: erc20Abi, functionName: "balanceOf", args: address ? [address] : undefined, ...common },
      { address: usdc, abi: erc20Abi, functionName: "allowance", args: address ? [address, deployed("AegisGuardVault")] : undefined, ...common },
      { address: deployed("MockSwapRouter"), abi: mockSwapRouterAbi, functionName: "rates", args: tokenOut ? [usdc, tokenOut] : undefined, ...common },
    ] as const,
    query: { enabled: address !== undefined && tokenOut !== undefined },
  });
  const wallet = { data: reads.data?.[0]?.result as bigint | undefined };
  const allowance = { data: reads.data?.[1]?.result as bigint | undefined };
  const vault = useVaultBalance(usdc);
  const rateRead = { data: reads.data?.[2]?.result as readonly [bigint, bigint] | undefined };
  const policy = usePolicy();

  const rate = useMemo<RouterRate | undefined>(() => {
    const data = rateRead.data;
    return data ? { numerator: data[0], denominator: data[1] } : undefined;
  }, [rateRead.data]);

  return {
    walletBalance: wallet.data,
    vaultBalance: vault.data,
    allowance: allowance.data,
    policy: policy.policy,
    policySet: policy.isSet,
    policyLoading: policy.isLoading,
    rate,
    expectedOut: expectedOut(amountIn, rate),
    loaded: wallet.data !== undefined && vault.data !== undefined && allowance.data !== undefined,
  };
}
