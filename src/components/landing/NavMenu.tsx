"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { ArrowUpRight, CloseX } from "@/components/icons";
import { useInspector } from "@/components/inspector/InspectorProvider";
import { useFocusTrap } from "@/components/ui/useFocusTrap";
import { BASESCAN_VAULT_URL, GITHUB_URL } from "@/lib/landing/content";
import { scrollToSection } from "@/lib/motion/lenis";
import { startScroll, stopScroll } from "@/lib/motion/scrollLock";
import { useLanding } from "./LandingContext";

/** Full-screen menu (design.md §6.1). Shares the scroll lock and focus trap with every other overlay. */
export function NavMenu() {
  const { modal, close, open } = useLanding();
  const { openDrawer } = useInspector();
  const isOpen = modal === "menu";
  const panelRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const closeRef = useRef(close);
  closeRef.current = close;

  useFocusTrap(panelRef, isOpen);
  useEffect(() => {
    if (!isOpen) return;
    const owner = `menu:${id}`;
    stopScroll(owner);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      startScroll(owner);
    };
  }, [isOpen, id]);

  if (!isOpen) return null;
  const linkClass = "group flex min-h-[3.5rem] items-center justify-between border-b border-white/10 py-[0.75rem] text-[clamp(1.75rem,5vw,3.25rem)] font-medium tracking-tight hover:text-jade";
  const pick = (action: () => void) => () => {
    close();
    // Let the scroll lock release before moving the page.
    setTimeout(action, 60);
  };

  return (
    <div ref={panelRef} role="dialog" aria-modal="true" aria-label="Site menu" tabIndex={-1} className="fixed inset-0 z-[100] overflow-y-auto bg-abyss text-ink-on-dark [animation:dialog-backdrop-in_420ms_var(--ease-curtain)_both]" data-testid="nav-menu">
      <div className="mx-auto flex min-h-full max-w-[64rem] flex-col px-[1.25rem] py-[1.5rem] md:px-[2rem]">
        <div className="flex items-center justify-between">
          <p className="text-eyebrow uppercase text-jade">AegisGuard</p>
          <button type="button" onClick={close} aria-label="Close menu" className="inline-flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-full border border-white/20 text-[1.25rem] hover:bg-white/10">
            <CloseX />
          </button>
        </div>
        <nav aria-label="Menu" className="mt-[2rem] flex flex-1 flex-col">
          <Link href="/radar" prefetch={false} onClick={close} className={linkClass}>Risk radar <ArrowUpRight aria-hidden="true" /></Link>
          <Link href="/swap" prefetch={false} onClick={close} className={linkClass}>Swap terminal <ArrowUpRight aria-hidden="true" /></Link>
          <Link href="/agent" prefetch={false} onClick={close} className={linkClass}>AgentGuard <ArrowUpRight aria-hidden="true" /></Link>
          <button type="button" onClick={pick(() => open("quickstart"))} className={`${linkClass} text-left`}>Policy and quick-start</button>
          <button type="button" onClick={pick(openDrawer)} className={`${linkClass} text-left`}>API inspector</button>
          <button type="button" onClick={pick(() => scrollToSection("modules"))} className={`${linkClass} text-left`}>Modules</button>
          <button type="button" onClick={pick(() => scrollToSection("flows"))} className={`${linkClass} text-left`}>How it works</button>
          <a href={BASESCAN_VAULT_URL} target="_blank" rel="noreferrer" className={linkClass}>Contracts on Basescan <ArrowUpRight aria-hidden="true" /></a>
          {GITHUB_URL ? <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={linkClass}>GitHub <ArrowUpRight aria-hidden="true" /></a> : null}
        </nav>
        <p className="mt-[2rem] text-[0.75rem] text-ink-on-dark-muted">Base Sepolia execution, CoinMarketCap data from Base. Testnet only.</p>
      </div>
    </div>
  );
}
