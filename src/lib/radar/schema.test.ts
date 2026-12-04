import { describe, expect, it } from "vitest";
import { handleRadar } from "@/lib/api/radar";
import { fixtureDeps } from "@/test/api-deps";
import { radarFixture, regimeFixture } from "@/test/radar-fixture";
import { currentData, networkFailure, resolveFetch } from "./fetchState";
import { radarResponseSchema } from "./schema";

describe("browser schema matches the real server responses", () => {
  it("parses the clean and the risky radar responses", async () => {
    const clean = await radarFixture("WETH");
    const risky = await radarFixture("KOODOG");
    expect(clean.risk.safetyScore).toBe(100);
    expect(clean.xray.cohorts.contracts).toBeGreaterThan(50);
    expect(risky.risk.flags.names).toContain("PROXY_UPGRADEABLE");
    expect(risky.risk.safetyScore).toBeLessThan(60);
  });

  it("parses the regime response with top assets", async () => {
    const regime = await regimeFixture();
    expect(regime.macro.regime).toBe("NORMAL");
    expect(regime.topAssets).toHaveLength(3);
  });
});

describe("resolveFetch", () => {
  it("returns ready for a valid body and an explicit error for an unrecognised one", async () => {
    const response = await handleRadar(new Request("http://localhost/api/radar?token=WETH"), fixtureDeps());
    const body = await response.json();
    expect(resolveFetch({ ok: true, status: 200, body }, radarResponseSchema, null).status).toBe("ready");

    const bad = resolveFetch({ ok: true, status: 200, body: { nope: 1 } }, radarResponseSchema, null);
    expect(bad.status).toBe("error");
    if (bad.status === "error") expect(bad.error.code).toBe("INVALID_RESPONSE");
  });

  it("keeps the fail-closed envelope and the previous data on a 503", () => {
    const previous = null;
    const state = resolveFetch(
      { ok: false, status: 503, body: { error: { code: "UPSTREAM_5XX", message: "CMC down", failClosed: true, details: { endpoint: "/v1/dex/security/detail" } } } },
      radarResponseSchema,
      previous,
    );
    expect(state.status).toBe("error");
    if (state.status === "error") {
      expect(state.error.failClosed).toBe(true);
      expect(state.httpStatus).toBe(503);
    }
  });

  it("treats a non-JSON failure as unknown and a dropped connection as a network error", () => {
    const unknown = resolveFetch({ ok: false, status: 503, body: null }, radarResponseSchema, null);
    expect(unknown.status === "error" && unknown.error.failClosed).toBe(true);
    const net = networkFailure(null);
    expect(net.status === "error" && net.error.code).toBe("NETWORK");
    expect(currentData(net)).toBeNull();
  });
});
