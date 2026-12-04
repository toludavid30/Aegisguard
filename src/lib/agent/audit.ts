import "server-only";
import type { Address } from "viem";
import type { McpCallResult, McpHandshake } from "@/lib/mcp/client";
import type { McpToolName } from "@/lib/mcp/allowlist";
import { parseHumanNumber } from "@/lib/mcp/parse";
import type { ToolResult } from "@/lib/mcp/tools";
import { isApiError } from "@/lib/errors";
import type { InspectorTrace } from "@/lib/inspector/trace";
import type { RegistryToken } from "@/lib/registry/tokens";
import type { AssembledRisk } from "@/lib/risk/assemble";
import { FLAG_MASKS } from "@/lib/risk/flags";

/**
 * "Run AI Agent Audit & Trade". A fixed, auditable pipeline, not a language model: every decision below is a rule in
 * this file, with its threshold written out. MCP data is advisory and untrusted: it is schema-checked, size-capped and
 * never interpolated into anything. It is never part of the signed attestation; the swap still needs the REST-based
 * EIP-712 attestation and passes through AgentBudgetGuard and the vault. If an LLM is ever added it may only propose a
 * token or an amount, and its output goes through these same rules.
 */
export interface AgentPolicy {
  minSafetyScore: number;
  maxDevSniperBps: number;
  maxTop10Bps: number;
  minPoolLiquidityUsd: number;
  /** Per-swap ceiling for the agent in whole USDC. */
  maxSwapUsdc: number;
}

/** Mirrors the vault's default demo policy so the agent refuses what the vault would revert. */
export const DEFAULT_AGENT_POLICY: AgentPolicy = {
  minSafetyScore: 60,
  maxDevSniperBps: 1_500,
  maxTop10Bps: 4_500,
  minPoolLiquidityUsd: 50_000,
  maxSwapUsdc: 1_000,
};

/** Thresholds for the MCP market-intelligence rules. A breach refuses the trade; missing data halts the pipeline. */
export const MCP_RULES = {
  quoteMaxAgeMinutes: 30,
  maxAbs24hChangePct: 25,
  minVolume24hUsd: 100_000,
  blockFearGreedAtOrBelow: 10,
  blockMarketCap24hDropPct: 8,
  blockBtcLiquidations1hUsd: 50_000_000,
  blockBtcLiquidations24hUsd: 500_000_000,
  blockAbsFundingRate: 0.1,
  maxWhaleSharePct: 60,
} as const;

export type AgentStepKind = "resolve" | "quotes" | "macro" | "onchain" | "risk" | "decide" | "attest" | "swap";
export type AgentDecision = "TRADE" | "BLOCK" | "HALT";
export type AgentGoal = "audit_only" | "audit_and_trade";

export interface AgentStep {
  kind: AgentStepKind;
  /** MCP tool(s) behind this step, or empty for a step that is not an MCP call. */
  tools: McpToolName[];
  title: string;
  ok: boolean;
  /** The step ran but its data was unavailable and the rules allow carrying on (only the optional on-chain step). */
  skipped?: boolean;
  /** Set on steps the browser performs after approval (attestation and the swap itself). */
  pending?: boolean;
  /** Why the agent did or concluded this, in one plain sentence made only of this file's own words and numbers. */
  reasoning: string;
  latencyMs: number;
  cacheHit: boolean;
  evidence?: unknown;
}

/** The slice of the REST risk result the rules read (attested integers, never floats). */
export interface AgentRiskView {
  safetyScore: number;
  flags: number;
  devSniperBps: number;
  top10Bps: number;
  poolLiquidityUsd: number;
  regime: "NORMAL" | "ELEVATED" | "CASCADE_HALT";
  failClosed: boolean;
  reasons: string[];
  deepestPoolAddress: string | undefined;
}

export function riskViewFrom(risk: AssembledRisk): AgentRiskView {
  return {
    safetyScore: risk.metrics.safetyScore,
    flags: risk.metrics.criticalRiskFlags,
    devSniperBps: risk.metrics.devSniperBps,
    top10Bps: risk.metrics.top10Bps,
    poolLiquidityUsd: Number(risk.metrics.poolLiquidityUsd),
    regime: risk.regime,
    failClosed: risk.failClosed,
    reasons: risk.reasons,
    deepestPoolAddress: risk.deepestPoolAddress,
  };
}

