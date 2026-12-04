import { afterEach, describe, expect, it, vi } from "vitest";
import { getAddress, recoverTypedDataAddress, type Hex } from "viem";
import { baseSepoliaAddresses } from "@/lib/contracts/addresses";
import { attestationDomain, attestationTypedData, deserializeAttestation, hashAttestation, type SerializedAttestation } from "@/lib/risk/eip712";
import securityBrett from "@/lib/cmc/__fixtures__/security.brett-no-coverage.json";
import { ApiError } from "@/lib/errors";
import { jsonResponse } from "@/test/fake-fetch";
import { fixtureDeps, KOODOG_MAINNET, NOW_MS, WETH_MAINNET } from "@/test/api-deps";
import { handleAttest, ATTEST_RATE_LIMIT, MAX_ATTESTATION_AGE_SEC } from "./attest";
import { clientIp, errorResponse, LatencyTracker } from "./http";
import { handleRadar } from "./radar";
import { handleRegime } from "./regime";

const MWETH = baseSepoliaAddresses.mWETH as `0x${string}`;
const MDEGEN = baseSepoliaAddresses.mDEGEN as `0x${string}`;
const MUSDC = baseSepoliaAddresses.mUSDC as `0x${string}`;
const USER = getAddress("0x1111111111111111111111111111111111111111");

const radarRequest = (token: string) => new Request(`http://localhost/api/radar?token=${encodeURIComponent(token)}`);
const attestRequest = (body: unknown, raw?: string) =>
  new Request("http://localhost/api/attest", {
    method: "POST",
    headers: { "content-type": "application/json", "x-vercel-forwarded-for": "203.0.113.9, 10.0.0.1" },
    body: raw ?? JSON.stringify(body),
  });

async function json(response: Response): Promise<Record<string, any>> { // eslint-disable-line @typescript-eslint/no-explicit-any
  return (await response.json()) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
}

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/radar", () => {
  it("returns the X-Ray, macro, score and a trace per CMC call for the clean preset", async () => {
    const response = await handleRadar(radarRequest("WETH"), fixtureDeps());
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.dataSourceChain).toBe("base-mainnet");
    expect(body.executionChain).toBe("base-sepolia");
    expect(body.token.symbol).toBe("WETH");
    expect(body.risk.safetyScore).toBe(100);
    expect(body.risk.flags.names).toEqual([]);
    expect(body.macro.regime).toBe("NORMAL");
    // Safeguard 2 (D11): both top-10 figures and the excluded share reach the client.
    expect(body.xray.concentration.rawTop10Pct).toBeGreaterThan(body.xray.concentration.nonContractTop10Pct);
    expect(body.xray.concentration.excludedContractPct).toBeGreaterThan(0);
    expect(body.xray.holders[0]).toHaveProperty("isTaggedContract");
    expect(body.risk.attested.macroLiq1hUsd).toMatch(/^\d+$/);
    // 3 holder lists + security + pools + liquidations; tag_count is plan-restricted on this key.
    expect(body.inspectorTrace).toHaveLength(6);
    expect(body.xray.cohortCounts).toBeNull();
    for (const trace of body.inspectorTrace) {
      expect(trace).toMatchObject({ authMode: "startup-key", httpStatus: 200 });
    }
  });

  it("flags the risky preset (upgradeable contract, thin pool, concentrated holders)", async () => {
    const body = await json(await handleRadar(radarRequest(KOODOG_MAINNET), fixtureDeps()));
    expect(body.risk.flags.names).toContain("PROXY_UPGRADEABLE");
    expect(body.risk.safetyScore).toBeLessThan(60);
    expect(Number(body.risk.attested.poolLiquidityUsd)).toBeLessThan(50_000);
  });

  it("rejects bad input with 400: missing, unknown and non-target tokens", async () => {
    for (const request of [new Request("http://localhost/api/radar"), radarRequest("NOPE"), radarRequest("USDC")]) {
      const response = await handleRadar(request, fixtureDeps());
      expect(response.status).toBe(400);
      expect((await json(response)).error.code).toBe("VALIDATION");
    }
  });

  it("answers 503 with diagnostics, not a silent pass, when a required endpoint fails", async () => {
    const deps = fixtureDeps({ routes: { "GET /v1/dex/security/detail": () => jsonResponse({}, 500) } });
    const response = await handleRadar(radarRequest("WETH"), deps);
    const body = await json(response);
    expect(response.status).toBe(503);
    expect(body.error.failClosed).toBe(true);
    expect(body.error.code).toBe("UPSTREAM_5XX");
    expect(body.error.message).toContain("security");
    expect(body).not.toHaveProperty("risk");
  });

  it("answers 429 with Retry-After when the caller is rate limited", async () => {
    const deps = fixtureDeps({ rateLimit: async () => ({ allowed: false, remaining: 0, resetSec: 17 }) });
    const response = await handleRadar(radarRequest("WETH"), deps);
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("17");
  });
});

