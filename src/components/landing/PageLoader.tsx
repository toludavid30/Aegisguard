"use client";

import { useEffect, useRef, useState } from "react";
import { AegisMark } from "@/components/icons";
import { LOADER_FILL_MS, loaderPercent, pad3 } from "@/lib/landing/motion";
import { motionAllowed } from "@/lib/motion/spring";
import { startScroll, stopScroll } from "@/lib/motion/scrollLock";
import { useLanding } from "./LandingContext";

const SEEN_KEY = "aegisguard.loader.seen";
const EXIT_MS = 700;

/**
 * Cryptographic boot curtain (design.md §6.0). Fills over 1.3 seconds, slides away, sets `ready`, releases the scroll
 * lock and unmounts. Reduced-motion visitors and repeat visits in the same tab skip it entirely.
 */
export function PageLoader() {
  const { setReady } = useLanding();
  const [percent, setPercent] = useState(0);
  const [phase, setPhase] = useState<"counting" | "exiting" | "done">("counting");
  const finished = useRef(false);

  useEffect(() => {
    const finish = () => {
      if (finished.current) return;
      finished.current = true;
      setPhase("done");
      setReady();
      startScroll("loader");
      try {
        window.sessionStorage.setItem(SEEN_KEY, "1");
      } catch {
        /* storage may be unavailable; the loader simply shows again next time */
      }
    };

    let seen = false;
    try {
      seen = window.sessionStorage.getItem(SEEN_KEY) === "1";
    } catch {
      seen = false;
    }
    if (!motionAllowed() || seen) {
      finish();
      return;
    }

    stopScroll("loader");
    const started = performance.now();
    let raf = 0;
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    const frame = (now: number) => {
      const elapsed = now - started;
      setPercent(loaderPercent(elapsed));
      if (elapsed < LOADER_FILL_MS) {
        raf = requestAnimationFrame(frame);
      } else {
        setPercent(100);
        setPhase("exiting");
        setReady(); // content may start entering while the curtain lifts
        exitTimer = setTimeout(finish, EXIT_MS);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      if (exitTimer) clearTimeout(exitTimer);
      if (!finished.current) startScroll("loader");
    };
  }, [setReady]);

  if (phase === "done") return null;
  return (
    <div
      data-testid="page-loader"
      role="status"
      aria-label="Loading AegisGuard"
      className={`fixed inset-0 z-[120] flex flex-col items-center justify-center gap-[2rem] rounded-b-card bg-abyss text-ink-on-dark ${phase === "exiting" ? "loader-exit" : ""}`}
    >
      <div className="flex flex-col items-center gap-[0.75rem] text-center">
        <div className="flex items-center gap-[0.75rem] text-[1.875rem] font-semibold">
          <AegisMark className="text-[1.875rem] text-jade" aria-hidden="true" /> AegisGuard
        </div>
        <p className="text-[0.875rem] text-ink-on-dark-muted">Cryptographic pre-trade defense, verified on Base.</p>
      </div>
      <div className="w-[min(22rem,72vw)]">
        <div className="h-px w-full bg-jade/20" aria-hidden="true">
          <div className="h-full bg-gradient-to-r from-jade to-pink" style={{ width: `${percent}%` }} />
        </div>
        <div className="mt-[0.75rem] flex justify-between font-mono text-[0.75rem] uppercase tracking-[0.08em]">
          <span className="text-ink-on-dark-muted">Initializing firewall</span>
          <span className="tabular text-jade" data-testid="loader-count">{pad3(percent)}</span>
        </div>
      </div>
    </div>
  );
}
