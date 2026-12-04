import { decodeErrorResult, type Abi, type Hex } from "viem";
import { formatUsdc } from "@/onchain-money";
import { FLAGS } from "@/lib/risk/flags";
import { aegisGuardVaultAbi, agentBudgetGuardAbi, cmcRiskVerifierAbi, mockErc20Abi, mockSwapRouterAbi } from "./abis";

/** Every contract the app talks to, merged so any revert selector can be decoded (rules.md §6.3). */
export const MERGED_ABI = [
  ...aegisGuardVaultAbi,
  ...agentBudgetGuardAbi,
  ...cmcRiskVerifierAbi,
  ...mockSwapRouterAbi,
  ...mockErc20Abi,
] as const satisfies Abi;

export interface DecodeContext {
  /** Decimals of the token an amount in the error refers to. Defaults to 6 (USDC, the vault's input token). */
  decimals?: number;
  symbol?: string;
}

export interface DecodedContractError {
  /** Solidity error name, or `null` when nothing could be decoded. */
  name: string | null;
  args: readonly unknown[];
  message: string;
  kind: "custom" | "standard" | "panic" | "unknown";
}

const FLAG_LABELS: Record<keyof typeof FLAGS, string> = {
  HONEYPOT: "honeypot",
  MINTABLE: "mintable supply",
  SELL_TAX: "high sell tax",
  HIDDEN_OWNER: "hidden owner powers",
  PROXY_UPGRADEABLE: "upgradeable proxy",
  HIGH_BUY_TAX: "high buy tax",
  RESERVED: "reserved flag",
  DATA_UNAVAILABLE: "no security data",
};

export function bpsToPercent(bps: bigint | number): string {
  return `${(Number(bps) / 100).toFixed(1)}%`;
}

