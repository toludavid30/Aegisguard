import { DEFAULT_POLICY, type PolicyInput } from "@/lib/contracts/calls";
import { fmtBps, fmtUsd, fmtUsdCompact } from "@/lib/format";

/** Slider-friendly policy values. USD amounts are whole dollars; USDC base units appear only in `PolicyInput`. */
export interface PolicyForm {
  maxDevSniperBps: number;
  maxTop10Bps: number;
  blockCriticalGoPlus: boolean;
  minSafetyScore: number;
  maxMacroLiq1hUsd: number;
  minPoolLiquidityUsd: number;
  maxSingleSwapUsdc: number;
}

type NumericField = Exclude<keyof PolicyForm, "blockCriticalGoPlus">;

export interface FieldSpec {
  key: NumericField;
  label: string;
  hint: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}

// The bounds mirror the contract: basis points up to 10,000 and a score up to 100 (AegisGuardVault.InvalidPolicy).
export const POLICY_FIELDS: readonly FieldSpec[] = [
  { key: "maxDevSniperBps", label: "Max dev + sniper share", hint: "Block when dev and sniper wallets hold more than this.", min: 0, max: 10_000, step: 50, format: fmtBps },
  { key: "maxTop10Bps", label: "Max top-10 concentration", hint: "Block when the ten largest non-contract holders hold more.", min: 0, max: 10_000, step: 50, format: fmtBps },
  { key: "minSafetyScore", label: "Min safety score", hint: "Block when the composite score is below this.", min: 0, max: 100, step: 1, format: (v) => `${v} / 100` },
  { key: "maxMacroLiq1hUsd", label: "Macro halt threshold", hint: "Block when one-hour CEX liquidations reach this.", min: 0, max: 500_000_000, step: 5_000_000, format: fmtUsdCompact },
  { key: "minPoolLiquidityUsd", label: "Min pool liquidity", hint: "Block when the target pool is shallower than this.", min: 0, max: 5_000_000, step: 10_000, format: fmtUsd },
  { key: "maxSingleSwapUsdc", label: "Max single swap", hint: "Largest USDC amount one swap may spend.", min: 0, max: 100_000, step: 50, format: (v) => `${fmtUsd(v)} USDC` },
];

const USDC_UNIT = 1_000_000n;

export function toForm(policy: PolicyInput): PolicyForm {
  return {
    maxDevSniperBps: policy.maxDevSniperBps,
    maxTop10Bps: policy.maxTop10Bps,
    blockCriticalGoPlus: policy.blockCriticalGoPlus,
    minSafetyScore: policy.minSafetyScore,
    maxMacroLiq1hUsd: Number(policy.maxMacroLiq1hUsd),
    minPoolLiquidityUsd: Number(policy.minPoolLiquidityUsd),
    maxSingleSwapUsdc: Number(policy.maxSingleSwapUsd / USDC_UNIT),
  };
}

function clamp(value: number, spec: FieldSpec): number {
  if (!Number.isFinite(value)) return spec.min;
  return Math.min(spec.max, Math.max(spec.min, Math.round(value)));
}

/** Clamps every field to its contract bound and converts to the exact bigint call arguments. */
export function toPolicyInput(form: PolicyForm): PolicyInput {
  const value = (key: NumericField): number => {
    const spec = POLICY_FIELDS.find((field) => field.key === key) as FieldSpec;
    return clamp(form[key], spec);
  };
  return {
    maxDevSniperBps: value("maxDevSniperBps"),
    maxTop10Bps: value("maxTop10Bps"),
    blockCriticalGoPlus: form.blockCriticalGoPlus,
    minSafetyScore: value("minSafetyScore"),
    maxMacroLiq1hUsd: BigInt(value("maxMacroLiq1hUsd")),
    minPoolLiquidityUsd: BigInt(value("minPoolLiquidityUsd")),
    maxSingleSwapUsd: BigInt(value("maxSingleSwapUsdc")) * USDC_UNIT,
  };
}

export function isDirty(form: PolicyForm, onchain: PolicyInput | undefined): boolean {
  if (!onchain) return true;
  const a = toPolicyInput(form);
  return (
    a.maxDevSniperBps !== onchain.maxDevSniperBps ||
    a.maxTop10Bps !== onchain.maxTop10Bps ||
    a.blockCriticalGoPlus !== onchain.blockCriticalGoPlus ||
    a.minSafetyScore !== onchain.minSafetyScore ||
    a.maxMacroLiq1hUsd !== onchain.maxMacroLiq1hUsd ||
    a.minPoolLiquidityUsd !== onchain.minPoolLiquidityUsd ||
    a.maxSingleSwapUsd !== onchain.maxSingleSwapUsd
  );
}

export const DEFAULT_FORM: PolicyForm = toForm(DEFAULT_POLICY);
