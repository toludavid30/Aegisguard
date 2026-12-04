"use client";

import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";
import { useLanding } from "./LandingContext";

/** Becomes true once `ref` enters the viewport (or immediately when IntersectionObserver is unavailable). */
export function useInView<T extends Element>(rootMargin = "0px 0px -12% 0px") {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setSeen(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootMargin]);
  return [ref, seen] as const;
}

/**
 * Headline line-clip reveal (design.md §4.3): each line is a masked span that slides up, 120 ms apart.
 * `gated` ties the start to the loader finishing (hero); otherwise it starts when scrolled into view.
 */
export function LineReveal({
  lines,
  as: Tag = "h2",
  gated = false,
  instant = false,
  className,
  lineClassName,
}: {
  lines: readonly string[];
  as?: ElementType;
  gated?: boolean;
  /** Paint the lines at first render (no slide). The hero headline uses this so it is the first large paint behind the loader. */
  instant?: boolean;
  className?: string;
  lineClassName?: string;
}) {
  const { ready } = useLanding();
  const [ref, seen] = useInView<HTMLElement>();
  const on = instant || (gated ? ready : seen);
  const label = lines.join(" ");
  return (
    <Tag ref={ref} data-reveal={on ? "true" : "false"} className={className}>
      <span className="sr-only">{label}</span>
      {lines.map((line, index) => (
        <span key={line} aria-hidden="true" className={`line-mask ${lineClassName ?? ""}`}>
          <span style={{ ["--i" as string]: index }}>{line}</span>
        </span>
      ))}
    </Tag>
  );
}

/** Word cascade reveal for prose (design.md §4.3): 35 ms between words. `segments` may carry a colour class per run. */
export function WordReveal({ segments, className }: { segments: readonly { text: string; className?: string }[]; className?: string }) {
  const [ref, seen] = useInView<HTMLParagraphElement>();
  let index = 0;
  const label = segments.map((s) => s.text).join("");
  return (
    <p ref={ref} data-reveal={seen ? "true" : "false"} className={className}>
      <span className="sr-only">{label}</span>
      {segments.map((segment) =>
        segment.text.split(/(\s+)/).map((token) => {
          if (/^\s+$/.test(token) || token === "") return token;
          const i = index++;
          return (
            <span key={`${segment.text}-${i}`} aria-hidden="true" className={`word ${segment.className ?? ""}`} style={{ ["--i" as string]: i }}>
              {token}
            </span>
          );
        }),
      )}
    </p>
  );
}

/** A block that eases in with the page (`ready`) or on scroll, with a stagger index. */
export function Enter({ children, index = 0, className, onScroll = false }: { children: ReactNode; index?: number; className?: string; onScroll?: boolean }) {
  const [ref, seen] = useInView<HTMLDivElement>();
  return (
    <div ref={ref} data-enter="" data-reveal={onScroll ? (seen ? "true" : "false") : undefined} className={className} style={{ ["--i" as string]: index }}>
      {children}
    </div>
  );
}
