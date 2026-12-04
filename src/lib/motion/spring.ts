/**
 * Critically-damped spring solver (design.md §4.2): a = k * (target - x) - c * v, mass 1.
 * Pure maths plus one rAF runner. Every preset carries the CSS cubic-bezier the design specifies as a fallback.
 */
export interface SpringConfig {
  tension: number;
  friction: number;
}

export interface SpringPreset extends SpringConfig {
  /** CSS easing used when JS springs are off (reduced motion, no rAF, SSR). */
  cssEasing: string;
  /** Duration of the CSS fallback in milliseconds. */
  cssDurationMs: number;
}

const CURTAIN = "cubic-bezier(0.22, 1, 0.36, 1)";
const CRISP = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export const SPRING_PRESETS = {
  preloaderCurtain: { tension: 220, friction: 30, cssEasing: CURTAIN, cssDurationMs: 700 },
  headerEntrance: { tension: 210, friction: 26, cssEasing: CURTAIN, cssDurationMs: 700 },
  pillHover: { tension: 320, friction: 18, cssEasing: CRISP, cssDurationMs: 350 },
  capabilityRow: { tension: 240, friction: 26, cssEasing: CURTAIN, cssDurationMs: 450 },
  bentoLift: { tension: 260, friction: 22, cssEasing: CURTAIN, cssDurationMs: 450 },
  telemetryCarousel: { tension: 300, friction: 28, cssEasing: CRISP, cssDurationMs: 380 },
  overlay: { tension: 260, friction: 30, cssEasing: CURTAIN, cssDurationMs: 420 },
} as const satisfies Record<string, SpringPreset>;

export type SpringPresetName = keyof typeof SPRING_PRESETS;

export interface SpringState {
  x: number;
  v: number;
}

/** Damping ratio: 1 is critically damped, below 1 overshoots. */
export function dampingRatio({ tension, friction }: SpringConfig): number {
  return friction / (2 * Math.sqrt(tension));
}

/** One semi-implicit Euler step, sub-stepped so stiff springs stay stable at 60fps. */
export function stepSpring(state: SpringState, target: number, config: SpringConfig, dtSec: number): SpringState {
  const maxStep = 1 / 240;
  let { x, v } = state;
  let remaining = Math.min(dtSec, 0.064);
  while (remaining > 0) {
    const dt = Math.min(maxStep, remaining);
    const a = config.tension * (target - x) - config.friction * v;
    v += a * dt;
    x += v * dt;
    remaining -= dt;
  }
  return { x, v };
}

export function isAtRest(state: SpringState, target: number, epsilon = 0.001): boolean {
  return Math.abs(target - state.x) < epsilon && Math.abs(state.v) < epsilon;
}

/** Seconds the spring takes to settle at 60fps. Capped so a bad config cannot loop forever. */
export function settleTimeSec(config: SpringConfig, from = 0, to = 1, capSec = 10): number {
  let state: SpringState = { x: from, v: 0 };
  let t = 0;
  while (t < capSec && !isAtRest(state, to)) {
    state = stepSpring(state, to, config, 1 / 60);
    t += 1 / 60;
  }
  return t;
}

export function motionAllowed(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** True on devices with a real hover pointer. Hover springs stay off on touch (`hover: none`). */
export function hoverCapable(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(hover: hover)").matches;
}

/**
 * Animates a value with a preset. Under reduced motion, or without rAF, it jumps straight to `to`.
 * Returns a cancel function; calling it leaves the value where it is.
 */
export function animateSpring(
  from: number,
  to: number,
  preset: SpringPresetName | SpringConfig,
  onUpdate: (value: number) => void,
  onDone?: () => void,
): () => void {
  const config = typeof preset === "string" ? SPRING_PRESETS[preset] : preset;
  if (!motionAllowed() || typeof requestAnimationFrame !== "function") {
    onUpdate(to);
    onDone?.();
    return () => undefined;
  }
  let state: SpringState = { x: from, v: 0 };
  let last = performance.now();
  let frame = 0;
  let cancelled = false;
  const tick = (now: number) => {
    if (cancelled) return;
    state = stepSpring(state, to, config, (now - last) / 1000);
    last = now;
    if (isAtRest(state, to)) {
      onUpdate(to);
      onDone?.();
      return;
    }
    onUpdate(state.x);
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    cancelAnimationFrame(frame);
  };
}
