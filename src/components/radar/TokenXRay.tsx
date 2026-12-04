"use client";

import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { fmtPct, shortAddress } from "@/lib/format";
import type { RadarResponse } from "@/lib/radar/schema";
import { getPreset } from "@/lib/registry/tokens";
import { CohortBar } from "./CohortBar";
import { GoPlusMatrix } from "./GoPlusMatrix";
import { SafetyGauge } from "./SafetyGauge";

export const PRESET_LABELS = {
  clean: "Preset A: Clean Blue-Chip Pool",
  risky: "Preset B: High-Risk Sniper Token",
} as const;

/** The two pinned judge presets (rules.md §8.4): one reproduces a passing swap, the other a verified revert. */
export function PresetPills({ active, onPick, disabled }: { active: string | null; onPick: (symbol: string) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-[0.5rem]" role="group" aria-label="Judge presets">
      {(["clean", "risky"] as const).map((preset) => {
        const token = getPreset(preset);
        const pressed = active === token.symbol;
        return (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            aria-pressed={pressed}
            onClick={() => onPick(token.symbol)}
            className={`min-h-[2.75rem] rounded-pill border px-[1rem] text-[0.875rem] font-medium transition-colors disabled:opacity-50 ${
              pressed ? "border-abyss bg-abyss text-ink-on-dark" : "border-hairline bg-pure text-ink hover:bg-tint"
            }`}
          >
            {PRESET_LABELS[preset]} <span className="font-mono text-[0.75rem] opacity-70">({token.symbol})</span>
          </button>
        );
      })}
    </div>
  );
}

export function SearchBar({ onScan, busy }: { onScan: (query: string) => void; busy: boolean }) {
  const [query, setQuery] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (query.trim()) onScan(query.trim());
  };
  return (
    <form onSubmit={submit} className="flex flex-wrap gap-[0.5rem]" role="search">
      <label htmlFor="token-search" className="sr-only">
        Token symbol or Base address
      </label>
      <input
        id="token-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Token symbol or Base address"
        autoComplete="off"
        spellCheck={false}
        className="min-h-[2.75rem] min-w-0 flex-1 rounded-pill border border-hairline bg-pure px-[1.125rem] font-mono text-[0.875rem] text-ink placeholder:text-ink-subtle"
      />
      <Button type="submit" variant="dark" loading={busy} disabled={busy || query.trim() === ""}>
        {busy ? "Scanning…" : "Scan token"}
      </Button>
    </form>
  );
}

function Penalty({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex items-baseline justify-between gap-[0.5rem] text-[0.8125rem]">
      <span className="text-ink-on-dark-muted">{label}</span>
      <span className="font-mono tabular text-ink-on-dark">{value === 0 ? "0" : `-${value}`}</span>
    </li>
  );
}

export function XRayResult({ data }: { data: RadarResponse }) {
  const { token, xray, risk, security } = data;
  const concentration = xray.concentration;
  return (
    <div className="space-y-[1.25rem]" data-testid="xray-result">
      <div className="flex flex-wrap items-center gap-[0.5rem]">
        <h3 className="text-[1.5rem] font-medium tracking-tight text-ink">{token.symbol}</h3>
        <span className="text-[0.875rem] text-ink-muted">{token.name}</span>
        <Badge tone="outline" mono>
          Data: {data.dataSourceChain}
        </Badge>
        <Badge tone="outline" mono>
          Execution: {data.executionChain}
        </Badge>
        <Badge tone="tint" mono>
          {shortAddress(token.mainnetAddress)}
        </Badge>
      </div>

      <div className="grid gap-[1rem] md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="rounded-card-sm bg-abyss p-[1.25rem] text-ink-on-dark">
          <SafetyGauge score={risk.safetyScore} failClosed={risk.failClosed} />
          {risk.breakdown ? (
            <ul className="mt-[0.875rem] space-y-[0.25rem] border-t border-white/10 pt-[0.75rem]" aria-label="Score penalties">
              <Penalty label="Holder cohorts" value={risk.breakdown.cohort} />
              <Penalty label="Contract security" value={risk.breakdown.security} />
              <Penalty label="Pool liquidity" value={risk.breakdown.liquidity} />
              <Penalty label="Macro regime" value={risk.breakdown.macro} />
            </ul>
          ) : null}
        </div>
        <div className="space-y-[1rem]">
          <CohortBar cohorts={xray.cohorts} />
          {concentration ? (
            <div className="rounded-control border border-hairline bg-pure p-[0.875rem] text-[0.8125rem]" data-testid="concentration">
              <p className="font-medium text-ink">
                Top-10 holders (non-contract): <span className="font-mono tabular">{fmtPct(concentration.nonContractTop10Pct)}</span>
                <span className="text-ink-muted"> · raw {fmtPct(concentration.rawTop10Pct)}</span>
              </p>
              <p className="mt-[0.25rem] text-ink-muted text-pretty">
                {fmtPct(concentration.excludedContractPct)} of supply sits in {concentration.excludedContractCount} contracts CMC labels as
                smart contracts or LPs, and is left out of the attested figure. Unlabelled holders always count. Dev and sniper share:{" "}
                <span className="font-mono">{xray.devSniperPct === null ? "unknown" : fmtPct(xray.devSniperPct)}</span>.
              </p>
            </div>
          ) : null}
        </div>
      </div>

      <section aria-labelledby="goplus-title">
        <h4 id="goplus-title" className="mb-[0.5rem] text-eyebrow uppercase text-ink-muted">
          Go+ security matrix
        </h4>
        <GoPlusMatrix flags={risk.flags.bitmask} hasCoverage={security.hasCoverage} />
        <p className="mt-[0.5rem] text-[0.75rem] text-ink-muted">
          {security.hasCoverage ? `${security.itemsChecked} checks run, level "${security.securityLevel}".` : "No CMC security scan is available for this token."}
        </p>
      </section>

      {risk.reasons.length > 0 ? (
        <ul className="space-y-[0.25rem] rounded-control border border-pink bg-pink/25 p-[0.875rem] text-[0.8125rem] text-ink" data-testid="fail-reasons">
          {risk.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}

      <details className="rounded-control border border-hairline bg-pure">
        <summary className="min-h-[2.75rem] cursor-pointer px-[0.875rem] py-[0.75rem] text-[0.875rem] font-medium text-ink">Top holders</summary>
        <table className="w-full text-left text-[0.8125rem]">
          <thead className="text-ink-muted">
            <tr>
              <th className="px-[0.875rem] py-[0.375rem] font-medium">Holder</th>
              <th className="px-[0.875rem] py-[0.375rem] font-medium">Share</th>
              <th className="px-[0.875rem] py-[0.375rem] font-medium">Type</th>
            </tr>
          </thead>
          <tbody>
            {xray.holders.map((holder) => (
              <tr key={holder.address} className="border-t border-hairline">
                <td className="px-[0.875rem] py-[0.375rem] font-mono">{holder.label ?? shortAddress(holder.address)}</td>
                <td className="px-[0.875rem] py-[0.375rem] font-mono tabular">{fmtPct(holder.percent, 2)}</td>
                <td className="px-[0.875rem] py-[0.375rem]">{holder.isTaggedContract ? "Contract / LP" : "Wallet"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
