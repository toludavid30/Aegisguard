import "server-only";
import { createDefaultDeps } from "@/lib/api/deps";
import { handleRadar } from "@/lib/api/radar";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleRadar(request, createDefaultDeps());
}
