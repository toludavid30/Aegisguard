import { z } from "zod";

/** The browser's view of `POST /api/agent/audit`. Strict where the UI renders a value, loose where it only forwards one. */
const stepSchema = z.object({
  kind: z.enum(["resolve", "quotes", "macro", "onchain", "risk", "decide", "attest", "swap"]),
  tools: z.array(z.string()),
  title: z.string(),
  ok: z.boolean(),
  skipped: z.boolean().optional(),
  pending: z.boolean().optional(),
  reasoning: z.string(),
  latencyMs: z.number(),
  cacheHit: z.boolean(),
  evidence: z.unknown().optional(),
});

const traceSchema = z.object({
  endpoint: z.string(),
  method: z.string(),
  authMode: z.string(),
  httpStatus: z.number(),
  latencyMs: z.number(),
  cacheHit: z.boolean(),
  timestamp: z.string(),
  sanitizedPayload: z.unknown(),
});

export const agentResponseSchema = z.object({
  dataSourceChain: z.string(),
  executionChain: z.string(),
  report: z.object({
    token: z.object({ symbol: z.string(), mainnetAddress: z.string(), sepoliaAddress: z.string() }),
    goal: z.enum(["audit_only", "audit_and_trade"]),
    decision: z.enum(["TRADE", "BLOCK", "HALT"]),
    reasons: z.array(z.string()),
    steps: z.array(stepSchema),
    swap: z.object({ amountUsdc: z.number(), status: z.enum(["needs-wallet", "skipped"]) }),
  }),
  mcp: z.object({
    handshake: z.object({ protocolVersion: z.string(), toolCount: z.number(), allowedToolsPresent: z.array(z.string()), reused: z.boolean(), sessionId: z.string().nullable() }),
    ledger: z.object({ mcpCalls: z.number(), cacheHits: z.number(), handshakeReused: z.boolean() }),
    auditsPerHour: z.number(),
    callsRemainingThisHour: z.number().nullable(),
  }),
  inspectorTrace: z.array(traceSchema),
  generatedAt: z.string(),
});
export type AgentResponse = z.infer<typeof agentResponseSchema>;
export type AgentStepView = z.infer<typeof stepSchema>;
