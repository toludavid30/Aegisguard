import { MCP_TOOL_ALLOWLIST } from "@/lib/mcp/allowlist";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";

/** Copy and facts for the landing page (design.md §6). Anything numeric here is a real measurement or a fixed fact. */

export const MODULES = [
  {
    id: "cohortpulse",
    eyebrow: "Micro token X-Ray · Module 01",
    title: "CohortPulse",
    body: "Real-time DEX holder cohorts (dev, sniper, whale, smart money), contract risk scans and a live holder stream.",
    tags: ["DEX holders", "Go+ security", "Live stream"],
    accent: "jade",
  },
  {
    id: "cascadeguard",
    eyebrow: "Macro liquidation shield · Module 02",
    title: "CascadeGuard",
    body: "Reads global CEX derivatives liquidations (1h, 4h, 24h) against Base pool depth to halt swaps during cascade regimes.",
    tags: ["v5 liquidations", "Shock simulator", "Slippage cliff"],
    accent: "pink",
  },
  {
    id: "agentguard",
    eyebrow: "MCP agents and onchain budgets · Module 03",
    title: "AgentGuard",
    body: "Agents read CoinMarketCap through an authenticated MCP server and a fixed tool allowlist, while AgentBudgetGuard enforces hard spend caps onchain.",
    tags: ["MCP Server", "Tool Allowlist", "Budget Caps"],
    accent: "jade",
  },
  {
    id: "vault",
    eyebrow: "Solidity firewall · Module 04",
    title: "AegisGuardVault",
    body: "A non-custodial Base vault that verifies 60-second EIP-712 attestations onchain and reverts threshold breaches with typed custom errors.",
    tags: ["CMCRiskVerifier", "Custom reverts", "Non-custodial"],
    accent: "pink",
  },
] as const;

export const FLOWS = [
  { n: "01", title: "Configure onchain circuit breakers", body: "Set persistent max dev and sniper share, Go+ block flags and macro liquidation halts in AegisGuardVault." },
  { n: "02", title: "Stream and attest live CMC telemetry", body: "The relayer reads CoinMarketCap data and signs a 60-second EIP-712 RiskAttestation." },
  { n: "03", title: "Cryptographic pre-trade verification", body: "CMCRiskVerifier checks the signature, nonce and freshness before a single wei reaches the DEX router." },
  { n: "04", title: "Autonomous MCP agent guardrails", body: "Agents audit a token through allowlisted CoinMarketCap MCP tools and trade strictly inside their AgentBudgetGuard session limits." },
] as const;

/**
 * Benchmarks. The first and last are measurements from this repository, not marketing numbers; each carries its source.
 * The count-up panel renders `value` and the caption, never a rounder number than what was measured.
 */
export const BENCHMARKS = [
  { id: "latency", value: 0.7, decimals: 1, prefix: "", suffix: "s", tone: "jade", label: "P95 EIP-712 attestation latency, measured (target 1.2s)", source: "bun run integration, 20 runs, 2026-11-29: p95 703 ms" },
  { id: "layers", value: 4, decimals: 0, prefix: "", suffix: "", tone: "pink", label: "Chained CoinMarketCap data layers", source: "holders, security, pools, liquidations" },
  { id: "mcp", value: MCP_TOOL_ALLOWLIST.length, decimals: 0, prefix: "", suffix: "", tone: "jade", label: "Allowlisted read-only MCP tools the agent may call", source: "tools/list returned 23 tools on 2026-12-01; AegisGuard allows these" },
  { id: "coverage", value: 100, decimals: 0, prefix: "", suffix: "%", tone: "pink", label: "Line and branch coverage of the vault, verifier and agent guard", source: "forge coverage on the contracts" },
] as const;

export const INTEGRATIONS = ["CMC Pro v5", "Base chain", "MCP protocol", "Go+ security", "EIP-712", "Foundry", "MCP server", "Aerodrome"] as const;

/** The honest, labelled heading for placeholder telemetry (rules: never present sample data as live). */
export const ILLUSTRATIVE_LABEL = "Illustrative blueprint, not live data";

export const GITHUB_URL = process.env.NEXT_PUBLIC_GITHUB_URL?.startsWith("https://") ? process.env.NEXT_PUBLIC_GITHUB_URL : undefined;
export const BASESCAN_VAULT_URL = `https://sepolia.basescan.org/address/${baseSepoliaAddresses.AegisGuardVault}`;

export const ENDPOINT_MATRIX = [
  { path: "/v1/dex/holders/list", use: "Top holders and cohort tags (all, dev, sniper)", ttl: "20s" },
  { path: "/v1/dex/security/detail", use: "Contract and trade risk checks", ttl: "60s" },
  { path: "/v1/dex/token/pools", use: "Pool depth in USD per exchange", ttl: "20s" },
  { path: "/v4/dex/pairs/quotes/latest", use: "Pool price, liquidity and volume", ttl: "15s" },
  { path: "/v5/derivatives/liquidations/quotes/latest", use: "Global 1h, 4h and 24h CEX liquidations", ttl: "15s" },
  { path: "/v5/derivatives/liquidations/cryptocurrency/list/latest", use: "Per-asset liquidations (BTC, ETH, SOL)", ttl: "15s" },
  { path: "CMC MCP server, tools/call", use: "Agent audit: quotes, global and derivatives metrics, on-chain holders (server-side, allowlisted)", ttl: "30s" },
] as const;
