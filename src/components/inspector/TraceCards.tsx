"use client";

import { ArrowUpRight, ShieldCheck, WarnTriangle } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import { buildTxExplorerUrl } from "@/onchain-facts";
import type { InspectorEntry } from "@/lib/inspector/store";
import { JsonViewer } from "./JsonViewer";

type Entry<K extends InspectorEntry["kind"]> = Extract<InspectorEntry, { kind: K }>;

function statusText(status: number): string {
  if (status === 200) return "200 OK";
  if (status === 429) return "429 Too Many Requests";
  if (status === 503) return "503 Unavailable";
  return String(status);
}

/** Path plus query, without the origin, so long absolute URLs stay readable in a narrow drawer. */
function displayEndpoint(endpoint: string): string {
  if (endpoint.startsWith("mcp:")) return endpoint;
  try {
    const url = new URL(endpoint);
    return `${url.pathname}${url.search}`;
  } catch {
    return endpoint;
  }
}

function Row({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-[0.5rem]">{children}</div>;
}

export function HttpTraceCard({ entry }: { entry: Entry<"http"> }) {
  const { trace } = entry;
  const ok = trace.httpStatus >= 200 && trace.httpStatus < 300;
  return (
    <li className="rounded-card-sm border border-white/10 bg-white/[0.04] p-[1rem]" data-testid="trace-entry">
      <Row>
        <span className="rounded-pill bg-white/10 px-[0.625rem] py-[0.125rem] font-mono text-[0.75rem] font-medium">{trace.method}</span>
        <span className="min-w-0 flex-1 break-all font-mono text-[0.8125rem] text-ink-on-dark">{displayEndpoint(trace.endpoint)}</span>
      </Row>
      <Row>
        <span className="mt-[0.625rem] inline-flex">
          <Badge tone={trace.authMode === "mcp-key" ? "pink" : "jade"}>{trace.authMode === "mcp-key" ? "MCP Key" : "Startup Key"}</Badge>
        </span>
        <span
          className={`mt-[0.625rem] inline-flex items-center gap-[0.25rem] rounded-pill border px-[0.625rem] py-[0.125rem] text-[0.75rem] font-medium ${ok ? "border-jade/40 text-jade" : "border-pink/50 text-pink"}`}
        >
          {ok ? <ShieldCheck aria-hidden="true" /> : <WarnTriangle aria-hidden="true" />}
          {statusText(trace.httpStatus)}
        </span>
        <span className="mt-[0.625rem] font-mono text-[0.75rem] text-ink-on-dark-muted">{Math.round(trace.latencyMs)}ms</span>
        <span className="mt-[0.625rem] rounded-pill border border-white/20 px-[0.625rem] py-[0.125rem] text-[0.6875rem] font-semibold uppercase tracking-wider text-ink-on-dark">
          {trace.cacheHit ? "Cache hit" : "Cache miss"}
        </span>
      </Row>
      <div className="mt-[0.75rem]">
        <JsonViewer value={trace.sanitizedPayload} />
      </div>
    </li>
  );
}

export function DigestCard({ entry }: { entry: Entry<"digest"> }) {
  return (
    <li className="rounded-card-sm border border-white/10 bg-white/[0.04] p-[1rem]" data-testid="digest-entry">
      <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-on-dark-muted">{entry.label}</p>
      <p className="mt-[0.375rem] break-all font-mono text-[0.75rem] text-ink-on-dark">{entry.digest}</p>
      {entry.detail ? <p className="mt-[0.25rem] text-[0.75rem] text-ink-on-dark-muted">{entry.detail}</p> : null}
    </li>
  );
}

export function TxCard({ entry }: { entry: Entry<"tx"> }) {
  let href: string | null = null;
  try {
    href = buildTxExplorerUrl(entry.chainId, entry.hash);
  } catch {
    href = null;
  }
  return (
    <li className="rounded-card-sm border border-white/10 bg-white/[0.04] p-[1rem]" data-testid="tx-entry">
      <p className="text-[0.75rem] font-semibold uppercase tracking-wider text-ink-on-dark-muted">{entry.label}</p>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="mt-[0.375rem] inline-flex items-center gap-[0.25rem] break-all font-mono text-[0.75rem] text-jade underline underline-offset-2"
        >
          {entry.hash} <ArrowUpRight aria-hidden="true" />
          <span className="sr-only">(opens block explorer)</span>
        </a>
      ) : (
        <p className="mt-[0.375rem] break-all font-mono text-[0.75rem] text-ink-on-dark">{entry.hash}</p>
      )}
    </li>
  );
}
