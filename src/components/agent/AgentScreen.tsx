"use client";

import { useAccount, useReadContracts } from "wagmi";
import { StatusRibbon } from "@/components/shell/StatusRibbon";
import { WrongChainGuard } from "@/components/web3/WrongChainGuard";
import { useAgentTrade, useAgentAudit } from "@/hooks/useAgentRun";
import { useAgentGrant } from "@/hooks/useAgentGrant";
import { useAgentWallet, useFundAgent } from "@/hooks/useAgentWallet";
import { expectedOut, minOutFor, type RouterRate } from "@/lib/swap/quote";
import { tryParseUsdc } from "@/lib/swap/amount";
import { mockSwapRouterAbi } from "@/lib/contracts/abis";
import { deployed } from "@/lib/contracts/calls";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import { TOKEN_REGISTRY } from "@/lib/registry/tokens";
import { AgentRunner } from "./AgentRunner";
import { AgentWalletCard } from "./AgentWalletCard";
import { GrantCard } from "./GrantCard";

const LOW_GAS_WEI = 100_000_000_000_000n;

export function AgentScreen() {
  const { address: owner, isConnected } = useAccount();
  const wallet = useAgentWallet();
  const fund = useFundAgent(wallet.agent?.address, () => void wallet.refetchBalance());
  const { grant, isActive } = useAgentGrant(wallet.agent?.address);
  const audit = useAgentAudit();
  const trade = useAgentTrade(wallet.agent);

  // Router rates for every target, so the agent's minimum output uses the same quote as the swap screen.
  const targets = TOKEN_REGISTRY.filter((t) => t.role === "target");
  const rates = useReadContracts({
    contracts: targets.map((t) => ({
      address: deployed("MockSwapRouter"), abi: mockSwapRouterAbi, functionName: "rates" as const, args: [deployed("mUSDC"), t.sepoliaAddress] as const, chainId: EXECUTION_CHAIN.id,
    })),
  });
  const minOut = (tokenSepolia: `0x${string}`, amountUsdc: string): bigint => {
    const index = targets.findIndex((t) => t.sepoliaAddress.toLowerCase() === tokenSepolia.toLowerCase());
    const result = rates.data?.[index]?.result as readonly [bigint, bigint] | undefined;
    const rate: RouterRate | undefined = result ? { numerator: result[0], denominator: result[1] } : undefined;
    const amountIn = tryParseUsdc(amountUsdc);
    return amountIn === undefined ? 0n : minOutFor(expectedOut(amountIn, rate));
  };

  const funded = wallet.ethBalance !== undefined && wallet.ethBalance >= LOW_GAS_WEI;

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <StatusRibbon active="agent" />
      <main className="mx-auto max-w-shell space-y-[1.5rem] px-[1.25rem] py-[2rem]">
        <div>
          <h1 className="text-[2rem] font-medium tracking-tight text-balance md:text-[2.5rem]">Agent Guardrails</h1>
          <p className="mt-[0.375rem] max-w-[46rem] text-[1rem] text-ink-muted text-pretty">
            Give an AI agent a bounded, expiring budget. It reads live CoinMarketCap data, decides by fixed rules, and every swap it signs still passes through your policy and the onchain firewall.
          </p>
        </div>
        <WrongChainGuard />
        <div className="grid gap-[1.5rem] lg:grid-cols-2">
          <AgentWalletCard
            address={wallet.agent?.address}
            ethBalance={wallet.ethBalance}
            onCreate={wallet.create}
            onDiscard={wallet.discard}
            canFund={isConnected}
            funding={{ state: fund.state, busy: fund.busy, onFund: () => void fund.fund(), onReset: fund.reset }}
          />
          <GrantCard agent={wallet.agent?.address} connected={isConnected} />
        </div>
        <AgentRunner
          ready={{ agent: wallet.agent !== null, funded, granted: isActive && grant !== undefined }}
          audit={audit}
          trade={trade}
          minOutFor={minOut}
          owner={owner}
        />
      </main>
    </div>
  );
}