describe("POST /api/attest", () => {
  it("signs a fresh attestation the verifier would accept", async () => {
    const deps = fixtureDeps({ nonce: 7n });
    const response = await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), deps);
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const attestation = body.attestation as SerializedAttestation;
    expect(attestation.nonce).toBe("7");
    expect(attestation.issuedAt).toBe(String(Math.floor(NOW_MS / 1000)));
    expect(body.expiresAt).toBe(String(Math.floor(NOW_MS / 1000) + MAX_ATTESTATION_AGE_SEC));
    expect(attestation.macroLiq1hUsd).toMatch(/^\d+$/);
    expect(body.executionChain).toBe("base-sepolia");

    const domain = attestationDomain(84532, baseSepoliaAddresses.CMCRiskVerifier as `0x${string}`);
    const message = deserializeAttestation(attestation);
    expect(body.digest).toBe(hashAttestation(domain, message));
    const recovered = await recoverTypedDataAddress({ ...attestationTypedData(domain, message), signature: body.signature as Hex });
    expect(recovered).toBe(body.relayer);
  });

  it("binds the attestation to the registry mapping: mWETH uses WETH data, mDEGEN uses KOODOG data", async () => {
    const deps = fixtureDeps();
    const weth = await json(await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), deps));
    const degen = await json(await handleAttest(attestRequest({ user: USER, tokenOut: MDEGEN }), deps));
    expect(weth.attestation.criticalRiskFlags).toBe(0);
    expect(degen.attestation.criticalRiskFlags).toBe(0x10);
    expect(degen.attestation.safetyScore).toBeLessThan(weth.attestation.safetyScore);
    expect(deps.fetchedPaths.some((path) => path.includes("security"))).toBe(true);
  });

  it("still signs when CMC has no security scan, with 0x80 and score 0, so the vault reverts on-chain", async () => {
    const deps = fixtureDeps({ routes: { "GET /v1/dex/security/detail": () => jsonResponse(securityBrett) } });
    const body = await json(await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), deps));
    expect(body.attestation.criticalRiskFlags & 0x80).toBe(0x80);
    expect(body.attestation.safetyScore).toBe(0);
    expect(body.risk.failClosed).toBe(true);
  });

  it("returns 400 for invalid JSON, bad addresses, bad checksums, extra fields and unregistered tokens", async () => {
    const deps = fixtureDeps();
    const lower = MWETH.toLowerCase() as `0x${string}`;
    const badChecksum = `${MWETH.slice(0, 2)}${MWETH.slice(2).replace(/[a-f]/, (c) => c.toUpperCase()).replace(/[A-F]/, (c) => c.toLowerCase())}`;
    const cases: Array<[string, Request]> = [
      ["invalid JSON", attestRequest(undefined, "{not json")],
      ["bad user", attestRequest({ user: "0x123", tokenOut: MWETH })],
      ["missing tokenOut", attestRequest({ user: USER })],
      ["extra field", attestRequest({ user: USER, tokenOut: MWETH, relayer: USER })],
      ["unregistered token", attestRequest({ user: USER, tokenOut: "0x2222222222222222222222222222222222222222" })],
      ["swap input token", attestRequest({ user: USER, tokenOut: MUSDC })],
    ];
    for (const [label, request] of cases) {
      const response = await handleAttest(request, deps);
      expect(response.status, label).toBe(400);
    }
    // all-lowercase is accepted and normalised; a corrupted mixed-case checksum is not
    expect((await handleAttest(attestRequest({ user: USER.toLowerCase(), tokenOut: lower }), deps)).status).toBe(200);
    if (badChecksum !== MWETH) expect((await handleAttest(attestRequest({ user: USER, tokenOut: badChecksum }), deps)).status).toBe(400);
  });

  it("answers 503 and signs nothing when CMC or the nonce read fails", async () => {
    const cmcDown = await handleAttest(
      attestRequest({ user: USER, tokenOut: MWETH }),
      fixtureDeps({ routes: { "GET /v5/derivatives/liquidations/quotes/latest": () => jsonResponse({}, 503) } }),
    );
    expect(cmcDown.status).toBe(503);
    expect(await json(cmcDown)).not.toHaveProperty("signature");

    const nonceDown = await handleAttest(
      attestRequest({ user: USER, tokenOut: MWETH }),
      fixtureDeps({ nonce: () => Promise.reject(new Error("rpc down https://secret.example/rpc/abcdef")) }),
    );
    const body = await json(nonceDown);
    expect(nonceDown.status).toBe(503);
    expect(body.error.details.endpoint).toBe("base-sepolia:nonces");
    expect(JSON.stringify(body)).not.toContain("secret.example");
  });

  it("rate limits per IP using the first forwarded hop", async () => {
    const seen: Array<[string, string, number, number]> = [];
    const deps = fixtureDeps({
      rateLimit: async (scope, identifier, limit, windowSec) => {
        seen.push([scope, identifier, limit, windowSec]);
        return { allowed: false, remaining: 0, resetSec: 5 };
      },
    });
    const response = await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), deps);
    expect(response.status).toBe(429);
    expect(seen).toEqual([["attest", "203.0.113.9", ATTEST_RATE_LIMIT.limit, ATTEST_RATE_LIMIT.windowSec]]);
  });
});

