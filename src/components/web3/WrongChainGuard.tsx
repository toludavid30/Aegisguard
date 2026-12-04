"use client";

import type { ReactNode } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import { Button } from "@/components/ui/Button";
import { StatusPill } from "@/components/ui/StatusPill";
import { chainLabel, EXECUTION_CHAIN, isWrongChain } from "@/lib/contracts/chains";

export interface WrongChainNoticeProps {
  connectedChainId: number;
  requiredChainId: number;
  onSwitch: () => void;
  switching?: boolean;
  error?: string | undefined;
}

/** The prompt itself: text, a status pill with an icon, and one button. No colour-only signalling. */
export function WrongChainNotice({ connectedChainId, requiredChainId, onSwitch, switching = false, error }: WrongChainNoticeProps) {
  return (
    <div role="alert" className="on-light flex flex-wrap items-center gap-[0.75rem] rounded-card-sm border border-pink bg-pink-dim p-[1rem] text-ink">
      <StatusPill status="warning" label="Wrong network" />
      <p className="flex-1 text-[0.875rem]">
        Your wallet is on {chainLabel(connectedChainId)}. AegisGuard runs on {chainLabel(requiredChainId)}.
        {error ? <span className="block text-ink-muted">Could not switch: {error}</span> : null}
      </p>
      <Button variant="dark" onClick={onSwitch} loading={switching}>
        Switch to {chainLabel(requiredChainId)}
      </Button>
    </div>
  );
}

/**
 * Shows the 1-click switch when a connected wallet is on another chain (rules.md §6.4). With `gate`, children render
 * only on the right chain, so a write can never be started from the wrong one.
 */
export function WrongChainGuard({ requiredChainId = EXECUTION_CHAIN.id, gate = false, children }: { requiredChainId?: number; gate?: boolean; children?: ReactNode }) {
  const { chainId, isConnected } = useAccount();
  const { switchChain, isPending, error } = useSwitchChain();
  const wrong = isConnected && isWrongChain(chainId, requiredChainId);
  return (
    <>
      {wrong && chainId !== undefined ? (
        <WrongChainNotice
          connectedChainId={chainId}
          requiredChainId={requiredChainId}
          onSwitch={() => switchChain({ chainId: requiredChainId })}
          switching={isPending}
          error={error?.message}
        />
      ) : null}
      {gate && wrong ? null : children}
    </>
  );
}
