import { ArrowUpRight, BlockBar, ShieldCheck } from "@/components/icons";
import { EXECUTION_CHAIN } from "@/lib/contracts/chains";
import type { TxState, TxStatus } from "@/lib/tx/lifecycle";
import { buildTxExplorerUrl } from "@/onchain-facts";

const LABELS: Record<TxStatus, string> = {
  idle: "Ready",
  attesting: "Attesting (EIP-712)",
  awaiting_wallet: "Awaiting wallet",
  confirming_onchain: "Confirming onchain",
  confirmed: "Confirmed",
  reverted: "Reverted",
};

const ORDER: readonly TxStatus[] = ["idle", "attesting", "awaiting_wallet", "confirming_onchain", "confirmed"];

/**
 * The five-state transaction lifecycle (rules.md §6.3): idle, attesting, awaiting_wallet, confirming_onchain,
 * then confirmed (receipt link) or reverted (the decoded custom error). `showAttesting` is false for writes that
 * need no relayer attestation, such as saving a policy.
 */
export function TxLifecycleBar({ state, showAttesting = true }: { state: TxState; showAttesting?: boolean }) {
  const steps = ORDER.filter((step) => showAttesting || step !== "attesting");
  const reverted = state.status === "reverted";
  const currentIndex = reverted ? steps.indexOf("confirming_onchain") : steps.indexOf(state.status);
  return (
    <div data-testid="tx-lifecycle" data-status={state.status} aria-live="polite">
      <ol className="flex flex-wrap gap-[0.5rem]">
        {steps.map((step, index) => {
          const done = state.status === "confirmed" ? true : index < currentIndex;
          const active = !reverted && index === currentIndex && state.status !== "idle";
          return (
            <li
              key={step}
              aria-current={active ? "step" : undefined}
              data-step={step}
              className={`inline-flex items-center gap-[0.35rem] rounded-pill border px-[0.75rem] py-[0.3rem] text-[0.75rem] font-medium ${
                active ? "border-abyss bg-abyss text-ink-on-dark" : done ? "border-jade bg-jade text-abyss" : "border-hairline bg-pure text-ink-muted"
              }`}
            >
              {done ? <ShieldCheck aria-hidden="true" /> : null}
              {LABELS[step]}
            </li>
          );
        })}
        {reverted ? (
          <li className="inline-flex items-center gap-[0.35rem] rounded-pill bg-pink px-[0.75rem] py-[0.3rem] text-[0.75rem] font-semibold text-abyss">
            <BlockBar aria-hidden="true" /> {LABELS.reverted}
          </li>
        ) : null}
      </ol>

      {state.status === "confirmed" && state.txHash ? (
        <div className="mt-[0.75rem] rounded-card-sm border border-jade bg-jade/20 p-[1rem]" role="status">
          <p className="text-[0.875rem] font-medium text-ink">Confirmed on {EXECUTION_CHAIN.name}.</p>
          <a
            href={buildTxExplorerUrl(EXECUTION_CHAIN.id, state.txHash)}
            target="_blank"
            rel="noreferrer"
            className="mt-[0.25rem] inline-flex items-center gap-[0.25rem] break-all font-mono text-[0.75rem] text-ink underline underline-offset-2"
          >
            {state.txHash} <ArrowUpRight aria-hidden="true" />
            <span className="sr-only">(opens Basescan)</span>
          </a>
        </div>
      ) : null}

      {reverted && state.error ? (
        <div className="mt-[0.75rem] rounded-card-sm border border-pink bg-pink/25 p-[1rem]" role="alert" data-testid="tx-revert">
          <p className="text-eyebrow uppercase text-ink">{state.preCheck ? "Blocked before sending" : "Reverted onchain"}</p>
          <p className="mt-[0.25rem] text-[0.9375rem] font-medium text-ink text-pretty">{state.error.message}</p>
          {state.error.name ? <p className="mt-[0.25rem] font-mono text-[0.75rem] text-ink-muted">{state.error.name}</p> : null}
          {state.txHash ? (
            <a
              href={buildTxExplorerUrl(EXECUTION_CHAIN.id, state.txHash)}
              target="_blank"
              rel="noreferrer"
              className="mt-[0.375rem] inline-flex items-center gap-[0.25rem] break-all font-mono text-[0.75rem] text-ink underline underline-offset-2"
            >
              {state.txHash} <ArrowUpRight aria-hidden="true" />
              <span className="sr-only">(opens Basescan)</span>
            </a>
          ) : null}
        </div>
      ) : null}

      {state.notice ? (
        <p className="mt-[0.75rem] rounded-control border border-hairline bg-tint px-[0.875rem] py-[0.625rem] text-[0.8125rem] text-ink" role="status">
          {state.notice}
        </p>
      ) : null}
    </div>
  );
}
