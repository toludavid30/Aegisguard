/** Test-only helpers for stubbing `fetch`. Never imported by production code. */
export interface RecordedCall {
  url: string;
  init: RequestInit;
}

export type FakeFetch = typeof fetch & { calls: RecordedCall[] };

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

/** Returns each handler's response in order (the last one repeats) and records every call. */
export function sequenceFetch(...handlers: Array<(init: RequestInit) => Response | Promise<Response>>): FakeFetch {
  const calls: RecordedCall[] = [];
  const impl = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const index = Math.min(calls.length, handlers.length - 1);
    calls.push({ url: String(input), init });
    const handler = handlers[index];
    if (!handler) throw new Error("sequenceFetch needs at least one handler");
    return handler(init);
  };
  return Object.assign(impl, { calls }) as FakeFetch;
}

/** A fetch that never answers until the request is aborted, like a hung upstream. */
export function hangingHandler(init: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      const error = new Error("aborted");
      error.name = "AbortError";
      reject(error);
    });
  });
}
