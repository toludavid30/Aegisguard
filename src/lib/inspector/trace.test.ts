import { describe, expect, it } from "vitest";
import { REDACTED, buildTrace, sanitize, sanitizeForTrace, sanitizeUrl } from "./trace";

// Built at runtime so the repo never contains a key-shaped literal.
const FAKE_CMC_KEY = "9f8e".repeat(8);
const FAKE_UUID = `${"ab12cd34"}-${"ef56"}-${"7890"}-${"abcd"}-${"ef0123456789"}`;
const FAKE_JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiIxMjM0NTY3ODkwIn0", "c2lnbmF0dXJlMTIzNA"].join(".");
const TX_HASH = `0x${"1f".repeat(32)}`;

describe("sanitize", () => {
  it("strips auth headers", () => {
    const out = sanitize({
      "X-CMC_PRO_API_KEY": FAKE_CMC_KEY,
      Authorization: "Bearer abcdefgh12345678",
      cookie: "a=b",
      accept: "application/json",
    });
    expect(out).toEqual({
      "X-CMC_PRO_API_KEY": REDACTED,
      Authorization: REDACTED,
      cookie: REDACTED,
      accept: "application/json",
    });
  });

  it("redacts key-shaped values hidden under innocuous keys", () => {
    const out = JSON.stringify(sanitize({ note: `used ${FAKE_CMC_KEY} here`, id: FAKE_UUID, jwt: FAKE_JWT }));
    expect(out).not.toContain(FAKE_CMC_KEY);
    expect(out).not.toContain(FAKE_UUID);
    expect(out).not.toContain(FAKE_JWT);
  });

  it("redacts secrets nested in bodies and arrays", () => {
    const out = JSON.stringify(sanitize({ body: { list: [{ apiKey: FAKE_CMC_KEY, ok: 1 }], deep: { private_key: "x" } } }));
    expect(out).not.toContain(FAKE_CMC_KEY);
    expect(out).toContain('"ok":1');
    expect(out).toContain(REDACTED);
  });

  it("keeps public 0x hashes and addresses intact", () => {
    const addr = `0x${"ab".repeat(20)}`;
    const out = sanitize({ settlementTx: TX_HASH, tokenAddress: addr }) as Record<string, string>;
    expect(out.settlementTx).toBe(TX_HASH);
    expect(out.tokenAddress).toBe(addr);
  });

  it("handles cycles, bigint and depth", () => {
    const loop: Record<string, unknown> = { n: 1n };
    loop.self = loop;
    const out = sanitize(loop) as Record<string, unknown>;
    expect(out.n).toBe("1");
    expect(out.self).toBe("[Circular]");
  });
});

describe("MCP key header", () => {
  const key = "7ab1".repeat(8);

  it("is masked by name and by value wherever it appears in a payload", () => {
    const out = JSON.stringify(sanitize({ headers: { "X-CMC-MCP-API-KEY": key, "x-cmc-mcp-api-key": key }, nested: [{ note: `sent ${key}` }] }));
    expect(out).not.toContain(key);
    expect(out).toContain("[REDACTED]");
  });

  it("is masked in an mcp trace built from request headers", () => {
    const trace = buildTrace({ endpoint: "mcp:tools/call:search_cryptos", method: "POST", authMode: "mcp-key", httpStatus: 200, latencyMs: 5, cacheHit: false, payload: { headers: { "X-CMC-MCP-API-KEY": key } } });
    expect(JSON.stringify(trace)).not.toContain(key);
    expect(trace.endpoint).toBe("mcp:tools/call:search_cryptos");
  });
});

describe("sanitizeUrl", () => {
  it("redacts sensitive query parameters and key-shaped values", () => {
    const out = sanitizeUrl(`/v1/dex/security/detail?address=0xabc&apikey=${FAKE_CMC_KEY}&_rpc_token=zzzz&CMC_PRO_API_KEY=${FAKE_CMC_KEY}`);
    expect(out).toContain("address=0xabc");
    expect(out).not.toContain(FAKE_CMC_KEY);
    expect(out).not.toContain("zzzz");
  });

  it("leaves a clean path unchanged", () => {
    expect(sanitizeUrl("/v1/dex/token/pools?platform=base&size=5")).toBe("/v1/dex/token/pools?platform=base&size=5");
  });

  it("redacts a key embedded in a nested string field", () => {
    const out = JSON.stringify(sanitize({ url: `https://pro-api.coinmarketcap.com/x?api_key=${FAKE_CMC_KEY}` }));
    expect(out).not.toContain(FAKE_CMC_KEY);
  });
});

describe("sanitizeForTrace / buildTrace", () => {
  it("truncates oversized payloads with a marker", () => {
    const big = { rows: Array.from({ length: 5_000 }, (_, i) => ({ i, pad: "x".repeat(20) })) };
    const out = sanitizeForTrace(big, 2_000) as { truncated: boolean; originalChars: number; preview: string };
    expect(out.truncated).toBe(true);
    expect(out.originalChars).toBeGreaterThan(2_000);
    expect(out.preview.length).toBeLessThanOrEqual(1_000);
  });

  it("builds the trace shape required by rules.md §3.5", () => {
    const trace = buildTrace({
      endpoint: `/v1/dex/security/detail?address=0xabc&apikey=${FAKE_CMC_KEY}`,
      method: "GET",
      authMode: "startup-key",
      httpStatus: 200,
      latencyMs: 184,
      cacheHit: false,
      payload: { headers: { "x-cmc_pro_api_key": FAKE_CMC_KEY }, data: [1] },
      now: () => new Date("2026-11-28T00:00:00.000Z"),
    });
    expect(Object.keys(trace).sort()).toEqual(
      ["authMode", "cacheHit", "endpoint", "httpStatus", "latencyMs", "method", "sanitizedPayload", "timestamp"].sort(),
    );
    expect(trace.timestamp).toBe("2026-11-28T00:00:00.000Z");
    expect(JSON.stringify(trace)).not.toContain(FAKE_CMC_KEY);
  });
});
