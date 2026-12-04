import { FLAGS } from "@/lib/risk/flags";
import type { PolicyInput } from "@/lib/contracts/calls";
import { fmtBps, fmtUsd, fmtUsdCompact } from "@/lib/format";
import { formatUsdc } from "@/onchain-money";

/** The attested numbers the vault will compare, as the relayer signs them. */
export interface PreflightTelemetry {
  devSniperBps: number;
  top10Bps: number;
  flags: number;
  safetyScore: number;
  macroLiq1hUsd: bigint;
  poolLiquidityUsd: bigint;
}

export type PreflightStatus = "PASS" | "BREACH";

export interface PreflightRow {
  id: "cap" | "flags" | "devSniper" | "top10" | "score" | "macro" | "pool";
  label: string;
  /** The measured value, formatted. */
  actual: string;
  /** The relation that actually holds between the value and the limit, e.g. "<=" when it passes and ">" when it breaches. */
  relation: "<=" | ">" | "<" | ">=";
  limit: string;
  status: PreflightStatus;
  /** The custom error the vault reverts with when this row breaches. */
  vaultError: string;
}

export interface PreflightResult {
  rows: PreflightRow[];
  breached: boolean;
  /** The first breach in the vault's own check order, i.e. the error the chain would return. */
  firstBreach: PreflightRow | undefined;
  /** False when the wallet has never saved a policy: every swap is blocked until it does. */
  policySet: boolean;
}

const usdc = (units: bigint): string => `${formatUsdc(units)} USDC`;

function row(
  id: PreflightRow["id"],
  label: string,
  actual: string,
  limit: string,
  passes: boolean,
  relations: [PreflightRow["relation"], PreflightRow["relation"]],
  vaultError: string,
): PreflightRow {
  return { id, label, actual, relation: passes ? relations[0] : relations[1], limit, status: passes ? "PASS" : "BREACH", vaultError };
}

/**
 * The same comparisons, in the same order, as `AegisGuardVault.executeProtectedSwap`. This is a courtesy preview: the
 * vault decides, and a bypassed pre-check still reaches it. Note the macro rule is strict: liquidations AT the limit halt.
 */
export function evaluatePreflight(policy: PolicyInput | undefined, telemetry: PreflightTelemetry, amountIn: bigint): PreflightResult {
  const p: PolicyInput = policy ?? {
    maxDevSniperBps: 0,
    maxTop10Bps: 0,
    blockCriticalGoPlus: true,
    minSafetyScore: 0,
    maxMacroLiq1hUsd: 0n,
    minPoolLiquidityUsd: 0n,
    maxSingleSwapUsd: 0n,
  };
  const t = telemetry;
  const flagsBlocked = (t.flags & FLAGS.DATA_UNAVAILABLE) !== 0 || (p.blockCriticalGoPlus && t.flags !== 0);
  const flagText = t.flags === 0 ? "none" : `0x${t.flags.toString(16)}`;

  const rows: PreflightRow[] = [
    row("cap", "Swap amount", usdc(amountIn), usdc(p.maxSingleSwapUsd), amountIn <= p.maxSingleSwapUsd, ["<=", ">"], "SwapAmountExceedsCap"),
    row("flags", "Go+ risk flags", flagText, p.blockCriticalGoPlus ? "none allowed" : "only 0x80 blocks", !flagsBlocked, ["<=", ">"], "GoPlusRiskBlocked"),
    row("devSniper", "Dev+Sniper", fmtBps(t.devSniperBps), fmtBps(p.maxDevSniperBps), t.devSniperBps <= p.maxDevSniperBps, ["<=", ">"], "DevSniperThresholdBreached"),
    row("top10", "Top-10 holders", fmtBps(t.top10Bps), fmtBps(p.maxTop10Bps), t.top10Bps <= p.maxTop10Bps, ["<=", ">"], "Top10ConcentrationExceeded"),
    row("score", "Safety score", String(t.safetyScore), String(p.minSafetyScore), t.safetyScore >= p.minSafetyScore, [">=", "<"], "SafetyScoreTooLow"),
    row("macro", "1h liquidations", fmtUsdCompact(Number(t.macroLiq1hUsd)), fmtUsdCompact(Number(p.maxMacroLiq1hUsd)), t.macroLiq1hUsd < p.maxMacroLiq1hUsd, ["<", ">="], "MacroCascadeHaltActive"),
    row("pool", "Pool liquidity", fmtUsd(Number(t.poolLiquidityUsd)), fmtUsd(Number(p.minPoolLiquidityUsd)), t.poolLiquidityUsd >= p.minPoolLiquidityUsd, [">=", "<"], "PoolLiquidityTooThin"),
  ];
  const firstBreach = rows.find((r) => r.status === "BREACH");
  return { rows, breached: firstBreach !== undefined, firstBreach, policySet: policy !== undefined && policy.maxSingleSwapUsd > 0n };
}

/** The attested numbers from a `/api/radar` response, as the checklist compares them. */
export function telemetryFrom(attested: {
  devSniperBps: number;
  top10Bps: number;
  criticalRiskFlags: number;
  safetyScore: number;
  macroLiq1hUsd: string;
  poolLiquidityUsd: string;
}): PreflightTelemetry {
  return {
    devSniperBps: attested.devSniperBps,
    top10Bps: attested.top10Bps,
    flags: attested.criticalRiskFlags,
    safetyScore: attested.safetyScore,
    macroLiq1hUsd: BigInt(attested.macroLiq1hUsd),
    poolLiquidityUsd: BigInt(attested.poolLiquidityUsd),
  };
}