/** The rules over the REST risk read (the same data the attestation is built from). */
export function evaluateRiskRules(risk: AgentRiskView, policy: AgentPolicy): string[] {
  const reasons: string[] = [];
  if (risk.failClosed) reasons.push(`Risk data failed closed: ${risk.reasons.join("; ") || "incomplete data"}`);
  if ((risk.flags & FLAG_MASKS.CRITICAL) !== 0) reasons.push("A critical contract risk flag is set");
  if (risk.safetyScore < policy.minSafetyScore) reasons.push(`Safety score ${risk.safetyScore} is below ${policy.minSafetyScore}`);
  if (risk.regime === "CASCADE_HALT") reasons.push("Global liquidations are in CASCADE_HALT");
  if (risk.devSniperBps > policy.maxDevSniperBps) reasons.push("Dev and sniper holdings are above the limit");
  if (risk.top10Bps > policy.maxTop10Bps) reasons.push("Top-10 concentration is above the limit");
  if (risk.poolLiquidityUsd < policy.minPoolLiquidityUsd) reasons.push("Pool liquidity is below the minimum");
  return reasons;
}

export interface QuoteView {
  price: number;
  change24hPct: number | null;
  volume24hUsd: number | null;
  updatedAt: string;
}
export interface MacroView {
  fearGreedIndex: number;
  marketCap24hChangePct: number;
  btcLiquidations1hUsd: number;
  btcLiquidations24hUsd: number;
  fundingRate: number;
}

const finite = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n);

/** Rules over the MCP quote. Returns refusal reasons, or null when the quote is stale (missing data, so the caller halts). */
export function evaluateQuote(quote: QuoteView, nowMs: number): { reasons: string[]; stale: boolean } {
  const updated = Date.parse(quote.updatedAt);
  const stale = !Number.isFinite(updated) || nowMs - updated > MCP_RULES.quoteMaxAgeMinutes * 60_000 || updated - nowMs > 5 * 60_000;
  const reasons: string[] = [];
  if (finite(quote.change24hPct) && Math.abs(quote.change24hPct) > MCP_RULES.maxAbs24hChangePct) reasons.push(`The 24h price move of ${quote.change24hPct.toFixed(1)}% is beyond ${MCP_RULES.maxAbs24hChangePct}%`);
  if (finite(quote.volume24hUsd) && quote.volume24hUsd < MCP_RULES.minVolume24hUsd) reasons.push(`24h volume is below $${MCP_RULES.minVolume24hUsd.toLocaleString("en-US")}`);
  return { reasons, stale };
}

export function evaluateMacro(macro: MacroView): string[] {
  const reasons: string[] = [];
  if (macro.fearGreedIndex <= MCP_RULES.blockFearGreedAtOrBelow) reasons.push(`Fear and Greed is ${macro.fearGreedIndex}, at or below ${MCP_RULES.blockFearGreedAtOrBelow}`);
  if (macro.marketCap24hChangePct <= -MCP_RULES.blockMarketCap24hDropPct) reasons.push(`Total market cap fell ${Math.abs(macro.marketCap24hChangePct).toFixed(1)}% in 24h`);
  if (macro.btcLiquidations1hUsd >= MCP_RULES.blockBtcLiquidations1hUsd) reasons.push("BTC liquidations in the last hour are at or above $50M");
  if (macro.btcLiquidations24hUsd >= MCP_RULES.blockBtcLiquidations24hUsd) reasons.push("BTC liquidations in 24h are at or above $500M");
  if (Math.abs(macro.fundingRate) > MCP_RULES.blockAbsFundingRate) reasons.push(`The blended funding rate ${macro.fundingRate} is beyond ${MCP_RULES.blockAbsFundingRate}`);
  return reasons;
}

/** The slice of the MCP client the pipeline uses, so tests can supply the recorded server. */
export interface McpPort {
  open(): Promise<McpHandshake>;
  callTool<T extends McpToolName>(name: T, args: Record<string, string>): Promise<McpCallResult<ToolResult<T>>>;
  close(): Promise<void>;
}

export interface AgentDeps {
  mcp: McpPort;
  /** Key-based REST risk read: the same assembly the EIP-712 attestation is built from. */
  risk(token: RegistryToken): Promise<AgentRiskView>;
  now(): number;
}

