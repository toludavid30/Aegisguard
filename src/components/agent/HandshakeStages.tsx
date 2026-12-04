import { BlockBar, RadarPulse, ShieldCheck } from "@/components/icons";
import { Badge } from "@/components/ui/Badge";
import type { AgentResponse } from "@/lib/agent/schema";

type StageState = "pending" | "done" | "stopped";

function Stage({ index, title, state, children }: { index: number; title: string; state: StageState; children?: React.ReactNode }) {
  const Icon = state === "done" ? ShieldCheck : state === "stopped" ? BlockBar : RadarPulse;
  return (
    <li data-stage={index} data-state={state} className="rounded-card-sm border border-hairline bg-pure p-[1rem]">
      <div className="flex flex-wrap items-center justify-between gap-[0.5rem]">
        <h4 className="text-[0.9375rem] font-medium">
          <span className="mr-[0.5rem] font-mono text-ink-muted">{index}</span>
          {title}
        </h4>
        <span className={`inline-flex items-center gap-[0.35em] rounded-pill px-[0.7em] py-[0.25em] text-eyebrow uppercase ${state === "done" ? "bg-jade text-abyss" : state === "stopped" ? "bg-pink text-abyss" : "bg-pink-dim text-ink"}`}>
          <Icon /> {state === "done" ? "Done" : state === "stopped" ? "Stopped" : "Waiting"}
        </span>
      </div>
      {children ? <div className="mt-[0.625rem] space-y-[0.375rem] text-[0.8125rem]">{children}</div> : null}
    </li>
  );
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <p className="flex flex-wrap justify-between gap-x-[1rem]">
    <span className="text-ink-muted">{label}</span>
    <span className="break-all font-mono tabular">{value}</span>
  </p>
);

const toolOf = (endpoint: string) => endpoint.replace("mcp:tools/call:", "");

/** Compact, already-sanitized arguments, for example `query=WETH limit=3`. */
function argsText(payload: unknown): string {
  const args = typeof payload === "object" && payload !== null && "arguments" in payload ? (payload as { arguments: unknown }).arguments : null;
  if (typeof args !== "object" || args === null || Object.keys(args).length === 0) return "no arguments";
  return Object.entries(args).map(([key, value]) => `${key}=${String(value)}`).join(" ");
}

/**
 * The four stages of one MCP audit, read from the server's own traces: initialize and the session id, tools/list,
 * tools/call with its sanitized arguments, then the result summary with latency and cache state. Nothing here is
 * invented: before a run every stage waits, and a halted audit shows which stage stopped.
 */
export function HandshakeStages({ data, running }: { data: AgentResponse | null; running?: boolean }) {
  const traces = data?.inspectorTrace ?? [];
  const init = traces.find((t) => t.endpoint === "mcp:initialize");
  const list = traces.find((t) => t.endpoint === "mcp:tools/list");
  const calls = traces.filter((t) => t.endpoint.startsWith("mcp:tools/call:"));
  const handshake = data?.mcp.handshake;
  const halted = data?.report.decision === "HALT";
  const totalMs = calls.reduce((sum, t) => sum + t.latencyMs, 0);
  const hits = calls.filter((t) => t.cacheHit).length;

  return (
    <ol className="space-y-[0.75rem]" aria-label="MCP handshake stages" data-testid="handshake">
      {running ? <li role="status" className="rounded-control bg-tint px-[0.9rem] py-[0.5rem] text-[0.8125rem]">Talking to the MCP server</li> : null}
      <Stage index={1} title="initialize and session" state={init ? "done" : data ? "stopped" : "pending"}>
        {init && handshake ? (
          <>
            <Row label="Protocol" value={handshake.protocolVersion} />
            <Row label="Session id" value={handshake.sessionId ?? "none (the server is stateless)"} />
            <Row label="Latency" value={handshake.reused ? "reused from a recent handshake" : `${Math.round(init.latencyMs)} ms`} />
          </>
        ) : data ? <p className="text-ink-muted">The server did not complete the handshake, so nothing else was called.</p> : null}
      </Stage>
      <Stage index={2} title="tools/list" state={list ? "done" : data ? "stopped" : "pending"}>
        {list && handshake ? (
          <>
            <Row label="Tools on the server" value={String(handshake.toolCount)} />
            <Row label="Allowlisted and present" value={`${handshake.allowedToolsPresent.length}: ${handshake.allowedToolsPresent.join(", ")}`} />
            <p className="text-ink-muted">Every other tool, including generic skill runners, is refused before any request.</p>
          </>
        ) : null}
      </Stage>
      <Stage index={3} title="tools/call" state={calls.length > 0 ? "done" : data ? "stopped" : "pending"}>
        {calls.length > 0 ? (
          <ul className="space-y-[0.25rem]">
            {calls.map((trace, index) => (
              <li key={`${trace.endpoint}-${index}`} className="flex flex-wrap justify-between gap-x-[1rem]">
                <span className="font-mono">{toolOf(trace.endpoint)}</span>
                <span className="font-mono text-ink-muted">{argsText(trace.sanitizedPayload)}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </Stage>
      <Stage index={4} title="result" state={data && calls.length > 0 && !halted ? "done" : data ? "stopped" : "pending"}>
        {data && calls.length > 0 ? (
          <>
            <Row label="Calls" value={`${calls.length} (${calls.length - hits} live, ${hits} from cache)`} />
            <Row label="Time on tool calls" value={`${Math.round(totalMs)} ms`} />
            <div className="flex flex-wrap gap-[0.5rem]">
              <Badge tone={hits > 0 ? "jade" : "tint"}>{hits > 0 ? `30s cache saved ${hits} call${hits === 1 ? "" : "s"}` : "Cache miss"}</Badge>
              {halted ? <Badge tone="pink" icon={<BlockBar />}>Audit halted, no trade</Badge> : null}
            </div>
          </>
        ) : null}
      </Stage>
    </ol>
  );
}
