import "server-only";
import { z } from "zod";
import { TtlCache, MCP_TTL } from "@/lib/cache/lru";
import { ApiError } from "@/lib/errors";
import { buildTrace, type InspectorTrace } from "@/lib/inspector/trace";
import { isAllowedTool, MCP_TOOL_ALLOWLIST, type McpToolName } from "./allowlist";
import { TOOL_SCHEMAS, type ToolResult } from "./tools";

/**
 * Server-side client for CoinMarketCap's MCP server (streamable HTTP, JSON-RPC 2.0). The browser never reaches this
 * module or the URL. The endpoint is a constant: no caller can supply a URL, host or redirect target.
 */
export const MCP_URL = "https://mcp.coinmarketcap.com/mcp";
const KEY_HEADER = "X-CMC-MCP-API-KEY";
const PROTOCOL_VERSION = "2025-03-26";
const CLIENT_INFO = { name: "aegisguard", version: "0.1.0" } as const;

export const MCP_TIMEOUT_MS = 4_000;
/** The largest real answer seen is a 15 KB quote; anything near this size is not the data we asked for. */
export const MCP_MAX_BODY_BYTES = 256 * 1024;
export const MCP_MAX_CONCURRENCY = 2;
/** The handshake and the tools/list answer are reused this long, so a warm audit costs only its tools/call requests. */
export const HANDSHAKE_TTL_MS = 15 * 60_000;
const MAX_429_WAIT_MS = 2_000;
const MAX_429_RETRIES = 2;

export interface McpCallResult<T> {
  data: T;
  trace: InspectorTrace;
  cacheHit: boolean;
}

export interface McpHandshake {
  /** Present only if the server issues one. CoinMarketCap's server is stateless and sends none. */
  sessionId: string | null;
  protocolVersion: string;
  toolCount: number;
  /** Which of the server's tools this agent is allowed to use and the server actually has. */
  allowedToolsPresent: string[];
  traces: InspectorTrace[];
  reused: boolean;
}

export interface McpClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  cache?: TtlCache;
  timeoutMs?: number;
  maxConcurrency?: number;
  /** Awaited before every network request, so a caller can enforce a call budget. May throw an ApiError. */
  beforeRequest?: (endpoint: string) => Promise<void>;
  /** Told when the server answers HTTP 429 after the retries; returns how long the circuit breaker will stay open. */
  onRateLimited?: (info: { endpoint: string; retryAfterSec?: number }) => Promise<number>;
  /** Told after each successful tools/call, so credits can be estimated (the MCP server reports none). */
  onToolCall?: () => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const rpcMessage = z.object({ jsonrpc: z.literal("2.0"), id: z.union([z.number(), z.string()]).optional(), result: z.unknown().optional(), error: z.object({ code: z.number(), message: z.string().optional() }).optional() });
const initializeResult = z.object({ protocolVersion: z.string().max(40), serverInfo: z.object({ name: z.string().max(100) }).passthrough().optional() }).passthrough();
const toolsListResult = z.object({ tools: z.array(z.object({ name: z.string().max(120) }).passthrough()).max(200) }).passthrough();
const toolCallResult = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() }).passthrough()).max(20), isError: z.boolean().optional() }).passthrough();

class Semaphore {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      return await task();
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }
}

interface RpcReply {
  result: unknown;
  status: number;
  latencyMs: number;
  sessionId: string | null;
}

/** Reads a response body without ever holding more than `max` bytes. */
async function readCapped(response: Response, max: number): Promise<string> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) throw new ApiError("UPSTREAM_SCHEMA", "MCP response is larger than the allowed size", { endpoint: "mcp" });
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > max) {
      await reader.cancel().catch(() => undefined);
      throw new ApiError("UPSTREAM_SCHEMA", "MCP response is larger than the allowed size", { endpoint: "mcp" });
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(joined);
}

