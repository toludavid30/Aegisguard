"use client";

import { useEffect, useState } from "react";
import { BlockBar, CloseX, RadarPulse } from "@/components/icons";
import { fmtPct, fmtUsdCompact } from "@/lib/format";
import type { StreamEvent } from "@/lib/stream/client";
import type { StreamState } from "@/hooks/useStream";

const TOAST_MS = 10_000;
const MAX_TOASTS = 3;
/** A holder-concentration move smaller than this many percentage points is noise, not a toast. */
export const COHORT_TOAST_MIN_DELTA = 0.5;

export interface Toast {
  id: string;
  tone: "alert" | "info";
  title: string;
  body: string;
}

/** Turns one stream event into a toast, or null when it is not worth interrupting for. */
export function toastFor(event: StreamEvent): Toast | null {
  if (event.kind === "liquidity" && event.alert) {
    return {
      id: `liq-${event.ts}-${event.token}-${event.action}`,
      tone: "alert",
      title: `${event.symbol}: liquidity ${event.action === "remove" ? "removed" : "dropped"}`,
      body: event.usd === null ? "An LP position was pulled from the pool." : `About ${fmtUsdCompact(event.usd)} left the pool.`,
    };
  }
  if (event.kind === "cohort" && event.t10pDelta !== undefined && Math.abs(event.t10pDelta) >= COHORT_TOAST_MIN_DELTA) {
    const up = event.t10pDelta > 0;
    return {
      id: `coh-${event.ts}-${event.token}`,
      tone: up ? "alert" : "info",
      title: `${event.symbol}: top-10 concentration ${up ? "rose" : "fell"}`,
      body: `${up ? "+" : ""}${fmtPct(event.t10pDelta, 2)} points${event.t10p !== undefined ? `, now ${fmtPct(event.t10p)}` : ""}.`,
    };
  }
  return null;
}

/** Live LP and cohort alerts from `/api/stream`, announced politely to screen readers. */
export function LiveToasts({ stream }: { stream: StreamState }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const newest = stream.events[0];

  useEffect(() => {
    if (!newest) return;
    const toast = toastFor(newest);
    if (!toast) return;
    setToasts((current) => (current.some((t) => t.id === toast.id) ? current : [toast, ...current].slice(0, MAX_TOASTS)));
    const timer = setTimeout(() => setToasts((current) => current.filter((t) => t.id !== toast.id)), TOAST_MS);
    return () => clearTimeout(timer);
  }, [newest]);

  return (
    <>
      <p className="mx-auto max-w-shell px-[1.25rem] pb-[1.5rem] text-[0.75rem] text-ink-muted md:px-[2rem]" data-testid="stream-status">
        Live feed: {stream.connection === "live" ? "connected" : stream.connection}
        {stream.transport ? ` · ${stream.transport === "ws" ? "WebSocket" : "polling every 20s"}` : ""}
      </p>
      <div className="pointer-events-none fixed bottom-[1rem] right-[1rem] z-[60] flex w-[min(24rem,92vw)] flex-col gap-[0.5rem]" aria-live="polite" data-testid="toast-region">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-[0.625rem] rounded-card-sm border p-[0.875rem] shadow-lg ${toast.tone === "alert" ? "border-pink bg-pink text-abyss" : "border-jade bg-jade text-abyss"}`}
          >
            <span className="mt-[0.125rem]">{toast.tone === "alert" ? <BlockBar aria-hidden="true" /> : <RadarPulse aria-hidden="true" />}</span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.875rem] font-semibold">{toast.title}</p>
              <p className="text-[0.8125rem]">{toast.body}</p>
            </div>
            <button type="button" aria-label="Dismiss alert" onClick={() => setToasts((current) => current.filter((t) => t.id !== toast.id))} className="inline-flex h-[2.25rem] w-[2.25rem] items-center justify-center rounded-pill">
              <CloseX />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
