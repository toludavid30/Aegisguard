import { describe, expect, it } from "vitest";
import { showToken, showUsdc, tryParseUsdc } from "./amount";

describe("amount parsing", () => {
  it("parses plain, decimal and comma-grouped USDC", () => {
    expect(tryParseUsdc("100")).toBe(100_000_000n);
    expect(tryParseUsdc("1,250.5")).toBe(1_250_500_000n);
    expect(tryParseUsdc(" 0.000001 ")).toBe(1n);
    expect(tryParseUsdc(".5")).toBe(500_000n);
  });

  it("rejects empty, zero, negative, non-numeric and too-precise input", () => {
    for (const bad of ["", "   ", ".", "0", "0.0", "-5", "abc", "1e6", "1.2.3", "0.0000001", "1 000"]) {
      expect(tryParseUsdc(bad), bad).toBeUndefined();
    }
  });
});

describe("amount display", () => {
  it("shows USDC with separators and two decimals, and a placeholder while loading", () => {
    expect(showUsdc(1_234_500_000n)).toBe("1,234.50");
    expect(showUsdc(5n)).toBe("0.000005");
    expect(showUsdc(5_000_000n)).toBe("5.00");
    expect(showUsdc(undefined)).toBe("…");
  });

  it("shows token amounts without trailing zeros", () => {
    expect(showToken(1_500_000_000_000_000_000n, 18)).toBe("1.5");
    expect(showToken(2n * 10n ** 18n, 18)).toBe("2");
    expect(showToken(333_333_333_333_333n, 18)).toBe("0.000333");
    expect(showToken(undefined, 18)).toBe("…");
  });
});
