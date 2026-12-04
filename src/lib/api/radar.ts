import "server-only";
import { z } from "zod";
import { ApiError } from "@/lib/errors";
import { resolveToken, TOKEN_REGISTRY } from "@/lib/registry/tokens";
import { assembleRisk } from "@/lib/risk/assemble";
import { computeCohortShares } from "@/lib/risk/cohorts";
import { collectRiskInputs } from "./collect";
import type { ApiDeps } from "./deps";
import { clientIp, errorResponse, jsonResponse, logLatency, enforceLimits } from "./http";
import { chainLabels, cohortCountsView, holdersPreview, macroView, poolsView, riskView, securityView, tokenView } from "./views";

export const RADAR_ROUTE_LIMIT = { limit: 600, windowSec: 60 } as const;
export const RADAR_RATE_LIMIT = { limit: 60, windowSec: 60 } as const;
const querySchema = z.object({ token: z.string().trim().min(1, "token is required").max(64) });

/**
 * GET /api/radar?token=<symbol|address>. Returns the X-Ray (both top-10 figures), security, pool depth, macro
 * regime, safety score and the inspector trace for every CMC call. Any required upstream failure is a 503.
 */
export async function handleRadar(request: Request, deps: ApiDeps): Promise<Response> {
  const started = performance.now();
  try {
    const ip = clientIp(request);
    await enforceLimits(deps.rateLimit, "radar", ip, RADAR_RATE_LIMIT, RADAR_ROUTE_LIMIT);

    const { token: query } = querySchema.parse({ token: new URL(request.url).searchParams.get("token") ?? "" });
    const token = resolveToken(query);
    if (token.role !== "target") {
      const targets = TOKEN_REGISTRY.filter((t) => t.role === "target").map((t) => t.symbol).join(", ");
      throw new ApiError("VALIDATION", `${token.symbol} is a swap input, not a target. Try: ${targets}`);
    }

    const collected = await collectRiskInputs(deps.cmc, token);
    const risk = assembleRisk(collected.input);
    const { holders, security, pools, liquidations, dev, sniper } = collected.input;
    if (!holders.ok || !security.ok || !pools.ok || !liquidations.ok) {
      throw new ApiError("UPSTREAM_5XX", "Required CMC data unavailable"); // unreachable: assembleRisk already threw
    }

    const body = {
      token: tokenView(token),
      ...chainLabels(),
      xray: {
        holders: holdersPreview(holders.data),
        concentration: risk.concentration,
        devSniperPct: risk.devSniperPct,
        cohortCounts: cohortCountsView(collected.tagCount),
        cohorts: computeCohortShares(holders.data, dev.ok ? dev.data : [], sniper.ok ? sniper.data : []),
      },
      security: securityView(security.data),
      liquidity: { deepestPoolAddress: risk.deepestPoolAddress ?? null, pools: poolsView(pools.data) },
      macro: macroView(liquidations.data, risk.regime),
      risk: riskView(risk),
      inspectorTrace: collected.traces,
      generatedAt: new Date(deps.now()).toISOString(),
    };
    logLatency("/api/radar", performance.now() - started, { token: token.symbol, failClosed: risk.failClosed });
    return jsonResponse(body);
  } catch (error) {
    logLatency("/api/radar", performance.now() - started, { outcome: "error" });
    return errorResponse(error, "/api/radar");
  }
}
