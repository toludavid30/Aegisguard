"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AegisMark, ArrowRight, ArrowUpRight, RadarPulse } from "@/components/icons";
import { BASESCAN_VAULT_URL, BENCHMARKS, FLOWS, GITHUB_URL, MODULES } from "@/lib/landing/content";
import { countUp, scrubProgress } from "@/lib/landing/motion";
import { Enter, LineReveal, WordReveal } from "./Reveal";
import { useLanding } from "./LandingContext";

const outlinePill =
  "inline-flex min-h-[2.75rem] items-center gap-[0.5rem] rounded-pill border border-abyss px-[1.25rem] text-[0.875rem] font-medium text-abyss transition-transform duration-[350ms] ease-crisp hover:scale-[1.04]";

export function MissionSection() {
  const { open } = useLanding();
  return (
    <section id="about" aria-labelledby="about-title" className="relative overflow-hidden bg-pure">
      <div className="mx-auto grid max-w-shell gap-[3rem] px-[1.25rem] py-[5rem] md:px-[2rem] md:py-[7rem] lg:grid-cols-2">
        <div className="relative flex flex-col justify-between gap-[3rem]">
          <RadarPulse aria-hidden="true" className="pointer-events-none absolute -left-[2rem] -top-[2rem] text-[20rem] text-abyss/[0.06] max-md:text-[12rem]" />
          <p className="relative text-eyebrow uppercase text-ink-muted">The protocol</p>
          <p className="relative max-w-[26rem] text-[1rem] leading-relaxed text-ink-muted text-pretty">
            DEX smart contracts cannot see offchain liquidation waves or sniper concentration, until now.
          </p>
        </div>
        <div>
          <h2 id="about-title" className="sr-only">Mission</h2>
          <WordReveal
            className="text-[clamp(1.5rem,3vw,2.5rem)] font-medium leading-[1.25] tracking-tight"
            segments={[
              { text: "AegisGuard turns live CoinMarketCap intelligence into ", className: "text-abyss" },
              { text: "short-lived EIP-712 attestations that cryptographically revert unsafe swaps and cap rogue AI agents on Base.", className: "text-ink-muted" },
            ]}
          />
          <Enter onScroll className="mt-[2.5rem] flex flex-wrap items-center gap-[0.75rem]">
            <a href={BASESCAN_VAULT_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-[2.75rem] items-center gap-[0.35rem] text-[0.875rem] text-ink underline underline-offset-4">
              Contracts (Basescan) <ArrowUpRight aria-hidden="true" />
            </a>
            <button type="button" onClick={() => open("matrix")} className="min-h-[2.75rem] text-[0.875rem] text-ink underline underline-offset-4">
              CMC endpoint matrix
            </button>
            {GITHUB_URL ? (
              <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-[2.75rem] items-center gap-[0.35rem] text-[0.875rem] text-ink underline underline-offset-4">
                GitHub repo <ArrowUpRight aria-hidden="true" />
              </a>
            ) : null}
            <Link href="/radar" prefetch={false} className={outlinePill}>Explore architecture</Link>
          </Enter>
        </div>
      </div>
    </section>
  );
}

const BAND = [
  { text: "Zero", className: "bg-tint text-abyss" },
  { text: "Rugs", className: "bg-gradient-to-br from-jade to-pink font-semibold text-abyss" },
  { text: "→", className: "bg-abyss text-jade" },
  { text: "Verified", className: "border border-hairline bg-abyss/[0.04] text-ink-muted" },
] as const;

export function ManifestoBand() {
  return (
    <section aria-label="Manifesto" className="bg-pure px-[1.25rem] pb-[5rem] md:px-[2rem]">
      <ul className="mx-auto flex max-w-shell flex-col gap-[1rem] sm:flex-row">
        {BAND.map((pill, index) => (
          <li key={pill.text} className="flex-1">
            <Enter onScroll index={index * 1.33} className={`hover-spring flex h-[9.5rem] items-center justify-center rounded-pill text-[clamp(2rem,4vw,3.5rem)] tracking-tight transition-transform duration-[350ms] ease-crisp hover:scale-[1.03] max-sm:h-[6rem] ${pill.className}`}>
              {pill.text === "→" ? <ArrowRight aria-label="leads to" /> : pill.text}
            </Enter>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ModulesSection() {
  return (
    <section id="modules" aria-labelledby="modules-title" className="bg-canvas px-[1.25rem] py-[5rem] md:px-[2rem] md:py-[7rem]">
      <div className="mx-auto max-w-shell">
        <div className="mb-[3rem] flex flex-col items-center gap-[1rem] text-center">
          <span className="rounded-pill border border-hairline bg-pure px-[1rem] py-[0.375rem] text-eyebrow uppercase">Protocol architecture</span>
          <LineReveal lines={["Four layers of", "deterministic defense"]} className="text-[clamp(2rem,5vw,3.75rem)] font-medium leading-[1.05] tracking-tight text-abyss" />
          <span id="modules-title" className="sr-only">Four layers of deterministic defense</span>
        </div>
        <ul className="grid gap-[1.5rem] md:grid-cols-2">
          {MODULES.map((module, index) => (
            <li key={module.id}>
              <Enter onScroll index={index}>
                <article className={`bento-card relative flex min-h-[25rem] flex-col justify-between overflow-hidden rounded-card bg-abyss p-[2rem] text-ink-on-dark`}>
                  <div aria-hidden="true" className={`pointer-events-none absolute -right-[6rem] -top-[6rem] h-[18rem] w-[18rem] rounded-full blur-[3rem] ${module.accent === "jade" ? "bg-jade/25" : "bg-pink/25"}`} />
                  <AegisMark aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-[10rem] text-white/[0.05]" />
                  <div className="relative flex items-start justify-between gap-[1rem]">
                    <p className={`text-eyebrow uppercase ${module.accent === "jade" ? "text-jade" : "text-pink"}`}>{module.eyebrow}</p>
                    <span className="bento-arrow flex h-[2.5rem] w-[2.5rem] shrink-0 items-center justify-center rounded-full bg-jade text-abyss" aria-hidden="true">
                      <ArrowUpRight />
                    </span>
                  </div>
                  <div className="relative">
                    <h3 className="text-[2rem] font-medium tracking-tight">{module.title}</h3>
                    <p className="mt-[0.75rem] max-w-[30rem] text-[1rem] leading-relaxed text-ink-on-dark-muted text-pretty">{module.body}</p>
                    <ul className="mt-[1.25rem] flex flex-wrap gap-[0.5rem]">
                      {module.tags.map((tag) => (
                        <li key={tag} className="rounded-pill border border-white/25 px-[0.75rem] py-[0.3rem] text-[0.75rem] text-ink-on-dark">{tag}</li>
                      ))}
                    </ul>
                  </div>
                </article>
              </Enter>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function FlowsSection() {
  return (
    <section id="flows" aria-labelledby="flows-title" className="bg-pure px-[1.25rem] py-[5rem] md:px-[2rem] md:py-[7rem]">
      <div className="mx-auto max-w-shell">
        <p className="text-eyebrow uppercase text-ink-muted">How it works</p>
        <LineReveal lines={["From raw telemetry", "to onchain finality"]} className="mt-[0.75rem] text-[clamp(2rem,5vw,3.75rem)] font-medium leading-[1.05] tracking-tight text-abyss" />
        <span id="flows-title" className="sr-only">From raw telemetry to onchain finality</span>
        <ol className="mt-[3rem] border-t border-hairline">
          {FLOWS.map((flow) => (
            <li key={flow.n} className="flow-row flex items-center gap-[1.25rem] border-b border-hairline py-[1.5rem] pl-[1.5rem] pr-[1rem]">
              <span className="font-mono text-[0.875rem] tabular text-ink-muted">{flow.n}</span>
              <div className="min-w-0 flex-1">
                <h3 className="text-[clamp(1.125rem,2vw,1.5rem)] font-medium tracking-tight">{flow.title}</h3>
                <p className="mt-[0.25rem] text-[0.9375rem] text-ink-muted text-pretty">{flow.body}</p>
              </div>
              <span className="flow-badge flex h-[2.75rem] w-[2.75rem] shrink-0 items-center justify-center rounded-full bg-abyss text-jade" aria-hidden="true">
                <ArrowRight />
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function useScrub(): readonly [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setProgress(1);
    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = el.getBoundingClientRect();
      setProgress(scrubProgress(rect.top, rect.height, window.innerHeight));
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return [ref, progress] as const;
}

export function StatsSection() {
  const [ref, progress] = useScrub();
  return (
    <section id="stats" aria-labelledby="stats-title" className="bg-pure px-[1.25rem] pb-[5rem] md:px-[2rem] md:pb-[7rem]">
      <div ref={ref} className="mx-auto max-w-shell rounded-card bg-abyss p-[2rem] text-ink-on-dark md:p-[4rem]">
        <p className="flex items-center gap-[0.5rem] text-eyebrow uppercase text-ink-on-dark-muted">
          <span className="inline-block h-[0.5rem] w-[0.5rem] rounded-full bg-jade" aria-hidden="true" /> Verifiable metrics
        </p>
        <h2 id="stats-title" className="mt-[0.75rem] max-w-[36rem] text-[clamp(1.75rem,4vw,3rem)] font-medium leading-[1.1] tracking-tight text-balance">
          Cryptographic proof, not passive charts.
        </h2>
        <ul className="mt-[3rem] grid gap-[2rem] sm:grid-cols-2 lg:grid-cols-4">
          {BENCHMARKS.map((metric) => {
            const shown = countUp(metric.value, progress, metric.decimals).toFixed(metric.decimals);
            return (
              <li key={metric.id} data-testid={`stat-${metric.id}`}>
                <p className={`font-mono text-[clamp(2.5rem,5vw,4rem)] font-medium tabular leading-none ${metric.tone === "jade" ? "text-jade" : "text-pink"}`}>
                  <span className="sr-only">{`${metric.prefix}${metric.value.toFixed(metric.decimals)}${metric.suffix}`}</span>
                  <span aria-hidden="true">{metric.prefix}{shown}{metric.suffix}</span>
                </p>
                <p className="mt-[0.75rem] text-[0.875rem] text-ink-on-dark text-pretty">{metric.label}</p>
                <p className="mt-[0.25rem] text-[0.6875rem] text-ink-on-dark-muted">{metric.source}</p>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