export interface CallLedger {
  /** Requests that really went to the MCP server for tool calls. */
  mcpCalls: number;
  /** Tool calls answered from the 30 second cache (requests saved). */
  cacheHits: number;
  /** Handshake traces (initialize and tools/list), reused from an earlier audit when the server is stateless. */
  handshakeReused: boolean;
}

export interface AgentReport {
  token: { symbol: string; mainnetAddress: Address; sepoliaAddress: Address };
  goal: AgentGoal;
  decision: AgentDecision;
  reasons: string[];
  steps: AgentStep[];
  ledger: CallLedger;
  handshake: Pick<McpHandshake, "protocolVersion" | "toolCount" | "allowedToolsPresent" | "reused"> & { sessionId: string | null };
  swap: { amountUsdc: number; status: "needs-wallet" | "skipped" };
  /** Every MCP trace in order: handshake, then each tool call. */
  traces: InspectorTrace[];
}

const hostile = (value: string) => value.slice(0, 120);

/** A used-up call budget is not missing data: it surfaces as HTTP 429 or 503 (RATE_BUDGET) so the caller can retry later. */
function rethrowBudget(error: unknown): void {
  if (isApiError(error) && (error.code === "RATE_LIMITED" || error.code === "RATE_BUDGET")) throw error;
}

