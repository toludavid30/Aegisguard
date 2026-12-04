"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AegisMark, MenuGrid } from "@/components/icons";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { scrollToSection } from "@/lib/motion/lenis";
import { useLanding } from "./LandingContext";

/** "9:41am • 27 Nov, 2026", rendered only in the browser so server and client never disagree. */
function useClock(): string {
  const [text, setText] = useState("");
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const time = now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(" ", "").toLowerCase();
      const date = now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).replace(/ (\d{4})$/, ", $1");
      setText(`${time} • ${date}`);
    };
    tick();
    const timer = setInterval(tick, 30_000);
    return () => clearInterval(timer);
  }, []);
  return text;
}

const SECTION_LINKS = [
  { label: "Radar", id: "home" },
  { label: "Modules", id: "modules" },
  { label: "Flows", id: "flows" },
  { label: "Benchmarks", id: "stats" },
] as const;

export function Header() {
  const clock = useClock();
  const { open } = useLanding();
  const { openDrawer, count } = useInspector();
  return (
    <header data-enter="" className="fixed inset-x-0 top-0 z-50" aria-label="Site header">
      <div className="mx-auto flex max-w-shell items-center justify-between gap-[1rem] px-[1.25rem] py-[1rem] md:px-[2rem] md:py-[1.25rem]">
        <Link href="/" className="inline-flex min-h-[2.75rem] items-center gap-[0.625rem] font-semibold text-abyss" aria-label="AegisGuard home">
          <span className="flex h-[2rem] w-[2rem] items-center justify-center rounded-[0.625rem] bg-abyss text-[1.25rem] text-jade">
            <AegisMark aria-hidden="true" />
          </span>
          AegisGuard
        </Link>

        <nav aria-label="Primary" className="hidden items-center gap-[0.25rem] rounded-control border border-hairline bg-white/68 px-[0.5rem] py-[0.25rem] backdrop-blur-[12px] lg:flex">
          {SECTION_LINKS.map((link) => (
            <button key={link.id} type="button" onClick={() => scrollToSection(link.id)} className="min-h-[2.5rem] rounded-control px-[0.875rem] text-[0.875rem] text-ink hover:bg-tint">
              {link.label}
            </button>
          ))}
          <Link href="/swap" prefetch={false} className="inline-flex min-h-[2.5rem] items-center rounded-control px-[0.875rem] text-[0.875rem] text-ink hover:bg-tint">
            Live app
          </Link>
          <button type="button" onClick={openDrawer} className="inline-flex min-h-[2.5rem] items-center gap-[0.5rem] rounded-control px-[0.875rem] text-[0.875rem] text-ink hover:bg-tint">
            Inspector
            <span className="rounded-full bg-abyss px-[0.5rem] py-[0.0625rem] font-mono text-[0.6875rem] text-jade">
              {count}
              <span className="sr-only"> API calls recorded</span>
            </span>
          </button>
        </nav>

        <div className="flex items-center gap-[0.625rem]">
          <p className="hidden items-center gap-[0.5rem] rounded-control border border-hairline bg-white/68 px-[0.75rem] py-[0.5rem] text-[0.75rem] text-ink backdrop-blur-[12px] md:flex">
            <span className="pulse-dot inline-block h-[0.5rem] w-[0.5rem] rounded-full border border-abyss bg-jade" aria-hidden="true" />
            Base Sepolia · testnet
            {clock ? <span className="font-mono tabular text-ink-muted">• {clock}</span> : null}
          </p>
          <button
            type="button"
            onClick={() => open("menu")}
            aria-haspopup="dialog"
            className="inline-flex min-h-[2.75rem] items-center gap-[0.5rem] rounded-control bg-abyss px-[1rem] text-eyebrow uppercase text-jade"
          >
            <MenuGrid aria-hidden="true" /> Menu
          </button>
        </div>
      </div>
    </header>
  );
}
