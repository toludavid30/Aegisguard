"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, BlockBar, ShieldCheck } from "@/components/icons";
import { PresetPills } from "@/components/radar/TokenXRay";
import { Button } from "@/components/ui/Button";
import { useRadar } from "@/hooks/useRadar";
import { fmtUsdCompact } from "@/lib/format";
import { describeVerdict } from "@/lib/landing/verdict";
import { getPreset } from "@/lib/registry/tokens";
import { Enter } from "./Reveal";

/** A small live preview of the risk read. It only calls the API when asked, so scrolling past costs nothing. */
export function TerminalPreview() {
  const radar = useRadar();
  const [symbol, setSymbol] = useState(getPreset("clean").symbol);
  const data = radar.data;
  const loading = radar.state.status === "loading";
  const verdict = data ? describeVerdict(data.risk.attested, data.risk.failClosed) : null;

  return (
    <section id="terminal" aria-labelledby="terminal-title" className="bg-canvas px-[1.25rem] py-[5rem] md:px-[2rem] md:py-[7rem]">
      <div className="mx-auto max-w-[64rem]">
        <p className="text-eyebrow uppercase text-ink-muted">Try it</p>
        <h2 id="terminal-title" className="mt-[0.5rem] text-[clamp(1.75rem,4vw,3rem)] font-medium leading-[1.1] tracking-tight text-abyss">
          A live risk read, right here
        </h2>
        <p className="mt-[0.75rem] max-w-[40rem] text-[1rem] text-ink-muted text-pretty">
          Pick a preset and read it from CoinMarketCap now. Nothing is cached in the page and nothing here is sample data.
        </p>
        <Enter onScroll className="mt-[1.5rem] rounded-card bg-abyss p-[1.5rem] text-ink-on-dark md:p-[2rem]">
          <div className="rounded-card-sm bg-pure p-[1rem] text-ink">
            <PresetPills active={symbol} onPick={setSymbol} disabled={loading} />
          </div>
          <div className="mt-[1rem] flex flex-wrap items-center gap-[1rem]">
            <Button variant="primary" loading={loading} onClick={() => void radar.load(symbol)}>
              Run live risk read
            </Button>
            <Link href="/agent" prefetch={false} className="inline-flex min-h-[2.75rem] items-center gap-[0.5rem] text-[0.875rem] text-jade underline underline-offset-4">
              Run an MCP agent audit <ArrowRight aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-[1.25rem] min-h-[7rem]" aria-live="polite" data-testid="terminal-result">
            {loading ? <div className="h-[7rem] animate-pulse rounded-card-sm bg-abyss-elevated" role="status" aria-busy="true" aria-label="Reading live data" /> : null}
            {radar.state.status === "error" ? (
              <p role="alert" className="rounded-control bg-pink-dim px-[1rem] py-[0.75rem] text-[0.875rem]">
                <BlockBar className="mr-[0.4rem] inline" aria-hidden="true" />
                {radar.state.error.failClosed ? "Fail closed: " : ""}
                {radar.state.error.message}
              </p>
            ) : null}
            {data && verdict && !loading ? (
              <dl className="grid gap-[1rem] sm:grid-cols-4">
                <div>
                  <dt className="text-eyebrow uppercase text-ink-on-dark-muted">Token</dt>
                  <dd className="font-mono text-[1.25rem]">{data.token.symbol}</dd>
                </div>
                <div>
                  <dt className="text-eyebrow uppercase text-ink-on-dark-muted">Safety score</dt>
                  <dd className={`font-mono text-[1.25rem] tabular ${verdict.passing ? "text-jade" : "text-pink"}`}>
                    {data.risk.safetyScore} / 100
                  </dd>
                </div>
                <div>
                  <dt className="text-eyebrow uppercase text-ink-on-dark-muted">Market regime</dt>
                  <dd className="font-mono text-[1.25rem]">{data.macro.regime} · {fmtUsdCompact(data.macro.total1hUsd)}/1h</dd>
                </div>
                <div>
                  <dt className="text-eyebrow uppercase text-ink-on-dark-muted">Verdict</dt>
                  <dd className="flex items-center gap-[0.4rem] text-[1rem]">
                    {verdict.passing ? <ShieldCheck className="text-jade" aria-hidden="true" /> : <BlockBar className="text-pink" aria-hidden="true" />}
                    {verdict.text}
                  </dd>
                </div>
              </dl>
            ) : null}
            {!data && radar.state.status === "idle" ? <p className="text-[0.875rem] text-ink-on-dark-muted">Run a read to see the live score, regime and verdict.</p> : null}
          </div>
        </Enter>
      </div>
    </section>
  );
}