/** A streamable-HTTP reply is either one JSON body or an SSE stream of JSON-RPC messages. Returns the one for `id`. */
function messageFor(text: string, contentType: string, id: number): z.infer<typeof rpcMessage> {
  const candidates: unknown[] = [];
  if (contentType.includes("text/event-stream")) {
    for (const event of text.split(/\r?\n\r?\n/)) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (!data) continue;
      try {
        candidates.push(JSON.parse(data));
      } catch {
        /* a malformed event is skipped; if no matching message remains the call fails closed below */
      }
    }
  } else {
    try {
      candidates.push(JSON.parse(text));
    } catch {
      /* handled below */
    }
  }
  for (const candidate of candidates.flat()) {
    const parsed = rpcMessage.safeParse(candidate);
    if (parsed.success && parsed.data.id === id) return parsed.data;
  }
  throw new ApiError("UPSTREAM_SCHEMA", "MCP reply had no JSON-RPC message for this request", { endpoint: "mcp" });
}

export class McpClient {
  private readonly fetchImpl: typeof fetch;
  private readonly cache: TtlCache;
  private readonly timeoutMs: number;
  private readonly semaphore: Semaphore;
  private readonly now: () => number;
  private nextId = 1;
  private handshake: { value: McpHandshake; at: number } | null = null;
  private opening: Promise<McpHandshake> | null = null;

  constructor(private readonly options: McpClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cache = options.cache ?? new TtlCache({ max: 200 });
    this.timeoutMs = options.timeoutMs ?? MCP_TIMEOUT_MS;
    this.semaphore = new Semaphore(options.maxConcurrency ?? MCP_MAX_CONCURRENCY);
    this.now = options.now ?? Date.now;
  }

