/**
 * The only CoinMarketCap MCP tools the agent may call: read-only market and on-chain data. This list is the single source
 * of truth for the server client (which refuses anything else before the network) and for the copy that says how many
 * tools the agent uses. The server publishes more (23 on 2026-12-01, including generic skill runners); those are not
 * allowed. It holds no URL or secret, so it is safe to import from the browser bundle.
 */
export const MCP_TOOL_ALLOWLIST = [
  "search_cryptos",
  "get_crypto_quotes_latest",
  "get_global_metrics_latest",
  "get_global_crypto_derivatives_metrics",
  "get_crypto_metrics",
] as const;

export type McpToolName = (typeof MCP_TOOL_ALLOWLIST)[number];

export function isAllowedTool(name: unknown): name is McpToolName {
  return typeof name === "string" && (MCP_TOOL_ALLOWLIST as readonly string[]).includes(name);
}
