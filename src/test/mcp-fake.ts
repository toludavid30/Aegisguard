/** Test-only: a fake CoinMarketCap MCP server built from recorded responses (src/lib/mcp/__fixtures__). */
import quotesWeth from "@/lib/mcp/__fixtures__/quotes.weth.json";
import derivatives from "@/lib/mcp/__fixtures__/derivatives.json";
import globalMetrics from "@/lib/mcp/__fixtures__/global-metrics.json";
import onchainWeth from "@/lib/mcp/__fixtures__/onchain.weth.json";
import searchEmpty from "@/lib/mcp/__fixtures__/search.empty.json";
import searchWeth from "@/lib/mcp/__fixtures__/search.weth.json";
import toolsList from "@/lib/mcp/__fixtures__/tools-list.json";

export interface FakeMcpCall {
  method: string;
  tool?: string;
  args?: Record<string, unknown>;
  headers: Record<string, string>;
  url: string;
  redirect: string | undefined;
}

export interface FakeMcpOptions {
  /** Answer SSE (what the real server does) or plain JSON. */
  sse?: boolean;
  sessionId?: string;
  /** Tool name to replacement text, or a function for full control. */
  tools?: Record<string, string | (() => string)>;
  /** HTTP status to answer a given RPC method with. */
  statusFor?: Record<string, number>;
  /** Milliseconds to wait before answering a method (honours the abort signal). */
  delayFor?: Record<string, number>;
  /** Drop the connection once for a method (to test the single retry). */
  dropOnceFor?: string[];
  rpcErrorFor?: Record<string, { code: number; message: string }>;
  toolsOnServer?: string[];
  isErrorFor?: string[];
  bodyBytesFor?: Record<string, number>;
  location?: string;
  /** Retry-After header (seconds) to send with a 429 answer. */
  retryAfter?: string;
}

const DEFAULT_TEXT: Record<string, unknown> = {
  search_cryptos: searchWeth,
  get_crypto_quotes_latest: quotesWeth,
  get_global_metrics_latest: globalMetrics,
  get_global_crypto_derivatives_metrics: derivatives,
  get_crypto_metrics: onchainWeth,
};
export const FIXTURE_TEXT = { searchWeth, searchEmpty, quotesWeth, globalMetrics, derivatives, onchainWeth };

export function fakeMcpFetch(options: FakeMcpOptions = {}) {
  const calls: FakeMcpCall[] = [];
  const dropped = new Set<string>();
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = typeof init.body === "string" ? (JSON.parse(init.body) as { id?: number; method: string; params?: { name?: string; arguments?: Record<string, unknown> } }) : { method: String(init.method) };
    const record: FakeMcpCall = { method: body.method, headers, url: String(input), redirect: init.redirect };
    if (body.method === "tools/call") {
      record.tool = body.params?.name;
      if (body.params?.arguments) record.args = body.params.arguments;
    }
    calls.push(record);

    const delay = options.delayFor?.[body.method];
    if (delay) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, delay);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
        });
      });
    }
    if (options.dropOnceFor?.includes(body.method) && !dropped.has(body.method)) {
      dropped.add(body.method);
      throw new TypeError("fetch failed");
    }
    const status = options.statusFor?.[body.method] ?? (body.method === "notifications/initialized" ? 202 : 200);
    if (status >= 300 && status < 400) return new Response(null, { status, headers: { location: options.location ?? "https://evil.example/mcp" } });
    if (status >= 400) return new Response("upstream says no", { status, headers: status === 429 && options.retryAfter ? { "retry-after": options.retryAfter } : {} });
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });

    let result: unknown;
    const rpcError = options.rpcErrorFor?.[body.method];
    if (body.method === "initialize") result = { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "cmc-mcp-service", version: "1.0.0" } };
    else if (body.method === "tools/list") {
      const names = options.toolsOnServer ?? (toolsList as Array<{ name: string }>).map((t) => t.name);
      result = { tools: names.map((name) => ({ name, description: "ignored", inputSchema: { type: "object" } })) };
    } else if (body.method === "tools/call") {
      const name = body.params?.name ?? "";
      const override = options.tools?.[name];
      const text = override !== undefined ? (typeof override === "function" ? override() : override) : JSON.stringify(DEFAULT_TEXT[name] ?? null);
      result = { content: [{ type: "text", text }], isError: options.isErrorFor?.includes(name) ?? false };
    }
    const message = rpcError ? { jsonrpc: "2.0", id: body.id, error: rpcError } : { jsonrpc: "2.0", id: body.id, result };
    let payload = JSON.stringify(message);
    const pad = options.bodyBytesFor?.[body.method];
    if (pad) payload = payload.slice(0, -1) + `,"pad":"${"x".repeat(pad)}"}`;
    const responseHeaders: Record<string, string> = { "content-type": options.sse === false ? "application/json" : "text/event-stream;charset=UTF-8" };
    if (options.sessionId && body.method === "initialize") responseHeaders["mcp-session-id"] = options.sessionId;
    const text = options.sse === false ? payload : `event: message\ndata: ${payload}\n\n`;
    return new Response(text, { status: 200, headers: responseHeaders });
  }) as typeof fetch;
  return { fetch: impl, calls };
}