  /** One authenticated POST. Fails closed on timeout, redirect, HTTP error, oversize or an unreadable reply. */
  private async post(body: Record<string, unknown>, label: string, sessionId: string | null, expectsReply: boolean): Promise<RpcReply> {
    const id = expectsReply ? this.nextId++ : undefined;
    const payload = JSON.stringify({ jsonrpc: "2.0", ...(id !== undefined ? { id } : {}), ...body });
    const endpoint = `mcp:${label}`;
    return this.semaphore.run(async () => {
      let lastError: ApiError | undefined;
      let rateLimitRetries = 0;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await this.options.beforeRequest?.(endpoint);
        const started = performance.now();
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
          const response = await this.fetchImpl(MCP_URL, {
            method: "POST",
            redirect: "manual",
            signal: controller.signal,
            headers: {
              "content-type": "application/json",
              accept: "application/json, text/event-stream",
              [KEY_HEADER]: this.options.apiKey,
              ...(sessionId ? { "mcp-session-id": sessionId, "mcp-protocol-version": PROTOCOL_VERSION } : {}),
            },
            body: payload,
          });
          const latencyMs = Math.round(performance.now() - started);
          if (response.status >= 300 && response.status < 400) throw new ApiError("UPSTREAM_4XX", "The MCP server tried to redirect, which is refused", { endpoint, httpStatus: response.status });
          if (response.status === 429) {
            const header = Number(response.headers.get("retry-after"));
            throw new ApiError("RATE_BUDGET", "The MCP server rate limited this request", { endpoint, httpStatus: 429, ...(Number.isFinite(header) && header > 0 ? { retryAfterSec: Math.ceil(header) } : {}) });
          }
          if (response.status >= 500) throw new ApiError("UPSTREAM_5XX", "The MCP server failed", { endpoint, httpStatus: response.status });
          if (response.status >= 400) throw new ApiError("UPSTREAM_4XX", "The MCP server rejected the request", { endpoint, httpStatus: response.status });
          const text = await readCapped(response, MCP_MAX_BODY_BYTES);
          const issued = response.headers.get("mcp-session-id");
          if (!expectsReply) return { result: null, status: response.status, latencyMs, sessionId: issued };
          const message = messageFor(text, response.headers.get("content-type") ?? "", id as number);
          if (message.error) throw new ApiError("UPSTREAM_4XX", "The MCP server returned an error", { endpoint, httpStatus: response.status, upstreamCode: String(message.error.code) });
          return { result: message.result, status: response.status, latencyMs, sessionId: issued };
        } catch (error) {
          if (error instanceof ApiError) {
            if (error.code === "RATE_BUDGET" && error.details.httpStatus === 429) {
              const header = error.details.retryAfterSec;
              const waitMs = header !== undefined ? header * 1_000 : 400 * 2 ** rateLimitRetries + Math.floor(Math.random() * 200);
              if (rateLimitRetries < MAX_429_RETRIES && waitMs <= MAX_429_WAIT_MS) {
                rateLimitRetries += 1;
                await (this.options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))))(waitMs);
                attempt -= 1;
                continue;
              }
              const breakerSec = (await this.options.onRateLimited?.({ endpoint, ...(header !== undefined ? { retryAfterSec: header } : {}) })) ?? header ?? 30;
              throw new ApiError("RATE_BUDGET", "The MCP server rate limited this app", { endpoint, httpStatus: 429, retryAfterSec: breakerSec });
            }
            // Only a dropped connection is retried. Anything the server said, or any timeout, is final.
            if (error.code === "UPSTREAM_5XX" && error.details.httpStatus === undefined && attempt === 0) {
              lastError = error;
              continue;
            }
            throw error;
          }
          if (controller.signal.aborted) throw new ApiError("UPSTREAM_TIMEOUT", `The MCP server did not answer within ${this.timeoutMs} ms`, { endpoint });
          lastError = new ApiError("UPSTREAM_5XX", "Could not reach the MCP server", { endpoint });
        } finally {
          clearTimeout(timer);
        }
      }
      throw lastError ?? new ApiError("UPSTREAM_5XX", "Could not reach the MCP server", { endpoint });
    });
  }

  /**
   * initialize, notifications/initialized, tools/list. CoinMarketCap's server is stateless (no session id), so a
   * successful handshake (and its tools/list answer) is reused for 15 minutes; if a server ever issues a session id, it is used for this client
   * only and released by `close()`. Every allowlisted tool must still exist on the server, or the call fails closed.
   */
  async open(): Promise<McpHandshake> {
    if (this.handshake && this.handshake.value.sessionId === null && this.now() - this.handshake.at < HANDSHAKE_TTL_MS) {
      return { ...this.handshake.value, reused: true, traces: this.handshake.value.traces.map((trace) => ({ ...trace, cacheHit: true, latencyMs: 0 })) };
    }
    this.opening ??= this.doOpen().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async doOpen(): Promise<McpHandshake> {
    const init = await this.post({ method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO } }, "initialize", null, true);
    const info = initializeResult.safeParse(init.result);
    if (!info.success) throw new ApiError("UPSTREAM_SCHEMA", "MCP initialize reply was not understood", { endpoint: "mcp:initialize" });
    const sessionId = init.sessionId;
    await this.post({ method: "notifications/initialized" }, "notifications/initialized", sessionId, false);
    const list = await this.post({ method: "tools/list" }, "tools/list", sessionId, true);
    const tools = toolsListResult.safeParse(list.result);
    if (!tools.success) throw new ApiError("UPSTREAM_SCHEMA", "MCP tools/list reply was not understood", { endpoint: "mcp:tools/list" });
    const names = new Set(tools.data.tools.map((tool) => tool.name));
    const missing = MCP_TOOL_ALLOWLIST.filter((name) => !names.has(name));
    if (missing.length > 0) throw new ApiError("UPSTREAM_SCHEMA", `The MCP server no longer offers: ${missing.join(", ")}`, { endpoint: "mcp:tools/list" });

    const traces = [
      buildTrace({ endpoint: "mcp:initialize", method: "POST", authMode: "mcp-key", httpStatus: init.status, latencyMs: init.latencyMs, cacheHit: false, payload: { protocolVersion: info.data.protocolVersion, server: info.data.serverInfo?.name ?? null, sessionId: sessionId ? `${sessionId.slice(0, 6)}...` : null } }),
      buildTrace({ endpoint: "mcp:tools/list", method: "POST", authMode: "mcp-key", httpStatus: list.status, latencyMs: list.latencyMs, cacheHit: false, payload: { toolCount: names.size, allowedToolsPresent: [...MCP_TOOL_ALLOWLIST] } }),
    ];
    const value: McpHandshake = { sessionId, protocolVersion: info.data.protocolVersion, toolCount: names.size, allowedToolsPresent: [...MCP_TOOL_ALLOWLIST], traces, reused: false };
    this.handshake = { value, at: this.now() };
    return value;
  }

  /** Calls one allowlisted tool. Anything not on the allowlist is refused before any network request. */
  async callTool<T extends McpToolName>(name: T, args: Record<string, string>): Promise<McpCallResult<ToolResult<T>>> {
    if (!isAllowedTool(name)) throw new ApiError("VALIDATION", "That MCP tool is not on the allowlist");
    const key = `mcp:${name}:${JSON.stringify(Object.entries(args).sort(([a], [b]) => a.localeCompare(b)))}`;
    const { value, cacheHit } = await this.cache.getOrLoad(key, MCP_TTL, () => this.callUncached(name, args));
    return {
      data: value.data as ToolResult<T>,
      cacheHit,
      trace: buildTrace({
        endpoint: `mcp:tools/call:${name}`,
        method: "POST",
        authMode: "mcp-key",
        httpStatus: value.httpStatus,
        latencyMs: cacheHit ? 0 : value.latencyMs,
        cacheHit,
        payload: { arguments: args, result: value.data },
      }),
    };
  }

  private async callUncached(name: McpToolName, args: Record<string, string>): Promise<{ data: unknown; httpStatus: number; latencyMs: number }> {
    const handshake = await this.open();
    const reply = await this.post({ method: "tools/call", params: { name, arguments: args } }, `tools/call:${name}`, handshake.sessionId, true);
    const endpoint = `mcp:tools/call:${name}`;
    const call = toolCallResult.safeParse(reply.result);
    if (!call.success) throw new ApiError("UPSTREAM_SCHEMA", "MCP tool reply was not understood", { endpoint });
    // The text of a tool error is untrusted and is never repeated in an error message.
    if (call.data.isError) throw new ApiError("UPSTREAM_4XX", `The MCP tool ${name} reported an error`, { endpoint, httpStatus: reply.status });
    const text = call.data.content.find((block) => block.type === "text")?.text;
    if (text === undefined) throw new ApiError("UPSTREAM_SCHEMA", "MCP tool reply had no text block", { endpoint });
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError("UPSTREAM_SCHEMA", "MCP tool reply was not JSON", { endpoint });
    }
    const parsed = TOOL_SCHEMAS[name].safeParse(json);
    if (!parsed.success) throw new ApiError("UPSTREAM_SCHEMA", `MCP ${name} reply did not match the expected shape`, { endpoint });
    this.options.onToolCall?.();
    return { data: parsed.data, httpStatus: reply.status, latencyMs: reply.latencyMs };
  }

  /** Releases a server-issued session. A stateless server has none, so this is then a no-op. */
  async close(): Promise<void> {
    const sessionId = this.handshake?.value.sessionId ?? null;
    // A stateless server issues no session, so its handshake stays cached for later audits; a real session is released.
    if (!sessionId) return;
    this.handshake = null;
    try {
      await this.fetchImpl(MCP_URL, { method: "DELETE", redirect: "manual", signal: AbortSignal.timeout(this.timeoutMs), headers: { [KEY_HEADER]: this.options.apiKey, "mcp-session-id": sessionId } });
    } catch {
      /* best effort: the session expires on its own */
    }
  }
}
