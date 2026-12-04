import { afterEach, describe, expect, it } from "vitest";
import { computeRootFontSize } from "./grid";
import { isScrollLocked, registerScroller, resetScrollLock, startScroll, stopScroll } from "./scrollLock";
import { dampingRatio, isAtRest, SPRING_PRESETS, settleTimeSec, stepSpring, type SpringState } from "./spring";

describe("spring solver", () => {
  it("settles every preset on its target", () => {
    for (const [name, preset] of Object.entries(SPRING_PRESETS)) {
      const t = settleTimeSec(preset);
      expect(t, name).toBeLessThan(3);
    }
  });

  it("only a critically damped preset is overshoot-free; the others stay within a small bounce", () => {
    for (const [name, preset] of Object.entries(SPRING_PRESETS)) {
      let state: SpringState = { x: 0, v: 0 };
      let peak = 0;
      for (let i = 0; i < 600; i += 1) {
        state = stepSpring(state, 1, preset, 1 / 60);
        peak = Math.max(peak, state.x);
      }
      expect(isAtRest(state, 1), name).toBe(true);
      if (dampingRatio(preset) >= 1) expect(peak, name).toBeLessThanOrEqual(1.0001);
      else expect(peak, name).toBeLessThan(1.25);
    }
    expect(dampingRatio(SPRING_PRESETS.preloaderCurtain)).toBeGreaterThanOrEqual(1);
  });

  it("the crisp hover preset is deliberately under-damped (a tactile overshoot)", () => {
    expect(dampingRatio(SPRING_PRESETS.pillHover)).toBeLessThan(0.6);
    expect(dampingRatio(SPRING_PRESETS.bentoLift)).toBeLessThan(0.75);
  });

  it("carries the design's CSS fallback for each preset", () => {
    expect(SPRING_PRESETS.preloaderCurtain.cssEasing).toBe("cubic-bezier(0.22, 1, 0.36, 1)");
    expect(SPRING_PRESETS.pillHover.cssEasing).toBe("cubic-bezier(0.2, 0.8, 0.2, 1)");
    expect(SPRING_PRESETS.overlay.cssDurationMs).toBe(420);
  });

  it("stays stable for a huge frame gap", () => {
    const state = stepSpring({ x: 0, v: 0 }, 1, SPRING_PRESETS.pillHover, 5);
    expect(Number.isFinite(state.x)).toBe(true);
    expect(Math.abs(state.x)).toBeLessThan(5);
  });
});

describe("adaptive grid", () => {
  it("leaves the CSS media queries in charge up to 1920px", () => {
    expect(computeRootFontSize(1920)).toBeNull();
    expect(computeRootFontSize(1280)).toBeNull();
  });

  it("scales with the design.md formula above 1920px", () => {
    expect(computeRootFontSize(2560)).toBeCloseTo(19.5547, 3);
    expect(computeRootFontSize(3840)).toBeGreaterThan(computeRootFontSize(2560) ?? 0);
  });
});

describe("scroll lock", () => {
  afterEach(() => {
    resetScrollLock();
    registerScroller(null);
  });

  it("unlocks only when every owner has released", () => {
    const calls: string[] = [];
    registerScroller({ stop: () => calls.push("stop"), start: () => calls.push("start") });
    stopScroll("modal");
    stopScroll("drawer");
    expect(isScrollLocked()).toBe(true);
    startScroll("modal");
    expect(isScrollLocked()).toBe(true);
    expect(calls).not.toContain("start");
    startScroll("drawer");
    expect(isScrollLocked()).toBe(false);
    expect(calls.at(-1)).toBe("start");
  });

  it("is safe to release an owner that never locked", () => {
    expect(() => startScroll("ghost")).not.toThrow();
    expect(isScrollLocked()).toBe(false);
  });
});
