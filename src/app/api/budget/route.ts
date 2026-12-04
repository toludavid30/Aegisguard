import "server-only";
import { createDefaultDeps } from "@/lib/api/deps";
import { clientIp, enforceLimits, errorResponse, jsonResponse } from "@/lib/api/http";
import { getCmcBudget } from "@/lib/cmc/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUDGET_RATE_LIMIT = { limit: 30, windowSec: 60 } as const;
const BUDGET_ROUTE_LIMIT = { limit: 300, windowSec: 60 } as const;

/** Public facts only: how loaded the shared CoinMarketCap budget is. The Inspector shows "Credits low" and the breaker from this. */
export async function GET(request: Request): Promise<Response> {
  try {
    await enforceLimits(createDefaultDeps().rateLimit, "budget", clientIp(request), BUDGET_RATE_LIMIT, BUDGET_ROUTE_LIMIT);
    const status = await getCmcBudget().status();
    return jsonResponse({
      creditsLow: status.creditsLow,
      creditsExhausted: status.creditsExhausted,
      breakerOpenSec: status.breakerOpenSec,
      callsThisMinute: status.callsThisMinute,
      maxPerMin: status.maxPerMin,
    });
  } catch (error) {
    return errorResponse(error, "/api/budget");
  }
}
