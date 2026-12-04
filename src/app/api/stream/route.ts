import "server-only";
import { createDefaultDeps } from "@/lib/api/deps";
import { handleStream } from "@/lib/api/stream";
import { getStreamHub } from "@/lib/api/stream-hub";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  return handleStream(request, createDefaultDeps(), getStreamHub());
}
