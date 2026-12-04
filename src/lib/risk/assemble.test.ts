import { describe, expect, it } from "vitest";
import type { Holder } from "@/lib/cmc/endpoints/holdersList";
import type { LiquidationTotals } from "@/lib/cmc/endpoints/liquidations";
import { ApiError } from "@/lib/errors";
import { FIXTURES, loadHolders, loadLiquidations, loadPools, loadSecurity } from "@/test/cmc-loaders";
import { type AssembleInput, assembleRisk, type Source } from "./assemble";
import { FLAGS } from "./flags";
import { UINT64_MAX } from "./scale";

const ok = <T>(data: T): Source<T> => ({ ok: true, data });
const holder = (percent: number, tags: string[] = [], address = `0x${Math.round(percent * 1000).toString(16).padStart(40, "0")}`): Holder => ({
  address,
  percent,
  tags,
});

async function real(name: "weth" | "koodog"): Promise<AssembleInput> {
  return {
    holders: ok(await loadHolders(FIXTURES.holders[name])),
    dev: ok(await loadHolders(FIXTURES.holders.empty)),
    sniper: ok(await loadHolders(FIXTURES.holders.empty)),
    security: ok(await loadSecurity(FIXTURES.security[name])),
    pools: ok(await loadPools(FIXTURES.pools[name])),
    liquidations: ok(await loadLiquidations()),
  };
}

const liquidations = (total1hUsd: number): Source<LiquidationTotals> =>
  ok({ total1hUsd, long1hUsd: 0, short1hUsd: 0, total4hUsd: 0, total24hUsd: 0 });

describe("assembleRisk on real CMC fixtures", () => {
  it("Preset A (WETH): clean flags, deep pool, NORMAL regime, both concentration numbers exposed", async () => {
    const result = await real("weth").then(assembleRisk);
    expect(result.failClosed).toBe(false);
    expect(result.metrics.criticalRiskFlags).toBe(0);
    expect(result.metrics.poolLiquidityUsd).toBeGreaterThan(90_000_000n);
    expect(result.regime).toBe("NORMAL");
    expect(result.metrics.devSniperBps).toBe(0);
    expect(result.concentration?.rawTop10Pct).toBeGreaterThan(result.concentration?.nonContractTop10Pct ?? 0);
    expect(result.metrics.top10Bps).toBeLessThan(4500); // passes the 45% default once contracts are excluded
    expect(result.metrics.safetyScore).toBeGreaterThanOrEqual(60);
    expect(result.breakdown?.score).toBe(result.metrics.safetyScore);
  });

  it("Preset B (KOODOG): upgradeable flag, thin pool, heavy concentration, low score", async () => {
    const result = await real("koodog").then(assembleRisk);
    expect(result.failClosed).toBe(false);
    expect(result.metrics.criticalRiskFlags).toBe(FLAGS.PROXY_UPGRADEABLE);
    expect(result.metrics.poolLiquidityUsd).toBeLessThan(50_000n);
    expect(result.metrics.top10Bps).toBeGreaterThan(4500);
    expect(result.metrics.safetyScore).toBeLessThan(60);
  });

  it("uses the deepest pool, floored to whole dollars", async () => {
    const result = await real("koodog").then(assembleRisk);
    expect(result.metrics.poolLiquidityUsd).toBe(7273n); // 7273.98511 floored
  });
});

