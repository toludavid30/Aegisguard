import { describe, expect, it } from "vitest";
import { contrastRatio, TOKENS } from "./contrast";

describe("design.md §2.3 contrast invariants", () => {
  // Measured values: jade/abyss 13.12 and pink/abyss 9.44. design.md cites 13.6 and 9.8, which overstate them; both
  // are comfortably above the AAA threshold of 7, which is what the invariant needs.
  it("ink on Aqua Jade and Baby Pink is AAA", () => {
    expect(contrastRatio(TOKENS.abyss, TOKENS.jade)).toBeGreaterThan(13);
    expect(contrastRatio(TOKENS.abyss, TOKENS.pink)).toBeGreaterThan(9.4);
  });

  it("Aqua Jade and Baby Pink text on Midnight Abyss is AAA", () => {
    expect(contrastRatio(TOKENS.jade, TOKENS.abyss)).toBeGreaterThanOrEqual(7);
    expect(contrastRatio(TOKENS.pink, TOKENS.abyss)).toBeGreaterThanOrEqual(7);
  });

  it("white on the pastels fails, which is why it is forbidden", () => {
    expect(contrastRatio(TOKENS.white, TOKENS.jade)).toBeLessThan(2);
    expect(contrastRatio(TOKENS.white, TOKENS.pink)).toBeLessThan(2);
  });

  it("muted ink stays readable on the canvas", () => {
    expect(contrastRatio(TOKENS.inkMuted, TOKENS.canvas)).toBeGreaterThan(4.5);
  });
});
