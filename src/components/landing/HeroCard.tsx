"use client";

import { useCallback, useEffect, useState } from "react";
import { AegisMark, ArrowRight } from "@/components/icons";
import { useRegime } from "@/hooks/useRadar";
import { fmtUsdCompact } from "@/lib/format";
import { DEFAULT_POLICY } from "@/lib/contracts/calls";
import { MCP_TOOL_ALLOWLIST } from "@/lib/mcp/allowlist";

interface Slide {
  tag: string;
  text: string;
  accent: "jade" | "pink";
  /** Where the number comes from, shown small so no sample is mistaken for a live reading. */
  source: string;
}

const SLIDE_MS = 5000;

/** The floating telemetry carousel (design.md §6.2). The macro slide shows the live regime when it is available. */
export function HeroCard() {
  const { data } = useRegime();
  const [index, setIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [paused, setPaused] = useState(false);

  const live = data?.macro;
  const slides: Slide[] = [
    { tag: "CohortPulse", text: `Dev + sniper share capped at ${(DEFAULT_POLICY.maxDevSniperBps / 100).toFixed(1)}% by default.`, accent: "jade", source: "Default policy setting" },
    {
      tag: "CascadeGuard",
      text: live ? `1h CEX liquidations: ${fmtUsdCompact(live.total1hUsd)} (${live.regime}).` : "1h CEX liquidations: loading the live reading.",
      accent: live && live.regime === "NORMAL" ? "jade" : live ? "pink" : "jade",
      source: live ? "Live from CoinMarketCap" : "Waiting for live data",
    },
    { tag: "AgentGuard MCP", text: `Agents read ${MCP_TOOL_ALLOWLIST.length} allowlisted CoinMarketCap MCP tools, then spend only inside an onchain budget cap.`, accent: "pink", source: "tools/list on the MCP server, 2026-12-01" },
  ];

  const go = useCallback((delta: 1 | -1) => {
    setDirection(delta);
    setIndex((i) => (i + delta + 3) % 3);
  }, []);

  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => go(1), SLIDE_MS);
    return () => clearInterval(timer);
  }, [paused, go]);

  const slide = slides[index] as Slide;
  return (
    <div
      role="group"
      aria-roledescription="carousel"
      aria-label="Protocol telemetry"
      className="w-[19.5rem] max-w-full rounded-card-sm border border-hairline bg-white/80 p-[0.5rem] backdrop-blur-[14px]"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex gap-[0.5rem]">
        <div className="flex h-[6rem] w-[6rem] shrink-0 items-center justify-center rounded-control bg-abyss text-[2rem] text-jade">
          <AegisMark aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1 overflow-hidden rounded-control bg-tint p-[0.75rem]" aria-live="off">
          <div key={index} data-testid="carousel-slide" style={{ animation: `${direction === 1 ? "carousel-in-up" : "carousel-in-down"} 380ms var(--ease-crisp) both` }}>
            <p className="flex items-center gap-[0.4rem] text-eyebrow uppercase text-ink-muted">
              <span className={`inline-block h-[0.5rem] w-[0.5rem] rounded-full ${slide.accent === "jade" ? "bg-jade" : "bg-pink"} border border-abyss`} aria-hidden="true" />
              {slide.tag}
            </p>
            <p className="mt-[0.25rem] text-[0.8125rem] leading-snug text-ink text-pretty">{slide.text}</p>
            <p className="mt-[0.25rem] text-[0.6875rem] text-ink-muted">{slide.source}</p>
          </div>
        </div>
      </div>
      <div className="mt-[0.5rem] flex items-center justify-between px-[0.25rem]">
        <div className="flex gap-[0.25rem]" role="tablist" aria-label="Choose a slide">
          {slides.map((s, i) => (
            <button
              key={s.tag}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`${s.tag}, slide ${i + 1} of 3`}
              onClick={() => {
                setDirection(i >= index ? 1 : -1);
                setIndex(i);
              }}
              className="flex h-[2.75rem] w-[1.75rem] items-center justify-center"
            >
              <span className={`block h-[0.1875rem] w-[1.25rem] rounded-full ${i === index ? "bg-abyss" : "bg-ink-subtle"}`} />
            </button>
          ))}
        </div>
        <div className="flex gap-[0.25rem]">
          <button type="button" aria-label="Previous slide" onClick={() => go(-1)} className="flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-full border border-hairline bg-pure text-ink hover:bg-tint">
            <ArrowRight className="rotate-180" aria-hidden="true" />
          </button>
          <button type="button" aria-label="Next slide" onClick={() => go(1)} className="flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-full border border-hairline bg-pure text-ink hover:bg-tint">
            <ArrowRight aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
