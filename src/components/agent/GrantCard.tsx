"use client";

import { useEffect, useState } from "react";
import type { Address } from "viem";
import { BlockBar, ShieldCheck } from "@/components/icons";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { useAgentGrant, useGrant, useRevoke } from "@/hooks/useAgentGrant";
import { buildGrantInput, DURATION_OPTIONS, formatCountdown, remainingPercent } from "@/lib/agent/grantForm";
import { deployed } from "@/lib/contracts/calls";
import { showUsdc } from "@/lib/swap/amount";

/** Create, view and revoke the agent's on-chain budget (AgentBudgetGuard). Revoking is one click and always available. */
export function GrantCard({ agent, connected }: { agent: Address | undefined; connected: boolean }) {
  const [now, setNow] = useState(() => BigInt(Math.floor(Date.now() / 1000)));
  useEffect(() => {
    const timer = setInterval(() => setNow(BigInt(Math.floor(Date.now() / 1000))), 1000);
    return () => clearInterval(timer);
  }, []);

  const { grant, remaining, isActive } = useAgentGrant(agent, undefined, now);
  const create = useGrant();
  const revoke = useRevoke();
  const [total, setTotal] = useState("500");
  const [perTx, setPerTx] = useState("100");
  const [duration, setDuration] = useState<number>(DURATION_OPTIONS[0].seconds);
  const [error, setError] = useState("");

  const hasGrant = grant !== undefined && grant.active;
  const percent = grant ? remainingPercent(grant.totalBudget, grant.spentAmount) : 0;
  const expired = hasGrant && BigInt(grant.expiresAt) < now;

  const submit = () => {
    if (!agent) return;
    const built = buildGrantInput({ agent, token: deployed("mUSDC"), totalUsdc: total, perTxUsdc: perTx, durationSec: duration });
    if (!built.ok) return setError(built.error);
    setError("");
    void create.grant(built.value);
  };

  return (
    <section aria-labelledby="grant-title" className="rounded-card bg-pure p-[1.5rem] shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-[0.5rem]">
        <h2 id="grant-title" className="text-[1.25rem] font-medium tracking-tight">
          Agent session grant
        </h2>
        {hasGrant ? (
          <Badge tone={expired ? "pink" : "jade"} icon={expired ? <BlockBar /> : <ShieldCheck />}>
            {expired ? "Expired" : "Active"}
          </Badge>
        ) : (
          <Badge tone="tint">No grant</Badge>
        )}
      </div>
      <p className="mt-[0.25rem] text-[0.8125rem] text-ink-muted text-pretty">
        The agent may spend only from your vault, only in mock USDC, only up to this budget and cap, and only until it expires. Your risk policy still applies to every swap.
      </p>

      {hasGrant && grant ? (
        <div className="mt-[1rem] space-y-[0.875rem]" data-testid="grant-details">
          <dl className="grid grid-cols-2 gap-[0.75rem] text-[0.875rem]">
            <div className="rounded-control bg-tint px-[0.9rem] py-[0.6rem]">
              <dt className="text-eyebrow uppercase text-ink-muted">Per-swap cap</dt>
              <dd className="font-mono tabular" data-testid="grant-cap">{showUsdc(grant.maxPerTxAmount)} USDC</dd>
            </div>
            <div className="rounded-control bg-tint px-[0.9rem] py-[0.6rem]">
              <dt className="text-eyebrow uppercase text-ink-muted">Session</dt>
              <dd className="font-mono tabular" data-testid="grant-countdown">{formatCountdown(BigInt(grant.expiresAt), now)}</dd>
            </div>
          </dl>
          <div>
            <div className="mb-[0.375rem] flex justify-between text-[0.8125rem]">
              <span className="text-ink-muted">Remaining budget</span>
              <span className="font-mono tabular" data-testid="grant-remaining">
                {showUsdc(remaining)} of {showUsdc(grant.totalBudget)} USDC · {percent}%
              </span>
            </div>
            <div className="h-[0.75rem] overflow-hidden rounded-pill bg-tint" role="progressbar" aria-label="Remaining budget" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
              <div className="h-full rounded-pill bg-jade" style={{ width: `${percent}%` }} />
            </div>
          </div>
          <Button variant="pink" disabled={!connected || revoke.busy || !agent} loading={revoke.busy} onClick={() => agent && void revoke.revoke(agent)}>
            Revoke agent
          </Button>
          {!isActive && !expired ? <p className="text-[0.75rem] text-ink-muted">The grant is not active.</p> : null}
        </div>
      ) : (
        <div className="mt-[1rem] space-y-[0.75rem]">
          <div className="grid gap-[0.75rem] sm:grid-cols-3">
            <label className="text-[0.8125rem] text-ink-muted">
              Total budget (USDC)
              <input inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} className="mt-[0.25rem] block min-h-[2.75rem] w-full rounded-control border border-hairline px-[0.75rem] font-mono text-[1rem] text-ink" />
            </label>
            <label className="text-[0.8125rem] text-ink-muted">
              Per-swap cap (USDC)
              <input inputMode="decimal" value={perTx} onChange={(e) => setPerTx(e.target.value)} className="mt-[0.25rem] block min-h-[2.75rem] w-full rounded-control border border-hairline px-[0.75rem] font-mono text-[1rem] text-ink" />
            </label>
            <label className="text-[0.8125rem] text-ink-muted">
              Lasts
              <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="mt-[0.25rem] block min-h-[2.75rem] w-full rounded-control border border-hairline bg-pure px-[0.75rem] text-[1rem] text-ink">
                {DURATION_OPTIONS.map((option) => (
                  <option key={option.seconds} value={option.seconds}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error ? <p role="alert" className="text-[0.8125rem] text-ink">{error}</p> : null}
          <Button variant="dark" disabled={!connected || !agent || create.busy} loading={create.busy} onClick={submit}>
            Grant budget to agent
          </Button>
          {!agent ? <p className="text-[0.75rem] text-ink-muted">Generate the test agent first.</p> : !connected ? <p className="text-[0.75rem] text-ink-muted">Connect your wallet to grant a budget.</p> : null}
        </div>
      )}

      {[{ key: "grant", s: create }, { key: "revoke", s: revoke }].map(({ key, s }) =>
        s.state.status !== "idle" ? (
          <div key={key} className="mt-[1rem] space-y-[0.5rem]">
            <TxLifecycleBar state={s.state} showAttesting={false} />
            {s.state.status === "confirmed" || s.state.status === "reverted" ? <Button variant="ghost" onClick={s.reset}>Dismiss</Button> : null}
          </div>
        ) : null,
      )}
    </section>
  );
}