describe("assembleRisk fail-closed behaviour (rules.md §2.3)", () => {
  it("sets 0x80, zero score and worst-case metrics when the token has no security scan", async () => {
    const input = { ...(await real("weth")), security: ok(await loadSecurity(FIXTURES.security.brett)) };
    const result = assembleRisk(input);
    expect(result.failClosed).toBe(true);
    expect(result.metrics.criticalRiskFlags & FLAGS.DATA_UNAVAILABLE).toBe(FLAGS.DATA_UNAVAILABLE);
    expect(result.metrics.safetyScore).toBe(0);
    expect(result.breakdown).toBeNull();
    expect(result.reasons.join(" ")).toMatch(/security scan/);
  });

  it("fails closed with worst-case concentration when CMC percentages are implausible", async () => {
    const input = { ...(await real("weth")), holders: ok([holder(105.5), holder(40)]) };
    const result = assembleRisk(input);
    expect(result.failClosed).toBe(true);
    expect(result.metrics.top10Bps).toBe(10_000);
    expect(result.metrics.devSniperBps).toBe(10_000);
    expect(result.metrics.criticalRiskFlags & FLAGS.DATA_UNAVAILABLE).toBe(FLAGS.DATA_UNAVAILABLE);
  });

  it("fails closed when holders or pools come back empty", async () => {
    const noHolders = assembleRisk({ ...(await real("weth")), holders: ok([]) });
    expect(noHolders.failClosed).toBe(true);
    expect(noHolders.metrics.top10Bps).toBe(10_000);

    const noPools = assembleRisk({ ...(await real("weth")), pools: ok([]) });
    expect(noPools.failClosed).toBe(true);
    expect(noPools.metrics.poolLiquidityUsd).toBe(0n);
  });

  it("aborts with a 503-class ApiError when a required endpoint failed, instead of defaulting", async () => {
    const upstream = new ApiError("UPSTREAM_4XX", "plan", { endpoint: "/v1/dex/security/detail", httpStatus: 403, upstreamCode: "1006" });
    for (const key of ["holders", "dev", "sniper", "security", "pools", "liquidations"] as const) {
      const input = { ...(await real("weth")), [key]: { ok: false, error: upstream } as Source<never> };
      try {
        assembleRisk(input);
        throw new Error("expected assembleRisk to throw");
      } catch (error) {
        expect(error).toBeInstanceOf(ApiError);
        const apiError = error as ApiError;
        expect(apiError.code).toBe("UPSTREAM_4XX");
        expect(apiError.message).toContain(key);
        expect(apiError.details.upstreamCode).toBe("1006");
      }
    }
  });

  it("reports unknown failures as upstream errors and lists every failed source", async () => {
    const input = {
      ...(await real("weth")),
      pools: { ok: false, error: new Error("boom") } as Source<never>,
      liquidations: { ok: false, error: "weird" } as Source<never>,
    };
    expect(() => assembleRisk(input)).toThrowError(/pools, liquidations/);
  });
});

describe("assembleRisk macro handling", () => {
  it("rounds stress UP so 149,999,999.2 becomes CASCADE_HALT", async () => {
    const result = assembleRisk({ ...(await real("weth")), liquidations: liquidations(149_999_999.2) });
    expect(result.metrics.macroLiq1hUsd).toBe(150_000_000n);
    expect(result.regime).toBe("CASCADE_HALT");
  });

  it("is ELEVATED at 149,999,999 and CASCADE_HALT at exactly 150,000,000", async () => {
    expect(assembleRisk({ ...(await real("weth")), liquidations: liquidations(149_999_999) }).regime).toBe("ELEVATED");
    expect(assembleRisk({ ...(await real("weth")), liquidations: liquidations(150_000_000) }).regime).toBe("CASCADE_HALT");
  });

  it("applies the macro penalty to the score", async () => {
    const calm = assembleRisk({ ...(await real("weth")), liquidations: liquidations(1_000_000) });
    const halted = assembleRisk({ ...(await real("weth")), liquidations: liquidations(200_000_000) });
    expect(calm.metrics.safetyScore - halted.metrics.safetyScore).toBe(20);
  });

  it("clamps absurd liquidation totals to uint64", async () => {
    const result = assembleRisk({ ...(await real("weth")), liquidations: liquidations(1e30) });
    expect(result.metrics.macroLiq1hUsd).toBe(UINT64_MAX);
  });
});

describe("assembleRisk dev and sniper cohorts", () => {
  it("rounds the combined share up to basis points and counts duplicate wallets once", async () => {
    const result = assembleRisk({
      ...(await real("weth")),
      dev: ok([holder(4.1, ["tag_dev"], "0xaaaa")]),
      sniper: ok([holder(4.1, ["tag_sniper"], "0xAAAA"), holder(6.7999, ["tag_sniper"], "0xbbbb")]),
    });
    expect(result.devSniperPct).toBeCloseTo(10.8999, 6);
    expect(result.metrics.devSniperBps).toBe(1090);
  });
});
