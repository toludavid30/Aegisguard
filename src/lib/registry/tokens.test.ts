import { describe, expect, it } from "vitest";
import { getAddress } from "viem";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import {
  CHAIN_LABELS,
  TOKEN_REGISTRY,
  UnknownTokenError,
  buildRegistry,
  getPreset,
  listTargets,
  resolveForData,
  resolveForExecution,
  resolveToken,
} from "./tokens";

describe("token registry", () => {
  it("labels both chains for the Inspector", () => {
    expect(CHAIN_LABELS).toEqual({ dataSourceChain: "base-mainnet", executionChain: "base-sepolia" });
  });

  it("stores every address in checksummed form", () => {
    for (const token of TOKEN_REGISTRY) {
      expect(token.mainnetAddress).toBe(getAddress(token.mainnetAddress));
      expect(token.sepoliaAddress).toBe(getAddress(token.sepoliaAddress));
    }
  });

  it("round-trips mainnet -> sepolia -> mainnet for every token", () => {
    for (const token of TOKEN_REGISTRY) {
      const execution = resolveForExecution(token.mainnetAddress);
      expect(execution.sepoliaAddress).toBe(token.sepoliaAddress);
      expect(resolveForData(execution.sepoliaAddress).mainnetAddress).toBe(token.mainnetAddress);
    }
  });

  it("accepts lower-case and upper-case input", () => {
    const weth = TOKEN_REGISTRY.find((t) => t.symbol === "WETH");
    expect(weth).toBeDefined();
    expect(resolveForExecution(weth!.mainnetAddress.toLowerCase()).symbol).toBe("WETH");
    expect(resolveForData(weth!.sepoliaAddress.toLowerCase()).symbol).toBe("WETH");
  });

  it("throws for unknown addresses in both directions", () => {
    const stranger = `0x${"12".repeat(20)}`;
    expect(() => resolveForExecution(stranger)).toThrow(UnknownTokenError);
    expect(() => resolveForData(stranger)).toThrow(UnknownTokenError);
  });

  it("throws for malformed input instead of guessing", () => {
    expect(() => resolveForExecution("0x123")).toThrow(UnknownTokenError);
    expect(() => resolveForData("")).toThrow(UnknownTokenError);
  });

  it("does not resolve a sepolia address as mainnet or vice versa", () => {
    const koodog = TOKEN_REGISTRY.find((t) => t.symbol === "KOODOG");
    expect(() => resolveForExecution(koodog!.sepoliaAddress)).toThrow(UnknownTokenError);
    expect(() => resolveForData(koodog!.mainnetAddress)).toThrow(UnknownTokenError);
  });

  it("points each entry at the deployed Base Sepolia mock", () => {
    expect(resolveToken("USDC").sepoliaAddress).toBe(baseSepoliaAddresses.mUSDC);
    expect(resolveToken("WETH").sepoliaAddress).toBe(baseSepoliaAddresses.mWETH);
    expect(resolveToken("KOODOG").sepoliaAddress).toBe(baseSepoliaAddresses.mDEGEN);
  });

  it("has exactly one clean and one risky preset, both targets", () => {
    const clean = getPreset("clean");
    const risky = getPreset("risky");
    expect(clean.symbol).toBe("WETH");
    expect(risky.symbol).toBe("KOODOG");
    expect([clean.role, risky.role]).toEqual(["target", "target"]);
    expect(TOKEN_REGISTRY.filter((t) => t.preset)).toHaveLength(2);
  });

  it("keeps USDC (6 decimals) as the only input token", () => {
    const inputs = TOKEN_REGISTRY.filter((t) => t.role === "input");
    expect(inputs.map((t) => [t.symbol, t.decimals])).toEqual([["USDC", 6]]);
    expect(listTargets().map((t) => t.symbol)).toEqual(["WETH", "KOODOG"]);
  });

  it("resolves by symbol case-insensitively and by address", () => {
    expect(resolveToken("weth").symbol).toBe("WETH");
    expect(resolveToken(TOKEN_REGISTRY[1]!.mainnetAddress).symbol).toBe(TOKEN_REGISTRY[1]!.symbol);
    expect(() => resolveToken("DOGE")).toThrow(UnknownTokenError);
  });

  it("rejects a registry with duplicate addresses", () => {
    const base = TOKEN_REGISTRY[1]!;
    expect(() => buildRegistry([base, { ...base, symbol: "DUP" }])).toThrow(/Duplicate address/);
    const other = TOKEN_REGISTRY[2]!;
    expect(() => buildRegistry([base, { ...other, sepoliaAddress: base.sepoliaAddress }])).toThrow(/Duplicate address/);
  });

  it("rejects malformed addresses and normalises to checksum when valid", () => {
    const base = TOKEN_REGISTRY[1]!;
    expect(() => buildRegistry([{ ...base, mainnetAddress: "0x123" }])).toThrow();
    const [built] = buildRegistry([{ ...base, mainnetAddress: base.mainnetAddress.toLowerCase() }]);
    expect(built?.mainnetAddress).toBe(base.mainnetAddress);
  });
});
