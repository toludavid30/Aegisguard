import { BlockBar } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import type { ApiErrorBody } from "@/lib/radar/schema";

function detailLines(error: ApiErrorBody, httpStatus: number): string[] {
  const lines = [`Code: ${error.code}`, `HTTP status: ${httpStatus === 0 ? "no response" : httpStatus}`];
  const details = error.details ?? {};
  for (const key of ["endpoint", "upstreamStatus", "upstreamCode", "stage", "retryAfterSec"]) {
    const value = details[key];
    if (typeof value === "string" || typeof value === "number") lines.push(`${key}: ${value}`);
  }
  return lines;
}

/**
 * Explicit fail-closed diagnostic. When a required data source is down the app issues no attestation and says so,
 * rather than showing stale or default numbers (rules.md §2.3).
 */
export function FailClosedBanner({ error, httpStatus, onRetry }: { error: ApiErrorBody; httpStatus: number; onRetry?: () => void }) {
  const failClosed = error.failClosed === true || httpStatus === 503;
  const retry = error.code === "RATE_BUDGET" ? Number(error.details?.retryAfterSec) : Number.NaN;
  return (
    <div role="alert" data-testid="fail-closed-banner" className="rounded-card-sm border border-pink bg-pink/30 p-[1.25rem]">
      <div className="flex items-start gap-[0.75rem]">
        <span className="mt-[0.125rem] text-[1.25rem] text-ink">
          <BlockBar aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[1rem] font-semibold text-ink">
            {Number.isFinite(retry) ? `CMC rate limited, retry in ${retry}s` : failClosed ? "Fail-closed: no risk attestation can be issued right now" : "This request could not be completed"}
          </p>
          <p className="mt-[0.25rem] text-[0.875rem] text-ink text-pretty">{error.message}</p>
          <ul className="mt-[0.5rem] space-y-[0.125rem] font-mono text-[0.75rem] text-ink-muted">
            {detailLines(error, httpStatus).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {failClosed ? (
            <p className="mt-[0.5rem] text-[0.8125rem] text-ink-muted">
              No numbers are shown or defaulted while a required CoinMarketCap source is unavailable. Swaps stay blocked until it recovers.
            </p>
          ) : null}
          {onRetry ? (
            <div className="mt-[0.875rem]">
              <Button variant="dark" size="md" onClick={onRetry}>
                Retry
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
