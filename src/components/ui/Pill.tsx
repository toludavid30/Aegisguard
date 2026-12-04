import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { HOVER_LIFT, TONE_CLASS, type Tone } from "./tones";

export interface PillProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  icon?: ReactNode;
  /** Adds the crisp pointer hover scale. Use for pills that act as links or toggles. */
  interactive?: boolean;
}

/** A rounded label. Pass `interactive` only when it is wrapped by, or is itself, a control. */
export function Pill({ tone = "tint", icon, interactive = false, className, children, ...rest }: PillProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-[0.4em] rounded-pill px-[0.9em] py-[0.35em] text-[0.875rem] font-medium leading-none",
        TONE_CLASS[tone],
        interactive && HOVER_LIFT,
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </span>
  );
}
