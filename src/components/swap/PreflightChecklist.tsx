import { BlockBar, ShieldCheck } from "@/components/icons";
import type { PreflightResult } from "@/lib/swap/preflight";
import { cn } from "@/lib/cn";

/**
 * Side-by-side: the wallet's onchain policy against fresh CoinMarketCap numbers (design.md §8.2). Every row prints the
 * numbers and the verdict as text with an icon, so it never relies on colour.
 */
export function PreflightChecklist({ result, token }: { result: PreflightResult; token: string }) {
  return (
    <section aria-labelledby="preflight-title" className="rounded-card-sm border border-hairline bg-pure p-[1.25rem]">
      <div className="flex flex-wrap items-baseline justify-between gap-[0.5rem]">
        <h3 id="preflight-title" className="text-[1rem] font-medium">
          Live pre-flight policy checklist
        </h3>
        <span className="text-[0.75rem] text-ink-muted">Your onchain policy vs. fresh data for {token}</span>
      </div>
      {!result.policySet ? (
        <p role="note" className="mt-[0.75rem] rounded-control bg-pink-dim px-[0.9rem] py-[0.6rem] text-[0.8125rem] text-ink">
          No policy is saved for this wallet, so the vault blocks every swap. Save one on the Radar page, or use the Quick-Start below.
        </p>
      ) : null}
      <ul className="mt-[0.75rem] divide-y divide-hairline" data-testid="preflight-rows">
        {result.rows.map((row) => {
          const breach = row.status === "BREACH";
          return (
            <li key={row.id} data-status={row.status} className="flex flex-wrap items-center justify-between gap-x-[1rem] gap-y-[0.25rem] py-[0.625rem]">
              <span className="text-[0.875rem] font-medium">{row.label}</span>
              <span className="font-mono text-[0.8125rem] tabular text-ink-muted">
                {row.actual} {row.relation} {row.limit}
              </span>
              <span
                className={cn(
                  "inline-flex items-center gap-[0.35em] rounded-pill px-[0.75em] py-[0.25em] text-eyebrow uppercase",
                  breach ? "bg-pink text-abyss" : "bg-jade text-abyss",
                )}
              >
                {breach ? <BlockBar /> : <ShieldCheck />}
                {row.status}
              </span>
            </li>
          );
        })}
      </ul>
      {result.firstBreach ? (
        <p className="mt-[0.75rem] text-[0.8125rem] text-ink-muted">
          The vault would revert with <span className="font-mono text-ink">{result.firstBreach.vaultError}</span>.
        </p>
      ) : (
        <p className="mt-[0.75rem] text-[0.8125rem] text-ink-muted">Every check passes with the latest data.</p>
      )}
    </section>
  );
}
