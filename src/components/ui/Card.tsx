import type { HTMLAttributes } from "react";
import { cn } from "@/lib/cn";

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** `light` is the airy editorial card; `abyss` is the Midnight Abyss monolith. */
  surface?: "light" | "abyss";
  /** Pointer-only lift of 8px with a slight scale (the bento card spring, design.md §4.2). */
  lift?: boolean;
  size?: "lg" | "sm";
}

export function Card({ surface = "light", lift = false, size = "lg", className, children, ...rest }: CardProps) {
  return (
    <div
      className={cn(
        size === "lg" ? "rounded-card p-[2rem]" : "rounded-card-sm p-[1.25rem]",
        surface === "abyss"
          ? "bg-abyss-sheen text-ink-on-dark"
          : "on-light border border-hairline bg-pure text-ink",
        lift && "hover-spring transition-transform duration-[450ms] ease-curtain hover:-translate-y-2 hover:scale-[1.012]",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}
