"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import Link from "next/link";
import { useAccount, useSwitchChain } from "wagmi";
import { AegisMark, BlockBar, RadarPulse, ShieldCheck } from "@/components/icons";
import { InspectorTrigger } from "@/components/inspector/InspectorDrawer";
import { useRegime } from "@/hooks/useRadar";
import { baseSepolia } from "viem/chains";
import { fmtUsdCompact } from "@/lib/format";
import type { RegimeName } from "@/lib/radar/schema";

const NAV = [
  { href: "/radar", label: "Radar" },
  { href: "/swap", label: "Swap" },
  { href: "/agent", label: "Agent" },
] as const;

/** Live macro regime (design.md §8.1): jade shield, pink outline pulse, or solid pink alert. Always icon + text. */
export function RegimePill({ regime, total1hUsd, loading }: { regime: RegimeName | null; total1hUsd?: number; loading?: boolean }) {
  if (!regime) {
    return (
      <span role="status" className="inline-flex min-h-[2.75rem] items-center gap-[0.4rem] rounded-pill border border-hairline bg-pure px-[1rem] text-eyebrow uppercase text-ink-muted" data-testid="regime-pill" data-regime="unknown">
        <RadarPulse aria-hidden="true" /> {loading ? "Checking regime" : "Regime unavailable"}
      </span>
    );
  }
  const view = {
    NORMAL: { Icon: ShieldCheck, classes: "bg-jade text-abyss", label: "NORMAL" },
    ELEVATED: { Icon: RadarPulse, classes: "border-2 border-pink bg-pure text-ink", label: "ELEVATED" },
    CASCADE_HALT: { Icon: BlockBar, classes: "bg-pink font-bold text-abyss", label: "CASCADE_HALT" },
  }[regime];
  return (
    <span role="status" data-testid="regime-pill" data-regime={regime} className={`inline-flex min-h-[2.75rem] items-center gap-[0.4rem] rounded-pill px-[1rem] text-eyebrow uppercase ${view.classes}`}>
      <view.Icon aria-hidden="true" />
      {view.label}
      {total1hUsd !== undefined ? <span className="font-mono normal-case opacity-80">· {fmtUsdCompact(total1hUsd)} / 1h</span> : null}
    </span>
  );
}

/** The network the app executes on, plus where its risk data comes from. Testnet only. */
export function NetworkBadge() {
  const { chainId, isConnected } = useAccount();
  const { switchChain, isPending } = useSwitchChain();
  const wrong = isConnected && chainId !== baseSepolia.id;
  if (wrong) {
    return (
      <button
        type="button"
        disabled={isPending}
        onClick={() => switchChain({ chainId: baseSepolia.id })}
        className="inline-flex min-h-[2.75rem] items-center rounded-pill border-2 border-pink bg-pure px-[1rem] text-[0.8125rem] font-medium text-ink"
        data-testid="network-badge"
      >
        Switch to Base Sepolia
      </button>
    );
  }
  return (
    <span className="inline-flex min-h-[2.75rem] items-center rounded-pill border border-hairline bg-pure px-[1rem] text-[0.8125rem] font-medium text-ink" data-testid="network-badge" title="Swaps run on Base Sepolia. Risk data is read from Base Mainnet through CoinMarketCap.">
      Base Sepolia · testnet
    </span>
  );
}

/** Top ribbon shared by /radar, /swap and /agent. */
export function StatusRibbon({ active }: { active: "radar" | "swap" | "agent" }) {
  const { data } = useRegime();
  return (
    <header className="sticky top-0 z-40 border-b border-hairline bg-canvas/90 backdrop-blur">
      <div className="mx-auto flex max-w-shell flex-wrap items-center gap-[0.75rem] px-[1.25rem] py-[0.75rem]">
        <Link href="/" className="inline-flex min-h-[2.75rem] items-center gap-[0.5rem] text-[1.0625rem] font-semibold text-ink" aria-label="AegisGuard home">
          <AegisMark aria-hidden="true" /> AegisGuard
        </Link>
        <nav aria-label="Screens" className="flex gap-[0.25rem]">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={item.href === `/${active}` ? "page" : undefined}
              className={`inline-flex min-h-[2.75rem] items-center rounded-pill px-[1rem] text-[0.875rem] font-medium ${item.href === `/${active}` ? "bg-abyss text-ink-on-dark" : "text-ink hover:bg-tint"}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-[0.5rem]">
          <NetworkBadge />
          <RegimePill regime={data?.macro.regime ?? null} total1hUsd={data?.macro.total1hUsd} loading={data === null} />
          <InspectorTrigger />
          <ConnectButton chainStatus="none" showBalance={false} accountStatus="address" />
        </div>
      </div>
    </header>
  );
}
