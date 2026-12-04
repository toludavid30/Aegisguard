"use client";

import { BlockBar, ShieldCheck } from "@/components/icons";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";
import type { TxState } from "@/lib/tx/lifecycle";

export interface SwapCardProps {
  token: { symbol: string; executionSymbol: string; decimals: number };
  dataSourceChain: string;
  executionChain: string;
  amount: string;
  onAmount: (value: string) => void;
  amountValid: boolean;
  /** Formatted expected output, or undefined while the router rate is unknown. */
  expectedOut: string | undefined;
  bypass: boolean;
  onBypass: (value: boolean) => void;
  /** Result of the bypassed simulation: a decoded error, null when it would pass, undefined before any run. */
  simulation: DecodedContractError | null | undefined;
  /** Why the swap button is disabled, in plain words. Empty when it is ready. */
  blockedReason: string;
  breached: boolean;
  busy: boolean;
  state: TxState;
  onSwap: () => void;
  onReset: () => void;
}

/** USDC to the target token, executed on Base Sepolia with the risk data read from Base Mainnet. */
export function SwapCard(props: SwapCardProps) {
  const { token, bypass, breached } = props;
  const disabled = props.blockedReason !== "" || props.busy;
  return (
    <section aria-labelledby="swap-title" className="rounded-card bg-pure p-[1.5rem] shadow-sm md:p-[2rem]">
      <div className="flex flex-wrap items-center justify-between gap-[0.5rem]">
        <h2 id="swap-title" className="text-[1.375rem] font-medium tracking-tight">
          Protected swap
        </h2>
        <div className="flex flex-wrap gap-[0.375rem]" aria-label="Chains">
          <Badge tone="tint" mono>Data: {props.dataSourceChain}</Badge>
          <Badge tone="abyss" mono>Execution: {props.executionChain}</Badge>
        </div>
      </div>

      <div className="mt-[1.25rem] grid gap-[0.75rem] md:grid-cols-2">
        <label className="block rounded-control bg-tint px-[1rem] py-[0.75rem] text-[0.8125rem] text-ink-muted">
          You pay (mUSDC)
          <input
            inputMode="decimal"
            value={props.amount}
            onChange={(event) => props.onAmount(event.target.value)}
            aria-invalid={!props.amountValid}
            className="mt-[0.25rem] block min-h-[2.75rem] w-full bg-transparent font-mono text-[1.5rem] tabular text-ink outline-none"
          />
        </label>
        <div className="rounded-control bg-tint px-[1rem] py-[0.75rem] text-[0.8125rem] text-ink-muted">
          You receive ({token.executionSymbol})
          <p className="mt-[0.25rem] min-h-[2.75rem] font-mono text-[1.5rem] tabular text-ink" data-testid="expected-out">
            {props.expectedOut ?? "…"}
          </p>
        </div>
      </div>
      <p className="mt-[0.5rem] text-[0.75rem] text-ink-muted text-pretty">
        Risk is scored on the real {token.symbol} on Base Mainnet. {token.executionSymbol} is its Base Sepolia stand-in, swapped at the mock router&apos;s fixed rate with 1% slippage tolerance.
      </p>
      {!props.amountValid && props.amount.trim() !== "" ? (
        <p role="alert" className="mt-[0.375rem] text-[0.75rem] text-ink">Enter an amount above 0 with at most 6 decimals.</p>
      ) : null}

      <div
        data-testid="bypass-callout"
        className={`mt-[1.25rem] rounded-control border border-dashed border-pink px-[1rem] py-[0.875rem] ${bypass ? "bg-pink-dim" : "bg-pure"}`}
      >
        <label className="flex cursor-pointer items-start gap-[0.75rem]">
          <input
            type="checkbox"
            checked={bypass}
            onChange={(event) => props.onBypass(event.target.checked)}
            className="mt-[0.25rem] h-[1.25rem] w-[1.25rem] accent-abyss"
          />
          <span>
            <span className="block text-[0.9375rem] font-medium">Bypass UI Pre-Check (Test Smart Contract Firewall)</span>
            <span className="mt-[0.125rem] block text-[0.8125rem] text-ink-muted text-pretty">
              Skips this page&apos;s block and sends your real signed attestation, so Base Sepolia returns the vault&apos;s own error. The transaction really reverts and costs a little test gas.
            </span>
          </span>
        </label>
        {bypass && props.simulation !== undefined ? (
          <p role="status" className="mt-[0.625rem] rounded-control bg-pure px-[0.75rem] py-[0.5rem] text-[0.8125rem]" data-testid="simulation-note">
            <span className="font-medium">Simulation said: </span>
            {props.simulation === null ? "the vault would accept this swap." : props.simulation.message}
          </p>
        ) : null}
      </div>

      <div className="mt-[1.25rem] flex flex-wrap items-center gap-[0.75rem]">
        <Button size="lg" variant={bypass && breached ? "pink" : "primary"} disabled={disabled} loading={props.busy} onClick={props.onSwap}>
          {bypass && breached ? "Send anyway and watch it revert" : "Swap with AegisGuard"}
        </Button>
        {props.blockedReason ? (
          <span className="inline-flex items-center gap-[0.4em] text-[0.8125rem] text-ink" role="status" data-testid="blocked-reason">
            {breached ? <BlockBar /> : <ShieldCheck />}
            {props.blockedReason}
          </span>
        ) : null}
      </div>

      {props.state.status !== "idle" || props.state.notice ? (
        <div className="mt-[1.25rem] space-y-[0.5rem]">
          <TxLifecycleBar state={props.state} />
          {props.state.status === "confirmed" || props.state.status === "reverted" || props.state.notice ? (
            <Button variant="ghost" onClick={props.onReset}>
              Dismiss
            </Button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
