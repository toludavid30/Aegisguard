import "server-only";
import { PollingStreamSource } from "@/lib/cmc/poller";
import { CmcStreamRelay } from "@/lib/cmc/ws";
import { getServerEnv } from "@/lib/env";
import { createDefaultDeps } from "./deps";
import { StreamHub } from "./stream";

let hub: StreamHub | undefined;

/**
 * Process-wide hub. Mode comes from `STREAM_MODE`: on Vercel (serverless: no process outlives a request, so a
 * persistent upstream socket cannot be held) `auto` means polling only; elsewhere `auto` means WebSocket first with
 * the polling fallback. See agents_files/memory.md, Task 2.7.
 */
export function getStreamHub(): StreamHub {
  if (hub) return hub;
  const env = getServerEnv();
  const wantsSocket = env.STREAM_MODE === "ws" || (env.STREAM_MODE === "auto" && !env.VERCEL);
  const wantsPolling = env.STREAM_MODE !== "ws";
  hub = new StreamHub({
    primary: wantsSocket ? new CmcStreamRelay({ apiKey: env.CMC_PRO_API_KEY }) : null,
    fallback: wantsPolling ? new PollingStreamSource({ cmc: createDefaultDeps().cmc }) : null,
  });
  return hub;
}