function withCommas(value: string): string {
  const [whole = "0", fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

export function usdWhole(value: bigint): string {
  return `$${withCommas(value.toString())}`;
}

function tokenAmount(value: bigint, ctx: DecodeContext): string {
  const decimals = ctx.decimals ?? 6;
  const text = decimals === 6 ? formatUsdc(value) : (Number(value) / 10 ** decimals).toString();
  const [whole = "0", fraction = ""] = text.split(".");
  return `${withCommas(`${whole}.${fraction.padEnd(2, "0")}`)} ${ctx.symbol ?? "USDC"}`;
}

export function flagNames(flags: number): string[] {
  return (Object.keys(FLAGS) as Array<keyof typeof FLAGS>)
    .filter((key) => (flags & FLAGS[key]) !== 0)
    .map((key) => FLAG_LABELS[key]);
}

const short = (address: unknown) => (typeof address === "string" ? `${address.slice(0, 6)}...${address.slice(-4)}` : String(address));

type Handler = (args: readonly unknown[], ctx: DecodeContext) => string;
const big = (value: unknown): bigint => (typeof value === "bigint" ? value : BigInt(String(value)));

const BLOCKED = "Blocked by AegisGuardVault:";

const HANDLERS: Record<string, Handler> = {
  // AegisGuardVault: policy and risk
  DevSniperThresholdBreached: ([a, m]) => `${BLOCKED} Dev+Sniper ${bpsToPercent(big(a))} exceeds your ${bpsToPercent(big(m))} cap`,
  Top10ConcentrationExceeded: ([a, m]) => `${BLOCKED} Top-10 holders own ${bpsToPercent(big(a))}, above your ${bpsToPercent(big(m))} cap`,
  GoPlusRiskBlocked: ([f]) => {
    const flags = Number(f);
    const names = flagNames(flags);
    return `${BLOCKED} Go+ security flags 0x${flags.toString(16).padStart(2, "0")} (${names.join(", ") || "none"})`;
  },
  SafetyScoreTooLow: ([a, m]) => `${BLOCKED} safety score ${String(a)} is below your minimum of ${String(m)}`,
  MacroCascadeHaltActive: ([a, m]) =>
    `${BLOCKED} global 1h liquidations of ${usdWhole(big(a))} are at or above your ${usdWhole(big(m))} halt threshold`,
  PoolLiquidityTooThin: ([a, m]) => `${BLOCKED} pool liquidity ${usdWhole(big(a))} is below your ${usdWhole(big(m))} minimum`,
  SwapAmountExceedsCap: ([a, m], ctx) => `${BLOCKED} swap of ${tokenAmount(big(a), ctx)} exceeds your ${tokenAmount(big(m), ctx)} per-swap cap`,
  InputTokenNotAllowed: ([t]) => `${BLOCKED} ${short(t)} is not an allowed input token`,
  AttestationBindingMismatch: () => `${BLOCKED} the attestation was issued for a different wallet or token`,
  SlippageTooHigh: ([o, m]) => `${BLOCKED} the router returned ${String(o)} units, below your minimum of ${String(m)}`,
  DeadlineExpired: ([d, t]) => `The swap deadline passed ${Number(big(t) - big(d))} seconds ago`,
  InvalidSwapPair: () => `${BLOCKED} input and output token must differ`,
  RouterNotSet: () => `${BLOCKED} no swap router is configured`,
  NotTrustedAgentGuard: () => `${BLOCKED} only the trusted agent guard can swap for another wallet`,
  InvalidPolicy: () => "Policy values are out of range (basis points up to 10,000, score up to 100)",
  InvalidInputTokenDecimals: ([d]) => `Input tokens must have 6 decimals, this one has ${String(d)}`,
  InsufficientBalance: ([a, r], ctx) => `Vault balance ${tokenAmount(big(a), ctx)} is below the requested ${tokenAmount(big(r), ctx)}`,
  ZeroAmount: () => "Amount must be greater than zero",
  ZeroAddress: () => "A required address was the zero address",
  // CMCRiskVerifier
  AttestationExpired: ([i, t]) => `Attestation expired: it was issued ${Number(big(t) - big(i))}s ago and is valid for 60s`,
  AttestationFromFuture: () => "Attestation is dated in the future; check your clock and request a fresh one",
  InvalidRelayerSignature: () => "Attestation signature does not match the trusted relayer",
  InvalidNonce: ([e, g]) => `Attestation nonce ${String(g)} is not the expected ${String(e)}; request a fresh one`,
  UnauthorizedConsumer: () => "Only the vault may consume attestations",
  // AgentBudgetGuard
  NoActiveGrant: () => "This agent has no active budget grant from the vault owner",
  GrantExpired: ([e, t]) => `The agent grant expired ${Number(big(t) - big(e))}s ago`,
  PerTxCapExceeded: ([r, m], ctx) => `Agent swap of ${tokenAmount(big(r), ctx)} exceeds its ${tokenAmount(big(m), ctx)} per-transaction cap`,
  BudgetExceeded: ([r, rem], ctx) => `Agent swap of ${tokenAmount(big(r), ctx)} exceeds its remaining budget of ${tokenAmount(big(rem), ctx)}`,
  TokenMismatch: ([e, g]) => `The agent grant is for ${short(e)}, not ${short(g)}`,
  InvalidGrantParams: () => "Grant needs a budget, a per-swap cap within it, and a duration of up to 30 days",
  // MockSwapRouter
  RateNotSet: () => "The router has no rate for this token pair",
  InsufficientOutput: ([o, m]) => `Router output ${String(o)} is below the minimum ${String(m)}`,
  InsufficientLiquidity: ([a, r]) => `Router liquidity ${String(a)} is below the ${String(r)} needed`,
  InvalidRate: () => "The router rate is invalid",
};

function fallback(name: string, args: readonly unknown[]): string {
  return `Contract reverted with ${name}(${args.map((a) => (typeof a === "bigint" ? a.toString() : String(a))).join(", ")})`;
}

/** Decodes raw revert bytes (or an already-decoded name and args) into a human string with actual versus limit. */
export function describeRevert(name: string, args: readonly unknown[], ctx: DecodeContext = {}): DecodedContractError {
  const handler = HANDLERS[name];
  return { name, args, message: handler ? handler(args, ctx) : fallback(name, args), kind: "custom" };
}

interface ViemishError {
  raw?: unknown;
  data?: unknown;
  cause?: unknown;
  shortMessage?: unknown;
}

function isHex(value: unknown): value is Hex {
  return typeof value === "string" && /^0x[0-9a-fA-F]*$/.test(value);
}

/** Finds revert data anywhere in a viem error chain. Returns hex or an already decoded `{errorName, args}`. */
function findRevert(error: unknown): { hex: Hex } | { name: string; args: readonly unknown[] } | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 10 && current && typeof current === "object"; depth += 1) {
    const e = current as ViemishError;
    if (isHex(e.raw) && e.raw.length >= 10) return { hex: e.raw };
    if (isHex(e.data) && e.data.length >= 10) return { hex: e.data };
    const decoded = e.data as { errorName?: unknown; args?: unknown } | undefined;
    if (decoded && typeof decoded === "object" && typeof decoded.errorName === "string") {
      return { name: decoded.errorName, args: Array.isArray(decoded.args) ? decoded.args : [] };
    }
    current = e.cause;
  }
  return undefined;
}

/**
 * Turns anything a failed contract call can throw (raw revert hex, a viem error, an Error) into one message.
 * Never returns raw bytes to the user; unknown reverts say so honestly.
 */
export function decodeContractError(input: unknown, ctx: DecodeContext = {}): DecodedContractError {
  const found = isHex(input) ? { hex: input } : findRevert(input);
  if (found && "name" in found) return describeRevert(found.name, found.args, ctx);
  if (found) {
    try {
      const decoded = decodeErrorResult({ abi: MERGED_ABI, data: found.hex });
      return describeRevert(decoded.errorName, (decoded.args ?? []) as readonly unknown[], ctx);
    } catch {
      return { name: null, args: [], message: `The contract reverted with an unrecognised error (${found.hex.slice(0, 10)})`, kind: "unknown" };
    }
  }
  const text = input instanceof Error ? ((input as ViemishError).shortMessage as string | undefined) ?? input.message : "";
  if (/user rejected|denied|rejected the request/i.test(text)) {
    return { name: null, args: [], message: "You rejected the request in your wallet", kind: "standard" };
  }
  return { name: null, args: [], message: text ? text.slice(0, 200) : "The transaction failed for an unknown reason", kind: "unknown" };
}
