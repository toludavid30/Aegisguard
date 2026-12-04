import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TONE_CLASS, type Tone } from "./tones";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  icon?: ReactNode;
  /** Render the label in the monospace face (addresses, basis points, hashes). */
  mono?: boolean;
}

/** Micro eyebrow label: 0.75rem, uppercase, wide tracking (design.md §3.3). */
export function Badge({ tone = "tint", icon, mono = false, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.35em] rounded-pill px-[0.7em] py-[0.3em] text-eyebrow uppercase",
        mono ? "font-mono tabular" : "font-sans",
        TONE_CLASS[tone],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </span>
  );
}
