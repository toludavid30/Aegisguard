"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, ShieldCheck } from "@/components/icons";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { INTEGRATIONS } from "@/lib/landing/content";
import { hoverCapable, motionAllowed } from "@/lib/motion/spring";
import { scrollToSection } from "@/lib/motion/lenis";
import { Enter, LineReveal } from "./Reveal";
import { HeroCard } from "./HeroCard";

// Loaded as its own chunk, so the canvas code never blocks first paint.
const LiquidXRayReveal = dynamic(() => import("./LiquidXRayReveal"), { ssr: false });

/** On touch screens the canvas waits until the page is idle; with a mouse it loads straight away. */
function XRayLayer() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!motionAllowed()) return;
    if (hoverCapable()) return setShow(true);
    const timer = window.setTimeout(() => setShow(true), 1800);
    return () => window.clearTimeout(timer);
  }, []);
  return show ? <LiquidXRayReveal /> : null;
}

export function Hero() {
  const { openDrawer } = useInspector();
  return (
    <section id="home" className="relative isolate overflow-hidden rounded-b-card bg-hero-backdrop" aria-labelledby="hero-title">
      <XRayLayer />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-[6.5rem] z-0 select-none text-center text-watermark font-bold leading-none tracking-[-0.03em] text-abyss/[0.055] max-md:text-[5rem]">
        AEGISGUARD
      </div>

      <div className="pointer-events-none relative z-10 mx-auto grid min-h-[100svh] max-w-shell grid-cols-1 gap-[2rem] px-[1.25rem] pb-[6rem] pt-[8rem] md:px-[2rem] lg:grid-cols-12 lg:pt-[9rem]">
        <div className="flex flex-col justify-center lg:col-span-7">
          <Enter index={0}>
            <p className="pointer-events-auto flex items-center gap-[0.5rem] text-eyebrow uppercase text-abyss">
              <span className="pulse-dot inline-block h-[0.5rem] w-[0.5rem] rounded-full bg-abyss" aria-hidden="true" />
              Onchain pre-trade firewall · Powered by CoinMarketCap
            </p>
          </Enter>

          <LineReveal
            as="h1"
            instant
            lines={["Trade on Base,", "shielded by live", "risk proofs."]}
            className="mt-[1.25rem] text-[clamp(2.25rem,7vw,5.25rem)] font-medium leading-[1.02] tracking-[-0.03em] text-abyss"
            lineClassName="whitespace-nowrap"
          />
          <span id="hero-title" className="sr-only">Trade on Base, shielded by live risk proofs.</span>

          <Enter index={3} className="mt-[1.5rem]">
            <p className="pointer-events-auto inline-flex flex-wrap items-center gap-[0.5rem] rounded-pill bg-abyss px-[1rem] py-[0.5rem] text-[0.8125rem] text-ink-on-dark">
              <ShieldCheck className="text-jade" aria-hidden="true" />
              4 CMC data layers · 60s EIP-712 TTL · MCP-powered agents
            </p>
          </Enter>

          <Enter index={4} className="pointer-events-auto mt-[1.75rem] flex flex-wrap gap-[0.75rem]">
            <Link href="/swap" prefetch={false} className="inline-flex min-h-[3rem] items-center gap-[0.75rem] rounded-pill bg-abyss py-[0.375rem] pl-[1.5rem] pr-[0.375rem] text-[0.9375rem] font-medium text-white transition-transform duration-[350ms] ease-crisp hover:scale-[1.04]">
              Launch protected vault
              <span className="flex h-[2.25rem] w-[2.25rem] items-center justify-center rounded-full bg-jade text-abyss">
                <ArrowRight aria-hidden="true" />
              </span>
            </Link>
            <button type="button" onClick={openDrawer} className="inline-flex min-h-[3rem] items-center rounded-pill border border-abyss px-[1.5rem] text-[0.9375rem] font-medium text-abyss transition-transform duration-[350ms] ease-crisp hover:scale-[1.04]">
              Inspect live proof
            </button>
          </Enter>
        </div>

        <div className="flex flex-col gap-[1.5rem] lg:col-span-5 lg:items-end lg:justify-center">
          <Enter index={5} className="pointer-events-auto">
            <HeroCard />
          </Enter>
          <Enter index={6} className="pointer-events-auto w-full max-w-[28rem] lg:text-right">
            <p className="mb-[0.5rem] text-eyebrow uppercase text-ink-muted">Built on and with</p>
            <ul className="grid grid-cols-2 gap-[0.5rem] sm:grid-cols-4">
              {INTEGRATIONS.map((name) => (
                <li key={name} className="hover-spring rounded-control border border-hairline bg-white/70 px-[0.5rem] py-[0.5rem] text-center text-[0.75rem] font-medium text-ink backdrop-blur transition-transform duration-[350ms] ease-crisp hover:scale-[1.04]">
                  {name}
                </li>
              ))}
            </ul>
          </Enter>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 z-10 border-t border-abyss/10">
        <div className="mx-auto flex max-w-shell flex-wrap items-center justify-between gap-[0.5rem] px-[1.25rem] py-[1rem] text-[0.75rem] text-abyss md:px-[2rem]">
          <span>Base Sepolia · testnet</span>
          <span className="max-md:hidden">Fail-closed Solidity enforcement</span>
          <button type="button" onClick={() => scrollToSection("about")} className="min-h-[2.75rem] font-medium">
            Scroll to explore ↓
          </button>
        </div>
      </div>
    </section>
  );
}