export async function runAgentAudit(token: RegistryToken, amountUsdc: number, goal: AgentGoal, deps: AgentDeps, policy: AgentPolicy = DEFAULT_AGENT_POLICY): Promise<AgentReport> {
  const steps: AgentStep[] = [];
  const traces: InspectorTrace[] = [];
  const reasons: string[] = [];
  const ledger: CallLedger = { mcpCalls: 0, cacheHits: 0, handshakeReused: false };
  let handshake: McpHandshake | null = null;

  const record = (call: McpCallResult<unknown>): void => {
    traces.push(call.trace);
    if (call.cacheHit) ledger.cacheHits += 1;
    else ledger.mcpCalls += 1;
  };
  const finish = (decision: AgentDecision, swapStatus: "needs-wallet" | "skipped", amount = 0): AgentReport => ({
    token: { symbol: token.symbol, mainnetAddress: token.mainnetAddress, sepoliaAddress: token.sepoliaAddress },
    goal,
    decision,
    reasons,
    steps,
    ledger,
    handshake: { protocolVersion: handshake?.protocolVersion ?? "", toolCount: handshake?.toolCount ?? 0, allowedToolsPresent: handshake?.allowedToolsPresent ?? [], reused: handshake?.reused ?? false, sessionId: handshake?.sessionId ? `${handshake.sessionId.slice(0, 6)}...` : null },
    swap: { amountUsdc: amount, status: swapStatus },
    traces,
  });
  /** Missing or untrustworthy data: stop here, attempt nothing. */
  const halt = (step: AgentStep, reason: string): AgentReport => {
    steps.push(step);
    reasons.push(reason);
    return finish("HALT", "skipped");
  };
  const failedStep = (kind: AgentStepKind, tools: McpToolName[], title: string, error: unknown): AgentStep => ({
    kind, tools, title, ok: false, latencyMs: 0, cacheHit: false,
    reasoning: isApiError(error) ? `${error.message}. The agent stops here and does not trade.` : "The call failed. The agent stops here and does not trade.",
  });

  try {
    handshake = await deps.mcp.open();
    ledger.handshakeReused = handshake.reused;
    traces.push(...handshake.traces);
  } catch (error) {
    rethrowBudget(error);
    return halt(failedStep("resolve", [], "Connect to the MCP server", error), "Could not open the MCP connection");
  }

  // 1. Resolve the token to CoinMarketCap's numeric id.
  let id: string;
  try {
    const search = await deps.mcp.callTool("search_cryptos", { query: token.symbol, limit: "3" });
    record(search);
    const matches = search.data.filter((row) => row.symbol.toLowerCase() === token.symbol.toLowerCase()).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
    const best = matches[0];
    if (!best) {
      return halt({ kind: "resolve", tools: ["search_cryptos"], title: "Resolve the token", ok: false, latencyMs: search.trace.latencyMs, cacheHit: search.cacheHit, reasoning: `CoinMarketCap's catalog has no asset with the symbol ${token.symbol}, so the agent has no market data to judge and stops.` }, `${token.symbol} is not in CoinMarketCap's cryptocurrency catalog`);
    }
    id = String(best.id);
    steps.push({ kind: "resolve", tools: ["search_cryptos"], title: "Resolve the token", ok: true, latencyMs: search.trace.latencyMs, cacheHit: search.cacheHit, reasoning: `${token.symbol} is CoinMarketCap id ${best.id}${matches.length > 1 ? ` (the highest-ranked of ${matches.length} matches)` : ""}.`, evidence: { id: best.id, rank: best.rank ?? null, matches: matches.length } });
  } catch (error) {
    rethrowBudget(error);
    return halt(failedStep("resolve", ["search_cryptos"], "Resolve the token", error), "Token lookup failed");
  }

  // 2. Quotes.
  try {
    const quotes = await deps.mcp.callTool("get_crypto_quotes_latest", { id });
    record(quotes);
    const row = quotes.data.find((q) => String(q.id) === id);
    if (!row || !(row.price > 0)) {
      return halt({ kind: "quotes", tools: ["get_crypto_quotes_latest"], title: "Quote the token", ok: false, latencyMs: quotes.trace.latencyMs, cacheHit: quotes.cacheHit, reasoning: "The quote reply had no valid price for this asset, so the agent stops." }, "No valid quote for the token");
    }
    const view: QuoteView = { price: row.price, change24hPct: row.percent_change_24h ?? null, volume24hUsd: row.volume_24h ?? null, updatedAt: row.last_updated_time };
    const verdict = evaluateQuote(view, deps.now());
    if (verdict.stale) {
      return halt({ kind: "quotes", tools: ["get_crypto_quotes_latest"], title: "Quote the token", ok: false, latencyMs: quotes.trace.latencyMs, cacheHit: quotes.cacheHit, reasoning: `The quote is older than ${MCP_RULES.quoteMaxAgeMinutes} minutes or has no valid time, so the agent will not trust it.`, evidence: { updatedAt: row.last_updated_time } }, "The quote is stale");
    }
    reasons.push(...verdict.reasons);
    steps.push({ kind: "quotes", tools: ["get_crypto_quotes_latest"], title: "Quote the token", ok: verdict.reasons.length === 0, latencyMs: quotes.trace.latencyMs, cacheHit: quotes.cacheHit, reasoning: verdict.reasons.length === 0 ? `Price $${view.price.toFixed(2)}, 24h move ${view.change24hPct?.toFixed(1) ?? "n/a"}%, within the limits.` : `${verdict.reasons[0]}.`, evidence: { price: view.price, change24hPct: view.change24hPct, volume24hUsd: view.volume24hUsd } });
  } catch (error) {
    rethrowBudget(error);
    return halt(failedStep("quotes", ["get_crypto_quotes_latest"], "Quote the token", error), "Quote lookup failed");
  }

  // 3. Macro: global metrics and derivatives, in parallel (the client keeps at most two in flight).
  try {
    const [global, derivatives] = await Promise.all([deps.mcp.callTool("get_global_metrics_latest", {}), deps.mcp.callTool("get_global_crypto_derivatives_metrics", {})]);
    record(global);
    record(derivatives);
    const macro: MacroView = {
      fearGreedIndex: global.data.sentiment.fear_greed.current.index,
      marketCap24hChangePct: parseHumanNumber(global.data.market_size.total_crypto_market_cap_usd.percent_change["24h"]),
      btcLiquidations1hUsd: parseHumanNumber(derivatives.data.btc_liquidations.total_usd_1h.total),
      btcLiquidations24hUsd: parseHumanNumber(derivatives.data.btc_liquidations.total_usd_24h.total),
      fundingRate: parseHumanNumber(derivatives.data.fundingRate.current),
    };
    const unreadable = Object.entries(macro).filter(([, value]) => !Number.isFinite(value)).map(([key]) => key);
    const latencyMs = Math.max(global.trace.latencyMs, derivatives.trace.latencyMs);
    const cacheHit = global.cacheHit && derivatives.cacheHit;
    if (unreadable.length > 0) {
      return halt({ kind: "macro", tools: ["get_global_metrics_latest", "get_global_crypto_derivatives_metrics"], title: "Read the market", ok: false, latencyMs, cacheHit, reasoning: `A macro figure could not be read (${hostile(unreadable.join(", "))}), so the agent stops.` }, "Macro data was unreadable");
    }
    const macroReasons = evaluateMacro(macro);
    reasons.push(...macroReasons);
    steps.push({ kind: "macro", tools: ["get_global_metrics_latest", "get_global_crypto_derivatives_metrics"], title: "Read the market", ok: macroReasons.length === 0, latencyMs, cacheHit, reasoning: macroReasons.length === 0 ? `Fear and Greed ${macro.fearGreedIndex}, BTC liquidations $${Math.round(macro.btcLiquidations1hUsd).toLocaleString("en-US")} in 1h: no macro rule is breached.` : `${macroReasons[0]}.`, evidence: macro });
  } catch (error) {
    rethrowBudget(error);
    return halt(failedStep("macro", ["get_global_metrics_latest", "get_global_crypto_derivatives_metrics"], "Read the market", error), "Market data lookup failed");
  }

  // 4. On-chain holder metrics, if CoinMarketCap has them for this asset. A tool error means "no coverage" and is skipped;
  // a timeout, bad shape or server failure means the data cannot be trusted and halts.
  try {
    const onchain = await deps.mcp.callTool("get_crypto_metrics", { id });
    record(onchain);
    const whales = onchain.data.circulatingSupplyDistribution.whales.percentOfSupply;
    const breach = whales > MCP_RULES.maxWhaleSharePct;
    if (breach) reasons.push(`Whales hold ${whales.toFixed(1)}% of supply, above ${MCP_RULES.maxWhaleSharePct}%`);
    steps.push({ kind: "onchain", tools: ["get_crypto_metrics"], title: "Check holder distribution", ok: !breach, latencyMs: onchain.trace.latencyMs, cacheHit: onchain.cacheHit, reasoning: breach ? `Whales hold ${whales.toFixed(1)}% of supply, above the ${MCP_RULES.maxWhaleSharePct}% limit.` : `Whales hold ${whales.toFixed(1)}% of supply, within the ${MCP_RULES.maxWhaleSharePct}% limit.`, evidence: { whalesPercentOfSupply: whales } });
  } catch (error) {
    rethrowBudget(error);
    if (isApiError(error) && error.code === "UPSTREAM_4XX") {
      steps.push({ kind: "onchain", tools: ["get_crypto_metrics"], title: "Check holder distribution", ok: true, skipped: true, latencyMs: 0, cacheHit: false, reasoning: "CoinMarketCap has no holder metrics for this asset, so this optional check is skipped and the other rules decide." });
    } else {
      return halt(failedStep("onchain", ["get_crypto_metrics"], "Check holder distribution", error), "Holder metrics lookup failed");
    }
  }

  // 5. The REST risk read behind the attestation, and the final decision.
  let risk: AgentRiskView;
  try {
    risk = await deps.risk(token);
  } catch (error) {
    rethrowBudget(error);
    return halt(failedStep("risk", [], "Verify onchain risk", error), "The REST risk read failed");
  }
  const riskReasons = evaluateRiskRules(risk, policy);
  reasons.push(...riskReasons);
  steps.push({ kind: "risk", tools: [], title: "Verify onchain risk", ok: riskReasons.length === 0, latencyMs: 0, cacheHit: false, reasoning: `Safety score ${risk.safetyScore}, regime ${risk.regime}, flags 0x${risk.flags.toString(16)}.`, evidence: risk });

  const amount = Math.min(amountUsdc, policy.maxSwapUsdc);
  const approved = reasons.length === 0;
  steps.push({ kind: "decide", tools: [], title: "Decide", ok: approved, latencyMs: 0, cacheHit: false, reasoning: approved ? `Every rule passed${goal === "audit_and_trade" ? `; the agent may swap up to ${amount} USDC.` : "; the audit is complete."}` : `Refusing to trade: ${reasons[0]}.`, evidence: { rules: reasons } });
  if (!approved) return finish("BLOCK", "skipped");
  if (goal === "audit_only") return finish("TRADE", "skipped", amount);

  steps.push({ kind: "attest", tools: [], title: "Request attestation", ok: true, pending: true, latencyMs: 0, cacheHit: false, reasoning: "Approved. The agent wallet requests a fresh signed attestation from /api/attest; MCP numbers are never part of it." });
  steps.push({ kind: "swap", tools: [], title: "Call executeAgentSwap", ok: true, pending: true, latencyMs: 0, cacheHit: false, reasoning: "AgentBudgetGuard and the vault enforce the grant and your policy onchain when the agent sends the swap." });
  return finish("TRADE", "needs-wallet", amount);
}
