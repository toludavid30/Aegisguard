import "server-only";
import { createDefaultDeps } from "@/lib/api/deps";
import { handleAttest } from "@/lib/api/attest";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  return handleAttest(request, createDefaultDeps());
}
