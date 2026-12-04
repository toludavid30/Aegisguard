"use client";

import Lenis from "lenis";
import { useEffect, useState, type ReactNode } from "react";
import { setLenis } from "@/lib/motion/lenis";
import { registerScroller } from "@/lib/motion/scrollLock";

/** Smooth scrolling is a pointer-device nicety: it is off for reduced motion and for touch (`hover: none`). */
function smoothAllowed(): boolean {
  return window.matchMedia("(hover: hover)").matches && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function LenisProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const queries = [window.matchMedia("(hover: hover)"), window.matchMedia("(prefers-reduced-motion: reduce)")];
    const update = () => setEnabled(smoothAllowed());
    update();
    for (const query of queries) query.addEventListener("change", update);
    return () => {
      for (const query of queries) query.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const lenis = new Lenis({ smoothWheel: true });
    let frame = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    };
    frame = requestAnimationFrame(raf);
    setLenis(lenis);
    registerScroller({ stop: () => lenis.stop(), start: () => lenis.start() });
    return () => {
      cancelAnimationFrame(frame);
      registerScroller(null);
      setLenis(null);
      lenis.destroy();
    };
  }, [enabled]);

  return children;
}
