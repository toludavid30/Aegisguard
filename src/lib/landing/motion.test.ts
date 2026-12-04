import { describe, expect, it } from "vitest";
import { countUp, easeInOutCubic, IDLE_FRAME_LIMIT, IdleGate, loaderPercent, LOADER_FILL_MS, pad3, scrubProgress, spectrumPosition } from "./motion";

describe("scroll-scrubbed progress", () => {
  const vh = 800;
  const h = 400;
  it("is 0 when the panel's top is at the bottom of the viewport", () => {
    expect(scrubProgress(vh, h, vh)).toBe(0);
    expect(scrubProgress(vh + 500, h, vh)).toBe(0);
  });
  it("is 1 when the panel's centre reaches the viewport centre", () => {
    expect(scrubProgress(vh / 2 - h / 2, h, vh)).toBe(1);
    expect(scrubProgress(-300, h, vh)).toBe(1);
  });
  it("rises monotonically in between", () => {
    const samples = [800, 700, 600, 500, 400, 300, 200].map((top) => scrubProgress(top, h, vh));
    for (let i = 1; i < samples.length; i++) expect(samples[i] as number).toBeGreaterThanOrEqual(samples[i - 1] as number);
    expect(samples[3]).toBeGreaterThan(0);
    expect(samples[3]).toBeLessThan(1);
  });
});

describe("count-up", () => {
  it("scales to the target and never overshoots it", () => {
    expect(countUp(100, 0)).toBe(0);
    expect(countUp(100, 0.5)).toBe(50);
    expect(countUp(100, 1)).toBe(100);
    expect(countUp(100, 3)).toBe(100);
    expect(countUp(100, -1)).toBe(0);
    expect(countUp(0.7, 0.5, 2)).toBe(0.35);
    expect(countUp(0.01, 1, 2)).toBe(0.01);
  });
});

describe("page loader maths", () => {
  it("eases 0 to 100 over 1300 ms", () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(loaderPercent(0)).toBe(0);
    expect(loaderPercent(LOADER_FILL_MS)).toBe(100);
    expect(loaderPercent(LOADER_FILL_MS * 3)).toBe(100);
    expect(loaderPercent(LOADER_FILL_MS * 0.25)).toBeLessThan(10); // slow start
  });
  it("zero-pads to three digits", () => {
    expect(pad3(0)).toBe("000");
    expect(pad3(7.4)).toBe("007");
    expect(pad3(100)).toBe("100");
    expect(pad3(250)).toBe("100");
  });
});

describe("X-Ray idle gate", () => {
  it("lets the loop run until 120 idle frames and resets on activity", () => {
    const gate = new IdleGate();
    for (let i = 0; i < IDLE_FRAME_LIMIT - 1; i++) expect(gate.tick()).toBe(true);
    expect(gate.tick()).toBe(false);
    gate.activity();
    expect(gate.idleFrames).toBe(0);
    expect(gate.tick()).toBe(true);
  });
});

describe("risk spectrum position", () => {
  it("maps each live regime to its marker position and reports unknown as null", () => {
    expect(spectrumPosition("NORMAL")).toBe(28);
    expect(spectrumPosition("ELEVATED")).toBe(55);
    expect(spectrumPosition("CASCADE_HALT")).toBe(82);
    expect(spectrumPosition(null)).toBeNull();
    expect(spectrumPosition(undefined)).toBeNull();
  });
});

describe("verdict sentence", () => {
  const clean = { devSniperBps: 0, top10Bps: 408, criticalRiskFlags: 0, safetyScore: 100, macroLiq1hUsd: "22778165", poolLiquidityUsd: "94600000" };

  it("says it passes only when every vault check passes", async () => {
    const { describeVerdict } = await import("./verdict");
    expect(describeVerdict(clean, false)).toEqual({ passing: true, text: "Passes the default policy" });
  });

  it("names the first check the vault would revert on, with its error", async () => {
    const { describeVerdict } = await import("./verdict");
    const upgradeable = describeVerdict({ ...clean, criticalRiskFlags: 16 }, false);
    expect(upgradeable.passing).toBe(false);
    expect(upgradeable.text).toMatch(/GoPlusRiskBlocked/);
    expect(describeVerdict({ ...clean, top10Bps: 7000 }, false).text).toMatch(/Top10ConcentrationExceeded/);
    expect(describeVerdict({ ...clean, safetyScore: 59 }, false).text).toMatch(/SafetyScoreTooLow/);
    // A high score alone is not enough: the macro limit is strict.
    expect(describeVerdict({ ...clean, macroLiq1hUsd: "150000000" }, false).text).toMatch(/MacroCascadeHaltActive/);
  });

  it("fails closed whatever the numbers say", async () => {
    const { describeVerdict } = await import("./verdict");
    expect(describeVerdict(clean, true)).toEqual({ passing: false, text: "Fail closed: data unavailable" });
  });
});
