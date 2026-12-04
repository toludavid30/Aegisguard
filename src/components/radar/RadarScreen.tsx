"use client";

import { useState, type ReactNode } from "react";
import { StatusRibbon } from "@/components/shell/StatusRibbon";
import { useRadar, useRegime } from "@/hooks/useRadar";
import { useStream } from "@/hooks/useStream";
import { currentData } from "@/lib/radar/fetchState";
import { CascadeGuard } from "./CascadeGuard";
import { FailClosedBanner } from "./FailClosedBanner";
import { LiveToasts } from "./LiveToasts";
import { PolicyEditor } from "./PolicyEditor";
import { PresetPills, SearchBar, XRayResult } from "./TokenXRay";

function Panel({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="rounded-card bg-pure p-[1.5rem] shadow-sm md:p-[2rem]">
      <h2 id={id} className="text-[1.375rem] font-medium tracking-tight text-ink">
        {title}
      </h2>
      <p className="mb-[1.25rem] mt-[0.25rem] text-[0.875rem] text-ink-muted text-pretty">{subtitle}</p>
      {children}
    </section>
  );
}

function XRaySkeleton() {
  return (
    <div className="space-y-[1rem]" role="status" aria-busy="true" aria-label="Scanning token" data-testid="xray-skeleton">
      <div className="h-[2rem] w-[14rem] animate-pulse rounded-pill bg-tint" />
      <div className="grid gap-[1rem] md:grid-cols-[18rem_1fr]">
        <div className="h-[14rem] animate-pulse rounded-card-sm bg-tint" />
        <div className="h-[14rem] animate-pulse rounded-card-sm bg-tint" />
      </div>
      <div className="h-[6rem] animate-pulse rounded-card-sm bg-tint" />
    </div>
  );
}

export function RadarScreen() {
  const radar = useRadar();
  const regime = useRegime();
  const stream = useStream();
  const [active, setActive] = useState<string | null>(null);
  const [lastQuery, setLastQuery] = useState<string | null>(null);

  const scan = (query: string) => {
    setLastQuery(query);
    setActive(query.toUpperCase());
    void radar.load(query);
  };
  const loading = radar.state.status === "loading";

  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <StatusRibbon active="radar" />
      <main className="mx-auto max-w-shell space-y-[1.5rem] px-[1.25rem] py-[2rem]">
        <div>
          <h1 className="text-[2rem] font-medium tracking-tight text-balance md:text-[2.5rem]">Risk Radar</h1>
          <p className="mt-[0.375rem] max-w-[46rem] text-[1rem] text-ink-muted text-pretty">
            Live CoinMarketCap data from Base Mainnet scores a token and checks the market regime. Your onchain policy decides what the vault lets through on Base Sepolia.
          </p>
        </div>

        <Panel id="xray-title" title="Token X-Ray" subtitle="Pick a preset or paste a registered Base token to see who holds it, what its contract allows and how deep its pool is.">
          <div className="space-y-[1rem]">
            <PresetPills active={active} onPick={scan} disabled={loading} />
            <SearchBar onScan={scan} busy={loading} />
            {radar.state.status === "idle" ? (
              <p className="rounded-control border border-dashed border-hairline p-[1rem] text-[0.875rem] text-ink-muted" data-testid="xray-empty">
                Nothing scanned yet. Choose Preset A for a passing swap or Preset B to see a risky token get blocked.
              </p>
            ) : null}
            {radar.state.status === "error" ? (
              <FailClosedBanner error={radar.state.error} httpStatus={radar.state.httpStatus} {...(lastQuery ? { onRetry: () => scan(lastQuery) } : {})} />
            ) : null}
            {loading && !currentData(radar.state) ? <XRaySkeleton /> : null}
            {radar.state.status !== "error" && radar.data ? (
              <div className={loading ? "opacity-60 transition-opacity" : ""} aria-busy={loading}>
                <XRayResult data={radar.data} />
              </div>
            ) : null}
            <LiveToasts stream={stream} />
          </div>
        </Panel>

        <Panel id="cascade-title" title="CascadeGuard" subtitle="Global derivatives liquidations set the macro regime. Stress-test the pool against an LP exodus before you trade.">
          {regime.state.status === "error" && !regime.data ? (
            <FailClosedBanner error={regime.state.error} httpStatus={regime.state.httpStatus} onRetry={() => void regime.refresh()} />
          ) : (
            <CascadeGuard regime={regime.data} token={radar.state.status === "ready" ? radar.state.data : null} />
          )}
        </Panel>

        <Panel id="policy-title" title="Onchain policy" subtitle="These limits live in AegisGuardVault. A swap that breaks any of them reverts onchain, whatever this page shows.">
          <PolicyEditor />
        </Panel>
      </main>
    </div>
  );
}