describe("GET /api/regime", () => {
  it("returns the pill data from liquidations only", async () => {
    const deps = fixtureDeps();
    const body = await json(await handleRegime(new Request("http://localhost/api/regime"), deps));
    expect(body.macro.regime).toBe("NORMAL");
    expect(body.topAssets.length).toBeGreaterThan(0);
    expect(body.inspectorTrace).toHaveLength(2);
    expect(deps.fetchedPaths.every((path) => path.includes("liquidations"))).toBe(true);
  });

  it("keeps the regime when the per-asset breakdown fails", async () => {
    const deps = fixtureDeps({ routes: { "GET /v5/derivatives/liquidations/cryptocurrency/list/latest": () => jsonResponse({}, 500) } });
    const body = await json(await handleRegime(new Request("http://localhost/api/regime"), deps));
    expect(body.macro.regime).toBe("NORMAL");
    expect(body.topAssets).toBeNull();
  });

  it("fails with 503 when the global liquidation total is unavailable", async () => {
    const deps = fixtureDeps({ routes: { "GET /v5/derivatives/liquidations/quotes/latest": () => jsonResponse({}, 500) } });
    expect((await handleRegime(new Request("http://localhost/api/regime"), deps)).status).toBe(503);
  });
});

describe("secrets never leave the server", () => {
  it("keeps env key values and the CMC key out of every response body", async () => {
    const envSecrets = {
      CMC_PRO_API_KEY: "c0ffee".repeat(5) + "ab",
      RELAYER_PRIVATE_KEY: `0x${"cd".repeat(32)}`,
      BASE_SEPOLIA_RPC_URL: "https://rpc.example.invalid/very-secret-token",
    };
    for (const [name, value] of Object.entries(envSecrets)) vi.stubEnv(name, value);

    const deps = fixtureDeps();
    const bodies = [
      await (await handleRadar(radarRequest("WETH"), deps)).text(),
      await (await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), deps)).text(),
      await (await handleRegime(new Request("http://localhost/api/regime"), deps)).text(),
      await (await handleRadar(radarRequest("NOPE"), deps)).text(),
    ];
    for (const body of bodies) {
      for (const value of [...Object.values(envSecrets), "test-key-not-real"]) expect(body).not.toContain(value);
      expect(body.toLowerCase()).not.toContain("x-cmc_pro_api_key");
    }
  });
});

describe("http helpers", () => {
  it("hides the message of unexpected errors", async () => {
    const response = errorResponse(new Error("db password is hunter2"), "/api/test");
    const text = await response.text();
    expect(response.status).toBe(500);
    expect(text).not.toContain("hunter2");
  });

  it("uses a platform-set header, ignores a spoofable x-forwarded-for by default, else 'unknown'", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-vercel-forwarded-for": "3.3.3.3" } }), 0)).toBe("3.3.3.3");
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } }), 0)).toBe("unknown");
    expect(clientIp(new Request("http://x"), 0)).toBe("unknown");
  });

  it("computes a nearest-rank p95 over a rolling window", () => {
    const tracker = new LatencyTracker(100);
    expect(tracker.p95()).toBeUndefined();
    for (let ms = 1; ms <= 100; ms += 1) tracker.record(ms);
    expect(tracker.p95()).toBe(95);
    tracker.record(10_000);
    expect(tracker.count).toBe(100);
    expect(tracker.p95()).toBe(96);
  });
});

void WETH_MAINNET;

describe("when the shared CoinMarketCap budget says no", () => {
  it("answers 503 RATE_BUDGET with Retry-After, signs nothing and never uses stale data", async () => {
    const deps = fixtureDeps({ gate: async () => { throw new ApiError("RATE_BUDGET", "The CoinMarketCap budget for this minute is used up", { retryAfterSec: 17 }); } });
    const sign = vi.fn();
    const guarded = { ...deps, signer: () => ({ ...deps.signer(), sign }) as unknown as ReturnType<typeof deps.signer> };
    const response = await handleAttest(attestRequest({ user: USER, tokenOut: MWETH }), guarded);
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("17");
    const body = await response.json();
    expect(body.error).toMatchObject({ code: "RATE_BUDGET", failClosed: true, details: { retryAfterSec: 17 } });
    expect(sign).not.toHaveBeenCalled();
    expect(body.signature).toBeUndefined();
    expect(deps.fetchedPaths).toEqual([]); // not one request reached CoinMarketCap
  });

  it("radar fails closed too, with no numbers", async () => {
    const deps = fixtureDeps({ gate: async () => { throw new ApiError("RATE_BUDGET", "used up", { retryAfterSec: 9 }); } });
    const response = await handleRadar(radarRequest("WETH"), deps);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("RATE_BUDGET");
  });
});
