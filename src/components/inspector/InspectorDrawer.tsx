"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CloseX, RadarPulse } from "@/components/icons";
import { useFocusTrap } from "@/components/ui/useFocusTrap";
import { startScroll, stopScroll } from "@/lib/motion/scrollLock";
import { DigestCard, HttpTraceCard, TxCard } from "./TraceCards";
import { BudgetNotice } from "./BudgetNotice";
import { useInspector } from "./InspectorProvider";

/** Header button that opens the drawer. Rendered in the status ribbon of every dApp screen. */
export function InspectorTrigger({ className = "" }: { className?: string }) {
  const { count, openDrawer, open } = useInspector();
  return (
    <button
      type="button"
      onClick={openDrawer}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={`inline-flex min-h-[2.75rem] items-center gap-[0.625rem] rounded-pill bg-abyss px-[1rem] text-[0.875rem] font-medium text-ink-on-dark ${className}`}
    >
      <RadarPulse aria-hidden="true" />
      <span>API Trace</span>
      <span
        data-testid="inspector-count"
        className="rounded-pill bg-jade px-[0.625rem] py-[0.125rem] font-mono text-[0.75rem] font-semibold text-abyss"
      >
        • {count} {count === 1 ? "call" : "calls"}
      </span>
    </button>
  );
}

/**
 * Slide-out drawer (design.md §8.4): z-index 115, width min(38rem, 94vw), abyss surface with a jade hairline.
 * Shares the app scroll lock, closes on Escape and traps focus while open.
 */
export function InspectorDrawer() {
  const { open, closeDrawer, entries, count, clear } = useInspector();
  const panelRef = useRef<HTMLElement>(null);
  const id = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const closeRef = useRef(closeDrawer);
  closeRef.current = closeDrawer;

  useFocusTrap(panelRef, open && mounted);

  useEffect(() => {
    if (!open) return;
    const owner = `inspector:${id}`;
    stopScroll(owner);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      startScroll(owner);
    };
  }, [open, id]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[115]">
      <div aria-hidden="true" data-testid="inspector-backdrop" className="absolute inset-0 bg-abyss/50" onClick={closeDrawer} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        className="inspector-in absolute right-0 top-0 flex h-full w-[min(38rem,94vw)] flex-col border-l border-jade/20 bg-abyss text-ink-on-dark"
      >
        <header className="flex items-start justify-between gap-[1rem] border-b border-white/10 p-[1.25rem]">
          <div>
            <h2 id={`${id}-title`} className="text-[1.25rem] font-medium tracking-tight">
              API Inspector
            </h2>
            <p className="mt-[0.25rem] text-[0.8125rem] text-ink-on-dark-muted text-pretty">
              Every live call this session. Keys are redacted on the server and again in your browser.
            </p>
          </div>
          <div className="flex items-center gap-[0.5rem]">
            <button
              type="button"
              onClick={clear}
              disabled={entries.length === 0}
              className="min-h-[2.75rem] rounded-pill border border-white/20 px-[1rem] text-[0.8125rem] disabled:opacity-40"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Close API Inspector"
              className="inline-flex h-[2.75rem] w-[2.75rem] items-center justify-center rounded-pill border border-white/20 text-[1.25rem]"
            >
              <CloseX />
            </button>
          </div>
        </header>
        <div className="flex-1 overflow-y-auto p-[1.25rem]" data-lenis-prevent>
          <BudgetNotice />
          <p className="mb-[0.75rem] text-[0.75rem] font-semibold uppercase tracking-wider text-ink-on-dark-muted" aria-live="polite">
            {count} {count === 1 ? "call" : "calls"} · {entries.length} {entries.length === 1 ? "entry" : "entries"}
          </p>
          {entries.length === 0 ? (
            <p className="rounded-card-sm border border-dashed border-white/20 p-[1.25rem] text-[0.875rem] text-ink-on-dark-muted">
              Nothing recorded yet. Run a token scan or a swap and every CoinMarketCap call will appear here.
            </p>
          ) : (
            <ul className="space-y-[0.75rem]">
              {entries.map((entry) => {
                switch (entry.kind) {
                  case "http":
                    return <HttpTraceCard key={entry.id} entry={entry} />;
                  case "digest":
                    return <DigestCard key={entry.id} entry={entry} />;
                  case "tx":
                    return <TxCard key={entry.id} entry={entry} />;
                }
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
