import { getAddress } from "viem";
import { describe, expect, it, vi } from "vitest";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import { checkRateLimit, MemoryCounterStore } from "@/lib/rate-limit";
import { fixtureDeps } from "@/test/api-deps";
import { ATTEST_BODY_MAX_BYTES, ATTEST_RATE_LIMIT, ATTEST_ROUTE_LIMIT, handleAttest } from "./attest";
import { clientIp, readJsonBody } from "./http";

const MWETH = baseSepoliaAddresses.mWETH as string;
const USER = getAddress("0x1111111111111111111111111111111111111111");
const post = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/attest", { method: "POST", headers: { "content-type": "application/json", ...headers }, body });
const valid = JSON.stringify({ user: USER, tokenOut: MWETH });

describe("client IP trust", () => {
  it("never believes a client-written x-forwarded-for unless told how many proxies sit in front", () => {
    const spoofed = new Request("http://x", { headers: { "x-forwarded-for": "9.9.9.9, 1.2.3.4" } });
    expect(clientIp(spoofed, 0)).toBe("unknown");
  });

  it("takes the hop the nearest trusted proxy appended, not the leftmost one the client wrote", () => {
    const chain = "6.6.6.6, 7.7.7.7, 203.0.113.50";
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": chain } }), 1)).toBe("203.0.113.50");
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": chain } }), 2)).toBe("7.7.7.7");
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "198.51.100.4" } }), 3)).toBe("unknown");
  });

  it("prefers a platform header and rejects values that are not IP addresses", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-vercel-forwarded-for": "203.0.113.8", "x-forwarded-for": "6.6.6.6" } }), 1)).toBe("203.0.113.8");
    expect(clientIp(new Request("http://x", { headers: { "x-vercel-forwarded-for": "<script>alert(1)</script>" } }), 0)).toBe("unknown");
    expect(clientIp(new Request("http://x", { headers: { "cf-connecting-ip": "2001:db8::1" } }), 0)).toBe("2001:db8::1");
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "not-an-ip, still-not" } }), 1)).toBe("unknown");
  });

  it("holds the per-IP limit when every request spoofs a new x-forwarded-for", async () => {
    const store = new MemoryCounterStore();
    const deps = fixtureDeps({ rateLimit: async (scope, identifier, limit, windowSec) => checkRateLimit({ store, scope, identifier, limit, windowSec }) });
    let blockedAt = 0;
    for (let i = 1; i <= ATTEST_RATE_LIMIT.limit + 3; i += 1) {
      const response = await handleAttest(post(valid, { "x-forwarded-for": `198.51.100.${i}` }), deps);
      if (response.status === 429 && blockedAt === 0) blockedAt = i;
    }
    expect(blockedAt).toBe(ATTEST_RATE_LIMIT.limit + 1); // the spoofed addresses all share the "unknown" bucket
  });

  it("caps the whole route even when a caller presents a new platform IP each time", async () => {
    const store = new MemoryCounterStore();
    const deps = fixtureDeps({ rateLimit: async (scope, identifier, limit, windowSec) => checkRateLimit({ store, scope, identifier, limit, windowSec }) });
    let blockedAt = 0;
    for (let i = 1; i <= ATTEST_ROUTE_LIMIT.limit + 2; i += 1) {
      const ip = `10.${Math.floor(i / 250)}.${i % 250}.1`;
      const response = await handleAttest(post(valid, { "x-vercel-forwarded-for": ip }), deps);
      if (response.status === 429 && blockedAt === 0) blockedAt = i;
    }
    expect(blockedAt).toBe(ATTEST_ROUTE_LIMIT.limit + 1);
  }, 60_000);
});

describe("request bodies", () => {
  it("rejects an oversized body with 413 before parsing it", async () => {
    const big = JSON.stringify({ user: USER, tokenOut: MWETH, pad: "x".repeat(ATTEST_BODY_MAX_BYTES) });
    const response = await handleAttest(post(big), fixtureDeps());
    expect(response.status).toBe(413);
  });

  it("enforces the cap on the stream even when Content-Length is missing or lies", async () => {
    const lying = new Request("http://x", { method: "POST", headers: { "content-type": "application/json", "content-length": "10" }, body: "[" + "1,".repeat(5_000) + "1]" });
    await expect(readJsonBody(lying, 1_000)).rejects.toMatchObject({ code: "PAYLOAD_TOO_LARGE" });
  });

  it("requires application/json so a cross-site form post cannot reach a handler", async () => {
    const form = new Request("http://x", { method: "POST", headers: { "content-type": "text/plain" }, body: valid });
    const response = await handleAttest(form, fixtureDeps());
    expect(response.status).toBe(415);
    const noType = new Request("http://x", { method: "POST", body: valid });
    expect((await handleAttest(noType, fixtureDeps())).status).toBe(415);
  });

  it("answers 400, never 500, for empty, truncated or non-UTF-8 bodies", async () => {
    for (const body of ["", "{", "null", "[]", '{"user":']) {
      expect((await handleAttest(post(body), fixtureDeps())).status, JSON.stringify(body)).toBe(400);
    }
    const bad = new Request("http://x", { method: "POST", headers: { "content-type": "application/json" }, body: new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]) });
    expect((await handleAttest(bad, fixtureDeps())).status).toBe(400);
  });

  it("rejects non-checksummed mixed-case addresses and unknown fields", async () => {
    const flipped = MWETH.replace(/[a-f]/, (c) => c.toUpperCase());
    const mixed = flipped === MWETH ? MWETH.replace(/[A-F]/, (c) => c.toLowerCase()) : flipped;
    expect((await handleAttest(post(JSON.stringify({ user: USER, tokenOut: mixed })), fixtureDeps())).status).toBe(400);
    expect((await handleAttest(post(JSON.stringify({ user: USER, tokenOut: MWETH, admin: true })), fixtureDeps())).status).toBe(400);
    expect((await handleAttest(post(JSON.stringify({ user: "0x" + "g".repeat(40), tokenOut: MWETH })), fixtureDeps())).status).toBe(400);
  });
});

describe("hardening spy", () => {
  it("never reaches the upstream fetch for a rejected request", async () => {
    const deps = fixtureDeps();
    const response = await handleAttest(post("{"), deps);
    expect(response.status).toBe(400);
    expect(deps.fetchedPaths).toEqual([]);
    expect(vi.isMockFunction(fetch)).toBe(false);
  });
});
