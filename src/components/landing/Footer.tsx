"use client";

import Link from "next/link";
import { ArrowUpRight } from "@/components/icons";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { useRegime } from "@/hooks/useRadar";
import { BASESCAN_VAULT_URL, GITHUB_URL } from "@/lib/landing/content";
import { spectrumPosition, type LiveRegime } from "@/lib/landing/motion";
import { scrollToSection } from "@/lib/motion/lenis";
import { LineReveal } from "./Reveal";

/** The Risk Spectrum gauge (design.md §7.1): the marker sits where the live market regime puts it. */
export function SpectrumGauge({ regime }: { regime: LiveRegime | null }) {
  const position = spectrumPosition(regime);
  const label = regime ? `Risk spectrum: ${regime.replace("_", " ").toLowerCase()}` : "Risk spectrum: regime unavailable";
  return (
    <div className="text-right">
      <div
        role="img"
        aria-label={label}
        data-testid="spectrum-gauge"
        data-position={position ?? "none"}
        className="relative ml-auto h-[0.75rem] w-[11.5rem] border border-white/20"
        style={{ background: "linear-gradient(90deg, #0f1530 0%, #74ffed 35%, #feb1d1 75%, #ffffff 100%)" }}
      >
        {position !== null ? (
          <span
            data-testid="spectrum-marker"
            className="absolute top-1/2 h-[0.42rem] w-[0.42rem] -translate-x-1/2 -translate-y-1/2 rounded-full border-[1.5px] border-white bg-abyss"
            style={{ left: `${position}%`, transition: "left 700ms var(--ease-curtain)" }}
          />
        ) : null}
      </div>
      <p className="mt-[0.5rem] font-serif text-[1.05rem] italic tracking-[0.01em] text-white">Risk Spectrum</p>
      <p className="font-mono text-[0.7rem] text-ink-on-dark-muted">CMC telemetry · Base v1.0</p>
      <p className="font-mono text-[0.7rem] text-jade/80" data-testid="spectrum-regime">{regime ? `Live regime: ${regime}` : "Live regime unavailable"}</p>
    </div>
  );
}

export function Footer() {
  const { data } = useRegime();
  const { openDrawer } = useInspector();
  const regime = (data?.macro.regime ?? null) as LiveRegime | null;
  const link = "inline-flex min-h-[2.75rem] items-center gap-[0.25rem] text-[0.875rem] text-ink-on-dark hover:text-jade";
  return (
    <footer className="relative overflow-hidden rounded-t-card bg-abyss text-ink-on-dark" aria-label="Footer">
      <div className="mx-auto max-w-shell border-b border-jade/[0.14] px-[1.25rem] pb-[3rem] pt-[4rem] md:px-[2rem]">
        <div className="flex flex-col gap-[2rem] lg:flex-row lg:items-end lg:justify-between">
          <LineReveal lines={["Protect every", "swap on Base."]} className="text-[clamp(1.75rem,3.5vw,2.25rem)] font-semibold leading-tight tracking-tight" />
          <div className="flex flex-col gap-[1rem] lg:items-end">
            <nav aria-label="Footer" className="flex flex-wrap gap-x-[1.25rem]">
              <Link href="/radar" prefetch={false} className={link}>Risk radar</Link>
              <Link href="/swap" prefetch={false} className={link}>Swap terminal</Link>
              <Link href="/agent" prefetch={false} className={link}>AgentGuard</Link>
              <button type="button" onClick={openDrawer} className={link}>API inspector</button>
              <a href={BASESCAN_VAULT_URL} target="_blank" rel="noreferrer" className={link}>Basescan <ArrowUpRight aria-hidden="true" /></a>
              {GITHUB_URL ? <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={link}>GitHub <ArrowUpRight aria-hidden="true" /></a> : null}
            </nav>
            <Link href="/swap" prefetch={false} className="inline-flex min-h-[3rem] items-center gap-[0.5rem] self-start rounded-pill bg-jade px-[1.5rem] font-semibold text-abyss lg:self-end">
              Launch vault <ArrowUpRight aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>

      <div className="mx-auto grid max-w-shell gap-[2rem] px-[1.25rem] pb-[2.5rem] pt-[3.5rem] md:px-[2rem] lg:grid-cols-3 lg:items-end">
        <div className="max-w-[24rem]">
          <p className="font-mono text-[0.78rem] leading-[1.65] text-ink-on-dark/75">
            Cryptographic pre-trade defense, merging CoinMarketCap cohort intelligence, derivatives liquidation telemetry and MCP-powered agent audits on Base.
          </p>
          <div className="mt-[1.5rem] flex flex-col gap-[0.375rem] font-mono text-[0.72rem] text-jade/70">
            <span>© 2026 AegisGuard Protocol</span>
            <span>Built with CMC · Base Sepolia</span>
          </div>
        </div>
        <div className="lg:self-end lg:justify-self-center">
          <button type="button" onClick={() => scrollToSection("top")} className="back-to-top inline-flex min-h-[2.75rem] items-center gap-[0.35rem] font-mono text-[0.75rem] tracking-[0.04em] text-ink-on-dark/70 transition-colors">
            <span className="back-arrow" aria-hidden="true">↑</span> back to top
          </button>
        </div>
        <div className="lg:self-center">
          <SpectrumGauge regime={regime} />
        </div>
      </div>

      <p aria-hidden="true" className="pointer-events-none mt-[1.5rem] select-none whitespace-nowrap text-center font-serif italic opacity-[0.94]" style={{ fontSize: "clamp(5.5rem, 15.2vw, 15.5rem)", lineHeight: 0.8, letterSpacing: "-0.025em", marginBottom: "-1.1vw" }}>
        AegisGuard
      </p>
    </footer>
  );
}
