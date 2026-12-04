import type { ReactElement, SVGProps } from "react";

/** Inline SVG icons from design.md §5. All inherit `currentColor` and scale with `1em`. */
export interface IconProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  /** Accessible name. Omit for decorative icons (they get `aria-hidden`). */
  title?: string;
}

function a11y(title: string | undefined): SVGProps<SVGSVGElement> {
  return title ? { role: "img", "aria-label": title } : { "aria-hidden": true };
}

function Stroke({ title, weight, children, ...rest }: IconProps & { weight: number; children: ReactElement | ReactElement[] }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...a11y(title)}
      {...rest}
    >
      {children}
    </svg>
  );
}

/** Brand emblem: a four-point cryptographic shield-spark. */
export function AegisMark({ title, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 48 48" width="1em" height="1em" fill="currentColor" {...a11y(title)} {...rest}>
      <path d="M24 2C26.4 15.2 31.8 20.6 45 24C31.8 27.4 26.4 32.8 24 46C21.6 32.8 16.2 27.4 3 24C16.2 20.6 21.6 15.2 24 2Z" />
      <circle cx="24" cy="24" r="3.5" fill="var(--abyss)" />
    </svg>
  );
}

export function ShieldCheck(props: IconProps) {
  return (
    <Stroke weight={1.75} {...props}>
      <path d="M12 2.5L4.5 5.8v6.1c0 5.1 3.2 9.8 7.5 11.6 4.3-1.8 7.5-6.5 7.5-11.6V5.8L12 2.5z" />
      <path d="M9 12.2l2.1 2.1 4.2-4.3" />
    </Stroke>
  );
}

export function RadarPulse({ title, ...rest }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" strokeWidth={1.6} {...a11y(title)} {...rest}>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.8" fill="currentColor" />
    </svg>
  );
}

export function ArrowRight(props: IconProps) {
  return (
    <Stroke weight={2} {...props}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </Stroke>
  );
}

export function ArrowUpRight(props: IconProps) {
  return (
    <Stroke weight={2} {...props}>
      <path d="M7 17L17 7M8 7h9v9" />
    </Stroke>
  );
}

export function MenuGrid(props: IconProps) {
  return (
    <Stroke weight={2} {...props}>
      <path d="M4 7h16M4 12h16M4 17h16" />
    </Stroke>
  );
}

export function CloseX(props: IconProps) {
  return (
    <Stroke weight={2} {...props}>
      <path d="M5 5l14 14M19 5L5 19" />
    </Stroke>
  );
}

/**
 * Two status glyphs in the same geometric style, added because design.md §5 has no warning mark and status must
 * never rely on colour alone. WarnTriangle marks elevated risk; BlockBar marks a hard stop.
 */
export function WarnTriangle(props: IconProps) {
  return (
    <Stroke weight={1.75} {...props}>
      <path d="M12 3.5L2.8 19.5h18.4L12 3.5z" />
      <path d="M12 10v4.2M12 17.3v.2" />
    </Stroke>
  );
}

export function BlockBar(props: IconProps) {
  return (
    <Stroke weight={1.75} {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.6 5.6l12.8 12.8" />
    </Stroke>
  );
}
