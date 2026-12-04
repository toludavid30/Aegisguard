import "server-only";
import { z } from "zod";
import { runAgentAudit, riskViewFrom, type AgentRiskView, type McpPort } from "@/lib/agent/audit";
import { runWithBudgetClass } from "@/lib/cmc/budget-context";
import { ApiError } from "@/lib/errors";
import type { InspectorTrace } from "@/lib/inspector/trace";
import { resolveToken, TOKEN_REGISTRY } from "@/lib/registry/tokens";
import { assembleRisk } from "@/lib/risk/assemble";
import { collectRiskInputs } from "./collect";
import type { ApiDeps } from "./deps";
import { clientIp, enforceLimits, errorResponse, jsonResponse, logLatency, readJsonBody } from "./http";
import { chainLabels } from "./views";

export const AGENT_BODY_MAX_BYTES = 1_024;
export const MAX_AGENT_USDC = 1_000;
/** Across every visitor: audits of any one IP are limited separately and configurably. */
export const AGENT_AUDIT_ROUTE_LIMIT = { limit: 120, windowSec: 3_600 } as const;
export const DEFAULT_AUDITS_PER_HOUR = 10;

export interface AgentAuditDeps {
  api: ApiDeps;
  /** Resolved lazily, so a rejected request never builds a client or reads the key. */
  mcp: () => McpPort;
  auditsPerHour?: () => number;
}

/** The client names a registry token and a goal. It never names a tool, a URL or a host. */
const bodySchema = z
  .object({
    token: z.string().trim().min(1).max(64),
    goal: z.enum(["audit_only", "audit_and_trade"]),
    amountUsdc: z.number().positive().max(MAX_AGENT_USDC),
  })
  .strict();

/**
 * POST /api/agent/audit. Runs the MCP-powered audit pipeline on the server and returns the agent's ordered reasoning,
 * a call ledger and the traces behind it. The swap itself is never made here: the browser holds the agent key and
 * signs it, so no key ever reaches the server.
 */
export async function handleAgentAudit(request: Request, deps: AgentAuditDeps): Promise<Response> {
  const started = performance.now();
  try {
    const ip = clientIp(request);
    const auditsPerHour = deps.auditsPerHour?.() ?? DEFAULT_AUDITS_PER_HOUR;
    const { remaining } = await enforceLimits(deps.api.rateLimit, "agent-audit", ip, { limit: auditsPerHour, windowSec: 3_600 }, AGENT_AUDIT_ROUTE_LIMIT);

    const parsed = bodySchema.safeParse(await readJsonBody(request, AGENT_BODY_MAX_BYTES));
    if (!parsed.success) throw new ApiError("VALIDATION", `Invalid request: ${parsed.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ")}`);
    const token = resolveToken(parsed.data.token);
    if (token.role !== "target") {
      const targets = TOKEN_REGISTRY.filter((t) => t.role === "target").map((t) => t.symbol).join(", ");
      throw new ApiError("VALIDATION", `${token.symbol} is a swap input, not a target. Try: ${targets}`);
    }

    const restTraces: InspectorTrace[] = [];
    const risk = async (): Promise<AgentRiskView> => {
      const collected = await collectRiskInputs(deps.api.cmc, token);
      restTraces.push(...collected.traces);
      return riskViewFrom(assembleRisk(collected.input));
    };

    const mcp = deps.mcp();
    let report;
    try {
      // Everything this audit asks CoinMarketCap for, MCP and the REST read behind it, is charged to the agent share.
      report = await runWithBudgetClass("agent", () => runAgentAudit(token, parsed.data.amountUsdc, parsed.data.goal, { mcp, risk, now: deps.api.now }));
    } finally {
      await mcp.close();
    }
    const { traces, handshake, ledger, ...rest } = report;
    logLatency("/api/agent/audit", performance.now() - started, { token: token.symbol, decision: report.decision, mcpCalls: ledger.mcpCalls, cacheHits: ledger.cacheHits });
    return jsonResponse({
      ...chainLabels(),
      report: rest,
      mcp: { handshake, ledger, auditsPerHour, callsRemainingThisHour: remaining ?? null },
      inspectorTrace: [...traces, ...restTraces],
      generatedAt: new Date(deps.api.now()).toISOString(),
    });
  } catch (error) {
    logLatency("/api/agent/audit", performance.now() - started, { outcome: "error" });
    return errorResponse(error, "/api/agent/audit");
  }
}
