import "server-only";
import { createDefaultDeps } from "@/lib/api/deps";
import { handleRegime } from "@/lib/api/regime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleRegime(request, createDefaultDeps());
}
