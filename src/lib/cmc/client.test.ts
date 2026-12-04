import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TtlCache } from "@/lib/cache/lru";
import { ApiError } from "@/lib/errors";
import { hangingHandler, jsonResponse, sequenceFetch } from "@/test/fake-fetch";
import { CmcClient, statusSchema } from "./client";

// Built at runtime so no key-shaped literal lands in the repo.
const FAKE_KEY = "7c1d".repeat(8);
const okStatus = { timestamp: "2026-11-28T00:00:00.000Z", error_code: "0", error_message: "", elapsed: 3, credit_count: 1 };
const schema = z.object({ data: z.object({ value: z.number() }), status: statusSchema });

function makeClient(fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof CmcClient>[0]> = {}) {
  return new CmcClient({ apiKey: FAKE_KEY, fetchImpl, cache: new TtlCache(), timeoutMs: 30, ...extra });
}
const req = { method: "GET" as const, path: "/v1/test", query: { a: "1", skip: undefined }, schema, ttlMs: 10_000 };

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ApiError) return error;
    throw error;
  }
  throw new Error("expected the request to fail");
}

describe("CmcClient", () => {
  it("parses a valid response, sends the key header and returns a trace", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: 7 }, status: okStatus }));
    const { data, trace } = await makeClient(fetchImpl).request(req);
    expect(data.data.value).toBe(7);
    expect(fetchImpl.calls[0]?.url).toBe("https://pro-api.coinmarketcap.com/v1/test?a=1");
    expect((fetchImpl.calls[0]?.init.headers as Record<string, string>)["X-CMC_PRO_API_KEY"]).toBe(FAKE_KEY);
    expect(trace).toMatchObject({ endpoint: "/v1/test?a=1", method: "GET", authMode: "startup-key", httpStatus: 200, cacheHit: false });
    expect(JSON.stringify(trace)).not.toContain(FAKE_KEY);
  });

  it("sends a JSON body for POST requests", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: 1 }, status: okStatus }));
    await makeClient(fetchImpl).request({ ...req, method: "POST", body: { tag: "tag_all" } });
    expect(fetchImpl.calls[0]?.init.body).toBe('{"tag":"tag_all"}');
    expect((fetchImpl.calls[0]?.init.headers as Record<string, string>)["content-type"]).toBe("application/json");
  });

  it("rejects a malformed payload with UPSTREAM_SCHEMA and never leaks values", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: "secret-looking-string" }, status: okStatus }));
    const error = await failure(makeClient(fetchImpl).request(req));
    expect(error.code).toBe("UPSTREAM_SCHEMA");
    expect(error.message).toContain("data.value");
    expect(error.message).not.toContain("secret-looking-string");
  });

  it("rejects a body without the status envelope", async () => {
    const error = await failure(makeClient(sequenceFetch(() => jsonResponse({ data: { value: 1 } }))).request(req));
    expect(error.code).toBe("UPSTREAM_SCHEMA");
  });

  it("maps a timeout to UPSTREAM_TIMEOUT after one retry", async () => {
    const fetchImpl = sequenceFetch(hangingHandler);
    const error = await failure(makeClient(fetchImpl).request(req));
    expect(error.code).toBe("UPSTREAM_TIMEOUT");
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("retries a 5xx once and succeeds on the second attempt", async () => {
    const fetchImpl = sequenceFetch(
      () => jsonResponse({ status: { ...okStatus, error_code: "500" } }, 503),
      () => jsonResponse({ data: { value: 2 }, status: okStatus }),
    );
    const { data } = await makeClient(fetchImpl).request(req);
    expect(data.data.value).toBe(2);
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("fails with UPSTREAM_5XX when the retry also fails", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({}, 502));
    const error = await failure(makeClient(fetchImpl).request(req));
    expect(error).toMatchObject({ code: "UPSTREAM_5XX", details: { httpStatus: 502 } });
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("maps a 4xx to UPSTREAM_4XX without retrying and keeps CMC's error code", async () => {
    const fetchImpl = sequenceFetch(() =>
      jsonResponse({ status: { ...okStatus, error_code: "1006", error_message: "plan does not support this endpoint" } }, 403),
    );
    const error = await failure(makeClient(fetchImpl).request(req));
    expect(error).toMatchObject({ code: "UPSTREAM_4XX", details: { httpStatus: 403, upstreamCode: "1006", endpoint: "/v1/test" } });
    expect(fetchImpl.calls).toHaveLength(1);
  });

  it("treats a non-zero CMC error code on HTTP 200 as a failure", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ status: { ...okStatus, error_code: 400, error_message: "Parameter error" } }));
    expect((await failure(makeClient(fetchImpl).request(req))).code).toBe("UPSTREAM_4XX");
  });

  it("maps a network failure to UPSTREAM_5XX", async () => {
    const fetchImpl = sequenceFetch(() => Promise.reject(new TypeError("fetch failed")));
    expect((await failure(makeClient(fetchImpl).request(req))).code).toBe("UPSTREAM_5XX");
  });

  it("serves repeat calls from the cache and flags cacheHit", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: 3 }, status: okStatus }));
    const client = makeClient(fetchImpl);
    const first = await client.request(req);
    const second = await client.request(req);
    expect(first.trace.cacheHit).toBe(false);
    expect(second.trace).toMatchObject({ cacheHit: true, latencyMs: 0 });
    expect(fetchImpl.calls).toHaveLength(1);
  });

  it("de-duplicates concurrent identical requests", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: 4 }, status: okStatus }));
    const client = makeClient(fetchImpl);
    const results = await Promise.all([client.request(req), client.request(req), client.request(req)]);
    expect(fetchImpl.calls).toHaveLength(1);
    expect(results.filter((r) => r.trace.cacheHit)).toHaveLength(2);
  });

  it("keys the cache on the request body so different POST bodies do not collide", async () => {
    const fetchImpl = sequenceFetch(() => jsonResponse({ data: { value: 5 }, status: okStatus }));
    const client = makeClient(fetchImpl);
    await client.request({ ...req, method: "POST", body: { tag: "a" } });
    await client.request({ ...req, method: "POST", body: { tag: "b" } });
    expect(fetchImpl.calls).toHaveLength(2);
  });

  it("does not cache failures", async () => {
    const fetchImpl = sequenceFetch(
      () => jsonResponse({ status: { ...okStatus, error_code: "1006" } }, 403),
      () => jsonResponse({ data: { value: 6 }, status: okStatus }),
    );
    const client = makeClient(fetchImpl, { retries: 0 });
    await failure(client.request(req));
    expect((await client.request(req)).data.data.value).toBe(6);
  });
});
