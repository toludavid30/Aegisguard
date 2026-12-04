import "server-only";
import { handleAgentAudit } from "@/lib/api/agent";
import { createDefaultDeps } from "@/lib/api/deps";
import { getMcpClient } from "@/lib/mcp/default";
import { getServerEnv } from "@/lib/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  return handleAgentAudit(request, { api: createDefaultDeps(), mcp: () => getMcpClient(), auditsPerHour: () => getServerEnv().AGENT_AUDITS_PER_HOUR });
}
