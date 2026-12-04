"use client";

import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { fmtBps, fmtUsd } from "@/lib/format";
import { ENDPOINT_MATRIX } from "@/lib/landing/content";
import { showUsdc } from "@/lib/swap/amount";
import { useLanding } from "./LandingContext";

const STEPS = [
  "Connect a wallet on Base Sepolia and open the swap terminal.",
  "Click Fund and set default policy. Your wallet confirms a mint, an approval, a deposit and the policy.",
  "Click Run Preset A swap and watch every check pass.",
  "Pick Preset B, switch on the bypass and send it to see the vault revert onchain.",
] as const;

/** The Policy / Quick-Start modal (design.md §6): the default circuit breakers and the 60-second judge path. */
export function QuickStartModal() {
  const { modal, close } = useLanding();
  const rows: [string, string][] = [
    ["Max dev + sniper share", fmtBps(DEFAULT_POLICY.maxDevSniperBps)],
    ["Max top-10 concentration", fmtBps(DEFAULT_POLICY.maxTop10Bps)],
    ["Min safety score", String(DEFAULT_POLICY.minSafetyScore)],
    ["Block critical contract flags", DEFAULT_POLICY.blockCriticalGoPlus ? "On" : "Off"],
    ["Halt at 1h liquidations of", fmtUsd(Number(DEFAULT_POLICY.maxMacroLiq1hUsd))],
    ["Min pool liquidity", fmtUsd(Number(DEFAULT_POLICY.minPoolLiquidityUsd))],
    ["Max single swap", `${showUsdc(DEFAULT_POLICY.maxSingleSwapUsd)} USDC`],
  ];
  return (
    <Dialog open={modal === "quickstart"} onClose={close} title="Policy and quick-start" description="Your wallet's onchain circuit breakers, and the shortest path to a pass and a revert.">
      <h3 className="text-eyebrow uppercase text-ink-muted">Default policy</h3>
      <table className="mt-[0.5rem] w-full text-[0.875rem]">
        <caption className="sr-only">Default onchain policy values</caption>
        <tbody>
          {rows.map(([label, value]) => (
            <tr key={label} className="border-b border-hairline">
              <th scope="row" className="py-[0.5rem] pr-[1rem] text-left font-normal text-ink-muted">{label}</th>
              <td className="py-[0.5rem] text-right font-mono tabular">{value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="mt-[1.25rem] text-eyebrow uppercase text-ink-muted">Judge path</h3>
      <ol className="mt-[0.5rem] list-decimal space-y-[0.375rem] pl-[1.25rem] text-[0.875rem]">
        {STEPS.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <div className="mt-[1.5rem] flex flex-wrap gap-[0.5rem]">
        <Link href="/swap" prefetch={false} onClick={close} className="inline-flex min-h-[2.75rem] items-center rounded-pill bg-abyss px-[1.25rem] text-[0.875rem] font-medium text-white">Open swap terminal</Link>
        <Link href="/radar" prefetch={false} onClick={close} className="inline-flex min-h-[2.75rem] items-center rounded-pill border border-hairline px-[1.25rem] text-[0.875rem] font-medium">Edit my policy</Link>
      </div>
    </Dialog>
  );
}

/** Which CoinMarketCap endpoints power the product, with how long each answer is cached. */
export function EndpointMatrixModal() {
  const { modal, close } = useLanding();
  return (
    <Dialog open={modal === "matrix"} onClose={close} title="CoinMarketCap endpoint matrix" description="Every call the app makes, and how long its answer is cached.">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[28rem] text-left text-[0.8125rem]">
          <thead>
            <tr className="border-b border-hairline text-eyebrow uppercase text-ink-muted">
              <th scope="col" className="py-[0.5rem] pr-[1rem] font-medium">Endpoint</th>
              <th scope="col" className="py-[0.5rem] pr-[1rem] font-medium">Used for</th>
              <th scope="col" className="py-[0.5rem] text-right font-medium">Cache</th>
            </tr>
          </thead>
          <tbody>
            {ENDPOINT_MATRIX.map((row) => (
              <tr key={row.path} className="border-b border-hairline align-top">
                <td className="py-[0.5rem] pr-[1rem] font-mono text-[0.75rem] break-all">{row.path}</td>
                <td className="py-[0.5rem] pr-[1rem]">{row.use}</td>
                <td className="py-[0.5rem] text-right font-mono tabular">{row.ttl}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-[1.25rem]">
        <Button variant="outline" onClick={close}>Close</Button>
      </div>
    </Dialog>
  );
}
