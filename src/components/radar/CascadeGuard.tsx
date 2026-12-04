"use client";

import { useId, useMemo, useState } from "react";
import { Bar, BarChart, Cell, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ArrowRight, BlockBar, ShieldCheck, WarnTriangle } from "@/components/icons";
import { fmtPct, fmtUsd, fmtUsdCompact } from "@/lib/format";
import type { MacroView, RadarResponse, RegimeResponse } from "@/lib/radar/schema";
import { computeSafetyScore } from "@/lib/risk/score";
import { estimatePriceImpact } from "@/lib/risk/slippage";

const REGIME_NOTE = { NORMAL: "Normal", ELEVATED: "Elevated", CASCADE_HALT: "Cascade halt" } as const;

export function impactTone(impactPct: number): { label: string; pass: boolean } {
  if (impactPct < 1) return { label: "Low impact", pass: true };
  if (impactPct < 5) return { label: "Moderate impact", pass: true };
  return { label: "High impact", pass: false };
}

function LiquidationChart({ macro }: { macro: MacroView }) {
  const halt = macro.regime !== "NORMAL";
  const data = [
    { window: "1h", usd: macro.total1hUsd, alert: halt },
    { window: "4h", usd: macro.total4hUsd, alert: false },
    { window: "24h", usd: macro.total24hUsd, alert: false },
  ];
  return (
    <figure data-testid="liquidation-chart">
      <div role="img" aria-label={`CEX liquidations: ${data.map((d) => `${d.window} ${fmtUsdCompact(d.usd)}`).join(", ")}`}>
        <ResponsiveContainer width="100%" height={190}>
          <BarChart data={data} margin={{ top: 22, right: 8, left: 8, bottom: 0 }}>
            <XAxis dataKey="window" tickLine={false} axisLine={false} stroke="#5C668A" />
            <YAxis hide domain={[0, "dataMax"]} />
            <Bar dataKey="usd" radius={[10, 10, 0, 0]} isAnimationActive={false}>
              {data.map((row) => (
                <Cell key={row.window} fill={row.alert ? "#FEB1D1" : "#74FFED"} stroke="#171F44" strokeWidth={row.alert ? 2 : 0} />
              ))}
              <LabelList dataKey="usd" position="top" formatter={(value: number) => fmtUsdCompact(value)} fill="#171F44" fontSize={12} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <table className="sr-only">
        <caption>CEX derivatives liquidations</caption>
        <tbody>
          {data.map((row) => (
            <tr key={row.window}>
              <th scope="row">{row.window}</th>
              <td>{fmtUsd(row.usd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption className="mt-[0.25rem] text-[0.75rem] text-ink-muted">
        Aggregate CEX derivatives liquidations. Elevated at {fmtUsdCompact(macro.thresholds.elevatedUsd)} and halt at {fmtUsdCompact(macro.thresholds.cascadeHaltUsd)} in one hour.
      </figcaption>
    </figure>
  );
}

function ShockSimulator({ token }: { token: RadarResponse }) {
  const id = useId();
  const [deltaPct, setDeltaPct] = useState(0);
  const [tradeUsd, setTradeUsd] = useState(1000);
  const pool = Number(token.risk.attested.poolLiquidityUsd);
  const { impact, score } = useMemo(() => {
    const delta = deltaPct / 100;
    const attested = token.risk.attested;
    return {
      impact: estimatePriceImpact(tradeUsd, pool, delta),
      // Contraction removes pool depth; the other score inputs stay as attested.
      score: computeSafetyScore({
        devSniperBps: attested.devSniperBps,
        top10Bps: attested.top10Bps,
        flags: attested.criticalRiskFlags & 0x7f,
        poolLiquidityUsd: Math.floor(pool * (1 - delta)),
        regime: token.risk.regime,
      }).score,
    };
  }, [deltaPct, tradeUsd, pool, token]);
  const tone = impactTone(impact.priceImpactPct);
  const Icon = tone.pass ? ShieldCheck : WarnTriangle;
  const baseline = token.risk.failClosed ? 0 : token.risk.safetyScore;
  return (
    <div className="rounded-card-sm border border-hairline bg-pure p-[1.25rem]" data-testid="shock-simulator">
      <h4 className="text-[1rem] font-medium text-ink">Shock simulator for {token.token.symbol}</h4>
      <p className="mt-[0.25rem] text-[0.8125rem] text-ink-muted">Drag to model a BTC drawdown that makes LPs pull depth from the pool.</p>
      <div className="mt-[1rem] grid gap-[1rem] sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-delta`} className="flex justify-between text-[0.8125rem] font-medium text-ink">
            <span>BTC drawdown and LP contraction</span>
            <span className="font-mono tabular">{deltaPct}%</span>
          </label>
          <input
            id={`${id}-delta`}
            type="range"
            min={0}
            max={50}
            step={1}
            value={deltaPct}
            onChange={(event) => setDeltaPct(Number(event.target.value))}
            className="mt-[0.5rem] h-[2.75rem] w-full accent-[#171F44]"
          />
        </div>
        <div>
          <label htmlFor={`${id}-trade`} className="text-[0.8125rem] font-medium text-ink">
            Trade size (USDC)
          </label>
          <input
            id={`${id}-trade`}
            type="number"
            min={0}
            step={100}
            value={tradeUsd}
            onChange={(event) => setTradeUsd(Math.max(0, Number(event.target.value) || 0))}
            className="mt-[0.5rem] min-h-[2.75rem] w-full rounded-control border border-hairline px-[0.875rem] font-mono text-[0.875rem]"
          />
        </div>
      </div>
      <dl className="mt-[1rem] grid grid-cols-2 gap-[0.75rem] text-[0.8125rem] sm:grid-cols-3">
        <div>
          <dt className="text-ink-muted">Effective depth</dt>
          <dd className="font-mono tabular text-ink">{fmtUsd(impact.effectiveDepthUsd)}</dd>
        </div>
        <div>
          <dt className="text-ink-muted">Price impact</dt>
          <dd className="font-mono tabular text-ink" data-testid="price-impact">
            {fmtPct(impact.priceImpactPct, 2)}
          </dd>
        </div>
        <div>
          <dt className="text-ink-muted">Safety score</dt>
          <dd className="font-mono tabular text-ink" data-testid="shock-score">
            {baseline}
            <ArrowRight aria-hidden="true" className="mx-[0.375rem] inline-block h-[0.875em] w-[0.875em] align-[-0.1em]" />
            <span className="sr-only"> to </span>
            {token.risk.failClosed ? 0 : score}
          </dd>
        </div>
      </dl>
      <p
        className={`mt-[0.875rem] inline-flex items-center gap-[0.4rem] rounded-pill px-[0.875rem] py-[0.3rem] text-eyebrow uppercase text-abyss ${tone.pass ? "bg-jade" : "bg-pink"}`}
        data-testid="impact-tone"
      >
        <Icon aria-hidden="true" /> {tone.label}
      </p>
    </div>
  );
}

export function CascadeGuard({ regime, token }: { regime: RegimeResponse | null; token: RadarResponse | null }) {
  const macro = regime?.macro ?? token?.macro ?? null;
  if (!macro) {
    return <div className="h-[16rem] animate-pulse rounded-card-sm bg-tint" role="status" aria-busy="true" aria-label="Loading liquidation data" />;
  }
  const RegimeIcon = macro.regime === "NORMAL" ? ShieldCheck : macro.regime === "ELEVATED" ? WarnTriangle : BlockBar;
  return (
    <div className="space-y-[1rem]" data-testid="cascade-guard">
      <div className="flex flex-wrap items-center gap-[0.75rem]">
        <span className={`inline-flex items-center gap-[0.4rem] rounded-pill px-[0.875rem] py-[0.3rem] text-eyebrow uppercase text-abyss ${macro.regime === "NORMAL" ? "bg-jade" : "bg-pink"}`}>
          <RegimeIcon aria-hidden="true" /> {REGIME_NOTE[macro.regime]}
        </span>
        <span className="text-[0.8125rem] text-ink-muted">1h liquidations {fmtUsdCompact(macro.total1hUsd)}</span>
      </div>
      <LiquidationChart macro={macro} />
      {regime?.topAssets && regime.topAssets.length > 0 ? (
        <ul className="grid gap-[0.5rem] sm:grid-cols-3" aria-label="Top liquidated assets, last hour">
          {regime.topAssets.map((asset) => (
            <li key={asset.symbol} className="flex items-baseline justify-between rounded-control border border-hairline bg-pure px-[0.875rem] py-[0.625rem] text-[0.8125rem]">
              <span className="font-medium text-ink">{asset.symbol}</span>
              <span className="font-mono tabular text-ink-muted">{fmtUsdCompact(asset.total1hUsd)} / 1h</span>
            </li>
          ))}
        </ul>
      ) : null}
      {token ? (
        <ShockSimulator token={token} key={token.token.symbol} />
      ) : (
        <p className="rounded-control border border-dashed border-hairline p-[1rem] text-[0.8125rem] text-ink-muted">
          Scan a token above to model how a drawdown would hit its exit slippage and safety score.
        </p>
      )}
    </div>
  );
}
