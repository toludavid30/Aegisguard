"use client";

import { formatEther } from "viem";
import { BlockBar, ShieldCheck } from "@/components/icons";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { AGENT_GAS_ETH } from "@/hooks/useAgentWallet";
import type { TxState } from "@/lib/tx/lifecycle";

export interface AgentWalletCardProps {
  address: string | undefined;
  ethBalance: bigint | undefined;
  onCreate: () => void;
  onDiscard: () => void;
  canFund: boolean;
  funding: { state: TxState; busy: boolean; onFund: () => void; onReset: () => void };
}

const LOW_GAS_WEI = 100_000_000_000_000n; // 0.0001 ETH

/** The browser-only test agent: its key is generated in this tab, kept in sessionStorage and never sent to the server. */
export function AgentWalletCard({ address, ethBalance, onCreate, onDiscard, canFund, funding }: AgentWalletCardProps) {
  const lowGas = ethBalance !== undefined && ethBalance < LOW_GAS_WEI;
  return (
    <section aria-labelledby="agent-wallet-title" className="rounded-card bg-pure p-[1.5rem] shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-[0.5rem]">
        <h2 id="agent-wallet-title" className="text-[1.25rem] font-medium tracking-tight">
          Test agent wallet
        </h2>
        <Badge tone="tint">Browser only</Badge>
      </div>
      <p className="mt-[0.25rem] text-[0.8125rem] text-ink-muted text-pretty">
        No key to import. A throwaway wallet is generated in this tab and signs the agent&apos;s transactions here. The key is never sent to the server and is gone when you close the tab. Never send it real funds.
      </p>

      {address ? (
        <div className="mt-[1rem] space-y-[0.75rem]">
          <p className="break-all rounded-control bg-tint px-[0.9rem] py-[0.6rem] font-mono text-[0.8125rem]" data-testid="agent-address">
            {address}
          </p>
          <p className="flex flex-wrap items-center gap-[0.5rem] text-[0.875rem]">
            <span className="text-ink-muted">Gas balance:</span>
            <span className="font-mono tabular" data-testid="agent-eth">
              {ethBalance === undefined ? "…" : `${Number(formatEther(ethBalance)).toFixed(5)} ETH`}
            </span>
            {lowGas ? (
              <span className="inline-flex items-center gap-[0.35em] rounded-pill bg-pink px-[0.7em] py-[0.25em] text-eyebrow uppercase text-abyss" role="status">
                <BlockBar /> Needs gas
              </span>
            ) : ethBalance !== undefined ? (
              <span className="inline-flex items-center gap-[0.35em] rounded-pill bg-jade px-[0.7em] py-[0.25em] text-eyebrow uppercase text-abyss" role="status">
                <ShieldCheck /> Funded
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-[0.5rem]">
            <Button variant="dark" disabled={!canFund || funding.busy} loading={funding.busy} onClick={funding.onFund}>
              Send {AGENT_GAS_ETH} test ETH for gas
            </Button>
            <Button variant="outline" onClick={onDiscard}>
              Discard agent
            </Button>
          </div>
          {!canFund ? <p className="text-[0.75rem] text-ink-muted">Connect your wallet on Base Sepolia to send the agent gas.</p> : null}
          {funding.state.status !== "idle" || funding.state.notice ? (
            <div className="space-y-[0.5rem]">
              <TxLifecycleBar state={funding.state} showAttesting={false} />
              {funding.state.status === "confirmed" || funding.state.status === "reverted" || funding.state.notice ? (
                <Button variant="ghost" onClick={funding.onReset}>
                  Dismiss
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="mt-[1rem]">
          <Button variant="primary" onClick={onCreate}>
            Generate test agent
          </Button>
        </div>
      )}
    </section>
  );
}
