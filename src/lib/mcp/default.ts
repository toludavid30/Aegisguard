import "server-only";
import { getCmcBudget } from "@/lib/cmc/budget";
import { currentBudgetClass } from "@/lib/cmc/budget-context";
import { getServerEnv } from "@/lib/env";
import { McpClient } from "./client";

/**
 * Credits the MCP server is estimated to cost per tools/call. It reports none, so this is a measured factor
 * (scripts/probe-limits.ts, compared with /v1/key/info before and after: 5 calls cost 5 credits on 2026-12-02); see memory.md.
 */
export const MCP_CREDITS_PER_CALL = 1;

let shared: McpClient | undefined;

/**
 * One client per process, so its 30 second cache and its handshake are shared by every request. Every request it
 * makes, initialize and tools/list included, goes through the shared CoinMarketCap budget as class `agent`.
 */
export function getMcpClient(): McpClient {
  shared ??= new McpClient({
    apiKey: getServerEnv().CMC_PRO_API_KEY,
    beforeRequest: (endpoint) => getCmcBudget().acquire("agent", endpoint),
    onRateLimited: (info) => getCmcBudget().onRateLimited({ ...info, class: currentBudgetClass() === "critical" ? "agent" : currentBudgetClass() }),
    onToolCall: () => void getCmcBudget().recordCredits(MCP_CREDITS_PER_CALL),
  });
  return shared;
}
