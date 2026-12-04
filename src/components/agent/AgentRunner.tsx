"use client";

import { useState } from "react";
import { BlockBar, RadarPulse, ShieldCheck } from "@/components/icons";
import { PresetPills } from "@/components/radar/TokenXRay";
import { TxLifecycleBar } from "@/components/tx/TxLifecycleBar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import type { AgentResponse, AgentStepView } from "@/lib/agent/schema";
import type { AgentTradeInput } from "@/hooks/useAgentRun";
import type { DecodedContractError } from "@/lib/contracts/decodeContractError";
import type { FetchState } from "@/lib/radar/fetchState";
import { getPreset, resolveToken } from "@/lib/registry/tokens";
import type { TxState } from "@/lib/tx/lifecycle";
import { FailClosedBanner } from "@/components/radar/FailClosedBanner";
import { HandshakeStages } from "./HandshakeStages";

export interface AgentRunnerProps {
  ready: { agent: boolean; funded: boolean; granted: boolean };
  audit: { state: FetchState<AgentResponse>; run: (token: string, amountUsdc: number) => Promise<AgentResponse | null>; data: AgentResponse | null };
  trade: { trade: (input: AgentTradeInput) => Promise<void>; state: TxState; busy: boolean; simulation: DecodedContractError | null | undefined; reset: () => void };
  /** Expected minimum output for the amount, computed from the router rate by the screen. */
  minOutFor: (tokenSepolia: `0x${string}`, amountUsdc: string) => bigint;
  owner: `0x${string}` | undefined;
}

function StepRow({ step }: { step: AgentStepView }) {
  const Icon = step.ok ? ShieldCheck : BlockBar;
  const label = step.pending ? "Next, in your browser" : step.skipped ? "Skipped" : step.ok ? "Done" : "Stopped";
  return (
    <li data-kind={step.kind} className="rounded-card-sm border border-hairline bg-pure p-[0.875rem]">
      <div className="flex flex-wrap items-center justify-between gap-[0.5rem]">
        <h4 className="text-[0.9375rem] font-medium">{step.title}</h4>
        <span className={`inline-flex items-center gap-[0.35em] rounded-pill px-[0.7em] py-[0.25em] text-eyebrow uppercase ${step.ok ? "bg-jade text-abyss" : "bg-pink text-abyss"}`}>
          <Icon /> {label}
        </span>
      </div>
      <p className="mt-[0.375rem] text-[0.8125rem] text-ink-muted text-pretty">{step.reasoning}</p>
      {step.tools.length > 0 ? (
        <p className="mt-[0.25rem] flex flex-wrap items-center gap-x-[0.75rem] gap-y-[0.25rem] font-mono text-[0.75rem] tabular text-ink-muted" data-testid="step-meta">
          <span>{step.tools.join(" + ")}</span>
          <span>{Math.round(step.latencyMs)} ms</span>
          <span>{step.cacheHit ? "cache hit" : "live call"}</span>
        </p>
      ) : null}
    </li>
  );
}

