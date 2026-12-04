import { encodeErrorResult, type AbiParameter, type Hex } from "viem";
import { describe, expect, it } from "vitest";
import { bpsToPercent, decodeContractError, flagNames, MERGED_ABI, usdWhole } from "./decodeContractError";

const ADDRESS = "0x4200000000000000000000000000000000000006";

function sample(input: AbiParameter): unknown {
  if (input.type === "address") return ADDRESS;
  if (input.type === "string") return "text";
  if (input.type === "bool") return true;
  if (input.type.startsWith("uint8")) return 16;
  if (input.type === "uint16") return 2840;
  if (input.type === "uint64") return 150_000_000n;
  return 1_500_000_000n;
}

const errors = MERGED_ABI.filter((entry) => entry.type === "error");
// Errors that come from OpenZeppelin base contracts, not from AegisGuard's own logic: they get the generic message.
const LIBRARY_ERRORS = /^(ERC20|Ownable|ReentrancyGuard|SafeERC20|InvalidShortString|StringTooLong)/;

function revertData(name: string): Hex {
  const entry = errors.find((e) => e.name === name);
  if (!entry) throw new Error(`no ${name}`);
  return encodeErrorResult({ abi: MERGED_ABI, errorName: name, args: entry.inputs.map(sample) } as never);
}

describe("decodeContractError: every custom error", () => {
  it("covers all of the app's own errors with a specific message and decodes every other one generically", () => {
    expect(errors.length).toBeGreaterThan(35);
    for (const entry of errors) {
      const decoded = decodeContractError(revertData(entry.name));
      expect(decoded.name, entry.name).toBe(entry.name);
      expect(decoded.kind, entry.name).toBe("custom");
      if (LIBRARY_ERRORS.test(entry.name)) {
        expect(decoded.message, entry.name).toContain(`Contract reverted with ${entry.name}`);
      } else {
        expect(decoded.message, entry.name).not.toContain("Contract reverted with");
        expect(decoded.message.length, entry.name).toBeGreaterThan(12);
      }
    }
  });

  it("states actual versus limit for each threshold error", () => {
    const msg = (errorName: string, args: unknown[]) =>
      decodeContractError(encodeErrorResult({ abi: MERGED_ABI, errorName, args } as never)).message;
    expect(msg("Top10ConcentrationExceeded", [7171, 4500])).toBe("Blocked by AegisGuardVault: Top-10 holders own 71.7%, above your 45.0% cap");
    expect(msg("SafetyScoreTooLow", [41, 60])).toContain("safety score 41 is below your minimum of 60");
    expect(msg("MacroCascadeHaltActive", [152_000_000n, 150_000_000n])).toContain("$152,000,000");
    expect(msg("MacroCascadeHaltActive", [152_000_000n, 150_000_000n])).toContain("$150,000,000");
    expect(msg("PoolLiquidityTooThin", [7_294n, 50_000n])).toContain("$7,294");
    expect(msg("PoolLiquidityTooThin", [7_294n, 50_000n])).toContain("$50,000");
    const cap = msg("SwapAmountExceedsCap", [1_500_000_000n, 1_000_000_000n]);
    expect(cap).toContain("1,500.00 USDC");
    expect(cap).toContain("1,000.00 USDC");
  });

  it("reproduces the rules.md example wording for a real breach", () => {
    const data = encodeErrorResult({ abi: MERGED_ABI, errorName: "DevSniperThresholdBreached", args: [2840, 1500] });
    expect(decodeContractError(data).message).toBe("Blocked by AegisGuardVault: Dev+Sniper 28.4% exceeds your 15.0% cap");
  });

  it("names the Go+ flags behind GoPlusRiskBlocked", () => {
    const data = encodeErrorResult({ abi: MERGED_ABI, errorName: "GoPlusRiskBlocked", args: [0x12] });
    const message = decodeContractError(data).message;
    expect(message).toContain("0x12");
    expect(message).toContain("mintable supply");
    expect(message).toContain("upgradeable proxy");
  });

  it("computes ages from the timestamps in expiry errors", () => {
    const data = encodeErrorResult({ abi: MERGED_ABI, errorName: "AttestationExpired", args: [1_000n, 1_075n] });
    expect(decodeContractError(data).message).toContain("75s ago");
  });
});

describe("decodeContractError: where the revert data lives", () => {
  const data = encodeErrorResult({ abi: MERGED_ABI, errorName: "SafetyScoreTooLow", args: [41, 60] });

  it("reads a viem error whose cause carries the raw revert bytes", () => {
    const error = Object.assign(new Error("execution reverted"), { cause: { cause: { raw: data } } });
    expect(decodeContractError(error).message).toContain("safety score 41 is below your minimum of 60");
  });

  it("reads an error viem already decoded", () => {
    const error = { cause: { data: { errorName: "SafetyScoreTooLow", args: [41, 60] } } };
    expect(decodeContractError(error).name).toBe("SafetyScoreTooLow");
  });

  it("is honest about unknown selectors, wallet rejections and plain failures", () => {
    expect(decodeContractError("0xdeadbeef" as Hex).kind).toBe("unknown");
    expect(decodeContractError(new Error("User rejected the request.")).message).toBe("You rejected the request in your wallet");
    expect(decodeContractError(undefined).message).toBe("The transaction failed for an unknown reason");
  });

  it("never echoes raw revert bytes to the user", () => {
    expect(decodeContractError("0xdeadbeef00000000" as Hex).message).not.toContain("00000000");
  });
});

describe("formatting helpers", () => {
  it("formats basis points, dollars and flags", () => {
    expect(bpsToPercent(1500)).toBe("15.0%");
    expect(bpsToPercent(7171n)).toBe("71.7%");
    expect(usdWhole(1_250_000n)).toBe("$1,250,000");
    expect(flagNames(0x80)).toEqual(["no security data"]);
    expect(flagNames(0)).toEqual([]);
  });
});
