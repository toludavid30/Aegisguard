import "server-only";
import type { CmcResult } from "@/lib/cmc/client";
import { classifyRegime } from "@/lib/risk/regime";
import { stressUsdToUint64 } from "@/lib/risk/scale";
import type { InspectorTrace } from "@/lib/inspector/trace";
import type { ApiDeps } from "./deps";
import { clientIp, errorResponse, jsonResponse, logLatency, enforceLimits } from "./http";
import { chainLabels, macroView } from "./views";

export const REGIME_ROUTE_LIMIT = { limit: 1200, windowSec: 60 } as const;
export const REGIME_RATE_LIMIT = { limit: 120, windowSec: 60 } as const;
export const TOP_ASSET_SYMBOLS = ["BTC", "ETH", "SOL"];

/**
 * GET /api/regime for the top-bar pill: global liquidations only (15s cache TTL). The per-asset breakdown is
 * best effort: if it fails, the regime still ships with `topAssets: null`.
 */
export async function handleRegime(request: Request, deps: ApiDeps): Promise<Response> {
  const started = performance.now();
  try {
    await enforceLimits(deps.rateLimit, "regime", clientIp(request), REGIME_RATE_LIMIT, REGIME_ROUTE_LIMIT);

    const [totals, assets] = await Promise.all([
      deps.cmc.liquidations(),
      deps.cmc.liquidationsByCrypto(TOP_ASSET_SYMBOLS).catch((): null => null),
    ]);
    const traces: InspectorTrace[] = [totals.trace];
    if (assets) traces.push((assets as CmcResult<unknown>).trace);

    // Classify the same ceiled integer the attestation carries, so the pill and the on-chain halt always agree.
    const regime = classifyRegime(Number(stressUsdToUint64(totals.data.total1hUsd)));
    logLatency("/api/regime", performance.now() - started);
    return jsonResponse({
      ...chainLabels(),
      macro: macroView(totals.data, regime),
      topAssets: assets?.data ?? null,
      inspectorTrace: traces,
      generatedAt: new Date(deps.now()).toISOString(),
    });
  } catch (error) {
    logLatency("/api/regime", performance.now() - started, { outcome: "error" });
    return errorResponse(error, "/api/regime");
  }
}
