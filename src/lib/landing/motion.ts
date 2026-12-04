/** Pure helpers behind the landing page's motion, kept separate so they can be tested without a browser. */

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Scroll-scrubbed progress from "top bottom" (the element's top edge enters at the bottom of the viewport, progress 0)
 * to "center center" (the element's centre reaches the viewport's centre, progress 1). design.md §6.7.
 */
export function scrubProgress(rectTop: number, rectHeight: number, viewportHeight: number): number {
  const distance = viewportHeight / 2 + rectHeight / 2;
  if (distance <= 0) return 1;
  return clamp01((viewportHeight - rectTop) / distance);
}

/** A count-up value at `progress`, rounded to `decimals`. Never overshoots the target. */
export function countUp(target: number, progress: number, decimals = 0): number {
  const factor = 10 ** decimals;
  return Math.round(target * clamp01(progress) * factor) / factor;
}

/** design.md §6.0 `easeInOutCubic`. */
export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
}

export const LOADER_FILL_MS = 1300;

/** The loader's counter (0 to 100) after `elapsedMs`. */
export function loaderPercent(elapsedMs: number): number {
  return Math.round(easeInOutCubic(elapsedMs / LOADER_FILL_MS) * 100);
}

/** Zero-padded three-digit counter: 7 becomes "007". */
export function pad3(value: number): string {
  return String(Math.max(0, Math.min(100, Math.round(value)))).padStart(3, "0");
}

export const IDLE_FRAME_LIMIT = 120;

/**
 * Decides when the X-Ray canvas may stop its animation loop. Any pointer activity resets the count; after
 * `limit` consecutive frames with none, `tick` returns false and the caller stops requesting frames and frees its buffers.
 */
export class IdleGate {
  private idle = 0;
  constructor(private readonly limit: number = IDLE_FRAME_LIMIT) {}

  activity(): void {
    this.idle = 0;
  }

  /** Call once per frame. Returns true while the loop should keep going. */
  tick(): boolean {
    this.idle += 1;
    return this.idle < this.limit;
  }

  get idleFrames(): number {
    return this.idle;
  }
}

export type LiveRegime = "NORMAL" | "ELEVATED" | "CASCADE_HALT";

/** design.md §7.1: where the Risk Spectrum marker sits for each live regime. `null` when the regime is unknown. */
export const SPECTRUM_POSITION: Record<LiveRegime, number> = { NORMAL: 28, ELEVATED: 55, CASCADE_HALT: 82 };

export function spectrumPosition(regime: LiveRegime | null | undefined): number | null {
  return regime ? SPECTRUM_POSITION[regime] : null;
}
