import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { HOVER_LIFT } from "./tones";

export type ButtonVariant = "primary" | "pink" | "dark" | "outline" | "ghost";

const VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-jade text-abyss",
  pink: "bg-pink text-abyss",
  dark: "bg-abyss text-ink-on-dark",
  outline: "border border-hairline bg-pure text-ink",
  ghost: "bg-transparent text-ink hover:bg-tint",
};

interface Common {
  variant?: ButtonVariant;
  size?: "md" | "lg";
  leading?: ReactNode;
  trailing?: ReactNode;
  /** Shows a busy state and blocks clicks. Pair it with a visible status line for the transaction state. */
  loading?: boolean;
}

export type ButtonProps = Common & ButtonHTMLAttributes<HTMLButtonElement> & { href?: undefined };
export type LinkButtonProps = Common & AnchorHTMLAttributes<HTMLAnchorElement> & { href: string };

function classes({ variant = "primary", size = "md", loading }: Common, extra?: string): string {
  return cn(
    // min-h keeps the tap target at 44px or more at the base rem.
    "inline-flex min-h-[2.75rem] items-center justify-center gap-[0.5em] rounded-pill font-medium leading-none",
    size === "lg" ? "px-[1.75em] text-[1rem]" : "px-[1.25em] text-[0.875rem]",
    VARIANT[variant],
    HOVER_LIFT,
    "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100",
    loading && "cursor-progress",
    extra,
  );
}

/** One primary action per screen; demote the rest to `outline` or `ghost`. */
export function Button(props: ButtonProps | LinkButtonProps) {
  if (props.href !== undefined) {
    const { variant, size, leading, trailing, loading, className, children, ...rest } = props;
    return (
      <a className={classes({ variant, size, loading }, className)} {...rest}>
        {leading}
        {children}
        {trailing}
      </a>
    );
  }
  const { variant, size, leading, trailing, loading, className, children, disabled, type = "button", ...rest } = props;
  return (
    <button
      type={type}
      className={classes({ variant, size, loading }, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {leading}
      {children}
      {trailing}
    </button>
  );
}
