import type { InspectorTrace } from "@/lib/inspector/trace";
import { redactDeep, redactString, redactUrl } from "./redact";

export const MAX_ENTRIES = 200;

export type InspectorEntry =
  | { kind: "http"; id: number; at: number; trace: InspectorTrace }
  | { kind: "digest"; id: number; at: number; label: string; digest: string; detail: string | null }
  | { kind: "tx"; id: number; at: number; label: string; hash: string; chainId: number };

export type NewEntry =
  | { kind: "http"; trace: InspectorTrace }
  | { kind: "digest"; label: string; digest: string; detail?: string }
  | { kind: "tx"; label: string; hash: string; chainId: number };

export interface InspectorState {
  entries: InspectorEntry[];
  open: boolean;
  nextId: number;
}

export const INITIAL_INSPECTOR_STATE: InspectorState = { entries: [], open: false, nextId: 1 };

export type InspectorAction =
  | { type: "RECORD"; entries: NewEntry[]; at: number }
  | { type: "OPEN" }
  | { type: "CLOSE" }
  | { type: "CLEAR" };

function sanitizeTrace(trace: InspectorTrace): InspectorTrace {
  return { ...trace, endpoint: redactUrl(trace.endpoint), sanitizedPayload: redactDeep(trace.sanitizedPayload) };
}

/** Everything is redacted on the way in, so no component can render an unredacted value by mistake. */
export function toEntry(entry: NewEntry, id: number, at: number): InspectorEntry {
  switch (entry.kind) {
    case "http":
      return { kind: "http", id, at, trace: sanitizeTrace(entry.trace) };
    case "digest":
      return {
        kind: "digest",
        id,
        at,
        label: redactString(entry.label),
        digest: entry.digest,
        detail: entry.detail ? redactString(entry.detail) : null,
      };
    case "tx":
      return { kind: "tx", id, at, label: redactString(entry.label), hash: entry.hash, chainId: entry.chainId };
  }
}

export function inspectorReducer(state: InspectorState, action: InspectorAction): InspectorState {
  switch (action.type) {
    case "RECORD": {
      if (action.entries.length === 0) return state;
      let nextId = state.nextId;
      const added = action.entries.map((entry) => toEntry(entry, nextId++, action.at));
      // Newest first, capped so a long session cannot grow without bound.
      return { ...state, nextId, entries: [...added.reverse(), ...state.entries].slice(0, MAX_ENTRIES) };
    }
    case "OPEN":
      return state.open ? state : { ...state, open: true };
    case "CLOSE":
      return state.open ? { ...state, open: false } : state;
    case "CLEAR":
      return { ...state, entries: [] };
  }
}

/** Counts live upstream calls (HTTP and MCP traces). Digests and transaction hashes are not calls. */
export function callCount(state: InspectorState): number {
  return state.entries.filter((entry) => entry.kind === "http").length;
}

function isTrace(value: unknown): value is InspectorTrace {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.endpoint === "string" &&
    (v.method === "GET" || v.method === "POST") &&
    (v.authMode === "startup-key" || v.authMode === "mcp-key") &&
    typeof v.httpStatus === "number" &&
    typeof v.latencyMs === "number" &&
    typeof v.cacheHit === "boolean" &&
    typeof v.timestamp === "string"
  );
}

const HEX_32 = /^0x[0-9a-fA-F]{64}$/;

/** Pulls everything the drawer can show out of one API response body: traces and an EIP-712 digest. */
export function extractRecordables(body: unknown): NewEntry[] {
  if (typeof body !== "object" || body === null) return [];
  const record = body as Record<string, unknown>;
  const out: NewEntry[] = [];
  const traces = record.inspectorTrace;
  if (Array.isArray(traces)) {
    for (const trace of traces) if (isTrace(trace)) out.push({ kind: "http", trace });
  }
  if (typeof record.digest === "string" && HEX_32.test(record.digest)) {
    out.push({ kind: "digest", label: "EIP-712 RiskAttestation digest", digest: record.digest, detail: "Signed by the relayer" });
  }
  return out;
}