/** "Run AI Agent Audit & Trade": a fixed rule pipeline, its reasoning, and an executeAgentSwap attempt that confirms or reverts. */
export function AgentRunner({ ready, audit, trade, minOutFor, owner }: AgentRunnerProps) {
  const [symbol, setSymbol] = useState(getPreset("clean").symbol);
  const [amount, setAmount] = useState("100");
  const [override, setOverride] = useState(false);
  const [note, setNote] = useState("");
  const token = resolveToken(symbol);
  const data = audit.data;
  const loading = audit.state.status === "loading";
  const preconditionsMet = ready.agent && ready.funded && ready.granted && owner !== undefined;

  const run = async () => {
    if (!owner) return;
    setNote("");
    trade.reset();
    const amountNumber = Number(amount);
    if (!Number.isFinite(amountNumber) || amountNumber <= 0) return setNote("Enter an amount above 0.");
    const result = await audit.run(symbol, amountNumber);
    if (!result) return;
    if (result.report.decision === "HALT") {
      setNote("The audit halted because data was missing or untrusted, so no transaction was sent. The override only applies when the agent refuses on the rules.");
      return;
    }
    if (result.report.decision === "BLOCK" && !override) {
      setNote("The agent refused to trade, so no transaction was sent. Switch on the override to see what the contracts would say.");
      return;
    }
    await trade.trade({
      owner,
      tokenOut: token.sepoliaAddress,
      amountUsdc: String(Math.min(amountNumber, result.report.swap.amountUsdc || amountNumber)),
      minAmountOut: minOutFor(token.sepoliaAddress, amount),
      override: override && result.report.decision === "BLOCK",
    });
  };

  return (
    <section aria-labelledby="runner-title" className="rounded-card bg-abyss p-[1.5rem] text-ink-on-dark md:p-[2rem]">
      <p className="text-eyebrow uppercase text-jade">Autonomous agent sandbox</p>
      <h2 id="runner-title" className="mt-[0.25rem] text-[1.375rem] font-medium tracking-tight">
        Run AI Agent Audit &amp; Trade
      </h2>
      <p className="mt-[0.25rem] max-w-[46rem] text-[0.875rem] text-ink-on-dark-muted text-pretty">
        The agent reads CoinMarketCap through an authenticated MCP server (a fixed allowlist of read-only tools), verifies onchain risk, then decides by fixed rules. If it trades, it signs <span className="font-mono">executeAgentSwap</span> with its own key in this tab, and the contracts have the last word.
      </p>

      <ul className="mt-[1rem] flex flex-wrap gap-[0.5rem]" aria-label="Preconditions">
        {[
          ["Agent generated", ready.agent],
          ["Agent has gas", ready.funded],
          ["Budget granted", ready.granted],
        ].map(([label, ok]) => (
          <li key={String(label)}>
            <Badge tone={ok ? "jade" : "pink"} icon={ok ? <ShieldCheck /> : <BlockBar />}>
              {label}
            </Badge>
          </li>
        ))}
      </ul>

      <div className="mt-[1rem] space-y-[0.75rem] rounded-card-sm bg-pure p-[1rem] text-ink">
        <PresetPills active={symbol} onPick={(next) => { setSymbol(next); if (audit.data) trade.reset(); }} disabled={loading || trade.busy} />
        <div className="flex flex-wrap items-end gap-[0.75rem]">
          <label className="text-[0.8125rem] text-ink-muted">
            Amount (USDC)
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-[0.25rem] block min-h-[2.75rem] w-[10rem] rounded-control border border-hairline px-[0.75rem] font-mono text-[1rem] text-ink" />
          </label>
          <Button variant="primary" size="lg" disabled={!preconditionsMet || loading || trade.busy} loading={loading || trade.busy} onClick={() => void run()}>
            Run AI Agent Audit &amp; Trade
          </Button>
        </div>
        <label className="flex cursor-pointer items-start gap-[0.75rem] rounded-control border border-dashed border-pink px-[1rem] py-[0.75rem]">
          <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} className="mt-[0.25rem] h-[1.25rem] w-[1.25rem] accent-abyss" />
          <span className="text-[0.8125rem]">
            <span className="block text-[0.9375rem] font-medium">Let the agent ignore its own BLOCK</span>
            Sends the swap even if the agent refuses it, so the budget guard and vault return their real onchain error.
          </span>
        </label>
        {!preconditionsMet ? <p className="text-[0.8125rem] text-ink-muted">Generate the agent, send it gas and grant it a budget first (the cards above).</p> : null}
      </div>

      {audit.state.status === "error" ? (
        <div className="mt-[1rem] text-ink">
          <FailClosedBanner error={audit.state.error} httpStatus={audit.state.httpStatus} onRetry={() => void run()} />
        </div>
      ) : null}

      {loading && !data ? <div className="mt-[1rem] h-[10rem] animate-pulse rounded-card-sm bg-abyss-elevated" role="status" aria-busy="true" aria-label="Agent is working" /> : null}

      {data ? (
        <div className="mt-[1.25rem] space-y-[1rem] text-ink" data-testid="agent-report">
          <HandshakeStages data={data} />
          <ol className="space-y-[0.5rem]" aria-label="Agent reasoning steps">
            {data.report.steps.map((step, index) => <StepRow key={`${step.kind}-${index}`} step={step} />)}
          </ol>
          <div className="flex flex-wrap items-center gap-[0.75rem] rounded-card-sm bg-pure p-[1rem]" data-testid="agent-decision">
            <Badge tone={data.report.decision === "TRADE" ? "jade" : "pink"} icon={data.report.decision === "TRADE" ? <ShieldCheck /> : <BlockBar />}>
              Decision: {data.report.decision}
            </Badge>
            <span className="text-[0.8125rem] text-ink-muted" data-testid="call-ledger">
              MCP calls: {data.mcp.ledger.mcpCalls} live, {data.mcp.ledger.cacheHits} saved by cache
              {data.mcp.callsRemainingThisHour !== null ? ` · Audits remaining this hour: ${data.mcp.callsRemainingThisHour} of ${data.mcp.auditsPerHour}` : ""}
            </span>
            {data.report.reasons.length > 0 ? (
              <ul className="w-full list-disc pl-[1.25rem] text-[0.8125rem]">
                {data.report.reasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            ) : null}
          </div>
        </div>
      ) : null}

      {note ? <p role="status" className="mt-[1rem] text-[0.875rem]" data-testid="agent-note">{note}</p> : null}

      {trade.state.status !== "idle" || trade.state.notice ? (
        <div className="mt-[1rem] space-y-[0.5rem] rounded-card-sm bg-pure p-[1rem] text-ink" data-testid="agent-swap">
          <h3 className="flex items-center gap-[0.5rem] text-[1rem] font-medium"><RadarPulse /> executeAgentSwap attempt</h3>
          {override && trade.simulation !== undefined ? (
            <p role="status" className="rounded-control bg-tint px-[0.75rem] py-[0.5rem] text-[0.8125rem]" data-testid="agent-simulation">
              <span className="font-medium">Simulation said: </span>
              {trade.simulation === null ? "the contracts would accept this swap." : trade.simulation.message}
            </p>
          ) : null}
          <TxLifecycleBar state={trade.state} />
          {trade.state.status === "confirmed" || trade.state.status === "reverted" || trade.state.notice ? <Button variant="ghost" onClick={trade.reset}>Dismiss</Button> : null}
        </div>
      ) : null}
    </section>
  );
}
