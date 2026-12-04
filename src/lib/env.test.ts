import { describe, expect, it } from "vitest";
import { parseServerEnv } from "./env";

const FAKE_PK = `0x${"cd".repeat(32)}`;
const base = {
  CMC_PRO_API_KEY: "test-cmc-key-value",
  RELAYER_PRIVATE_KEY: FAKE_PK,
  BASE_SEPOLIA_RPC_URL: "https://rpc.example.test",
} as unknown as NodeJS.ProcessEnv;

describe("parseServerEnv", () => {
  it("accepts a minimal valid development environment", () => {
    const env = parseServerEnv({ ...base, NODE_ENV: "development" });
    expect(env.BASE_SEPOLIA_RPC_URL).toBe("https://rpc.example.test");
  });

  it("defaults STREAM_MODE to auto and rejects unknown modes", () => {
    expect(parseServerEnv({ ...base, NODE_ENV: "development" }).STREAM_MODE).toBe("auto");
    expect(parseServerEnv({ ...base, NODE_ENV: "development", STREAM_MODE: "poll" } as unknown as NodeJS.ProcessEnv).STREAM_MODE).toBe("poll");
    expect(() => parseServerEnv({ ...base, STREAM_MODE: "sockets" } as unknown as NodeJS.ProcessEnv)).toThrow(/STREAM_MODE/);
  });

  it("treats empty strings as unset and names every missing variable", () => {
    const run = () =>
      parseServerEnv({ CMC_PRO_API_KEY: "", RELAYER_PRIVATE_KEY: "" } as unknown as NodeJS.ProcessEnv);
    expect(run).toThrow(/CMC_PRO_API_KEY: is required/);
    expect(run).toThrow(/RELAYER_PRIVATE_KEY: is required/);
    expect(run).toThrow(/BASE_SEPOLIA_RPC_URL: is required/);
  });

  it("never includes a rejected value in the error", () => {
    const bad = "not-a-key-SUPERSECRETVALUE";
    let message = "";
    try {
      parseServerEnv({ ...base, RELAYER_PRIVATE_KEY: bad });
    } catch (error) {
      message = error instanceof Error ? error.message : "";
    }
    expect(message).toContain("RELAYER_PRIVATE_KEY");
    expect(message).not.toContain("SUPERSECRETVALUE");
  });

  it("reads TRUSTED_PROXY_HOPS as a small non-negative integer that defaults to ignoring x-forwarded-for", () => {
    expect(parseServerEnv({ ...base }).TRUSTED_PROXY_HOPS).toBe(0);
    expect(parseServerEnv({ ...base, TRUSTED_PROXY_HOPS: "2" }).TRUSTED_PROXY_HOPS).toBe(2);
    expect(() => parseServerEnv({ ...base, TRUSTED_PROXY_HOPS: "-1" })).toThrow(/TRUSTED_PROXY_HOPS/);
    expect(() => parseServerEnv({ ...base, TRUSTED_PROXY_HOPS: "1.5" })).toThrow(/TRUSTED_PROXY_HOPS/);
    expect(() => parseServerEnv({ ...base, TRUSTED_PROXY_HOPS: "99" })).toThrow(/TRUSTED_PROXY_HOPS/);
  });

  it("defaults AGENT_AUDITS_PER_HOUR to 10 and bounds it", () => {
    expect(parseServerEnv({ ...base }).AGENT_AUDITS_PER_HOUR).toBe(10);
    expect(parseServerEnv({ ...base, AGENT_AUDITS_PER_HOUR: "25" }).AGENT_AUDITS_PER_HOUR).toBe(25);
    expect(() => parseServerEnv({ ...base, AGENT_AUDITS_PER_HOUR: "0" })).toThrow(/AGENT_AUDITS_PER_HOUR/);
    expect(() => parseServerEnv({ ...base, AGENT_AUDITS_PER_HOUR: "5000" })).toThrow(/AGENT_AUDITS_PER_HOUR/);
  });

  it("defaults the shared CoinMarketCap budget to 80% of the measured plan and rejects a soft cap above the hard cap", () => {
    const env = parseServerEnv({ ...base });
    expect(env).toMatchObject({ CMC_MAX_CALLS_PER_MIN: 480, CMC_AGENT_SHARE: 0.4, CMC_MONTHLY_CREDIT_SOFT_CAP: 360_000, CMC_MONTHLY_CREDIT_HARD_CAP: 450_000 });
    expect(parseServerEnv({ ...base, CMC_MAX_CALLS_PER_MIN: "40" }).CMC_MAX_CALLS_PER_MIN).toBe(40);
    expect(() => parseServerEnv({ ...base, CMC_AGENT_SHARE: "1.5" })).toThrow(/CMC_AGENT_SHARE/);
    expect(() => parseServerEnv({ ...base, CMC_MONTHLY_CREDIT_SOFT_CAP: "500", CMC_MONTHLY_CREDIT_HARD_CAP: "400" })).toThrow(/CMC_MONTHLY_CREDIT_SOFT_CAP/);
  });

  it("refuses to ship the private RPC key to browsers as the public one", () => {
    const rpc = "https://rpc.example.test";
    expect(() => parseServerEnv({ ...base, NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL: rpc })).toThrow(/separate key/);
    expect(parseServerEnv({ ...base, NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL: "https://public-key.example.test" }).NEXT_PUBLIC_BASE_SEPOLIA_RPC_URL).toBe("https://public-key.example.test");
  });

  it("lets only the explicit end-to-end flag run production without Upstash", () => {
    expect(() => parseServerEnv({ ...base, NODE_ENV: "production", AEGIS_E2E_VOLATILE_STORES: "true" })).toThrow(/Upstash/);
    expect(() => parseServerEnv({ ...base, NODE_ENV: "production", AEGIS_E2E_VOLATILE_STORES: "1" })).not.toThrow();
  });

  it("requires Upstash in production and both halves together", () => {
    expect(() => parseServerEnv({ ...base, NODE_ENV: "production" })).toThrow(/Upstash/);
    expect(() =>
      parseServerEnv({ ...base, UPSTASH_REDIS_REST_URL: "https://redis.example.test" }),
    ).toThrow(/UPSTASH_REDIS_REST_TOKEN/);
    const env = parseServerEnv({
      ...base,
      NODE_ENV: "production",
      UPSTASH_REDIS_REST_URL: "https://redis.example.test",
      UPSTASH_REDIS_REST_TOKEN: "token-value",
    });
    expect(env.NODE_ENV).toBe("production");
  });
});
