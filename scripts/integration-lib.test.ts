import { describe, expect, it } from "vitest";
import { findLeaks, percentile, secretValues } from "./integration-lib";

describe("percentile", () => {
  it("uses nearest rank", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(percentile(twenty, 50)).toBe(10);
    expect(percentile(twenty, 95)).toBe(19);
    expect(percentile(twenty, 100)).toBe(20);
    expect(percentile([7], 95)).toBe(7);
  });
  it("does not depend on input order and rejects an empty list", () => {
    expect(percentile([5, 1, 3], 50)).toBe(3);
    expect(() => percentile([], 95)).toThrow(/empty/);
  });
});

describe("secretValues and findLeaks", () => {
  const env = { CMC_PRO_API_KEY: "abcd1234efgh5678", BASE_SEPOLIA_RPC_URL: "https://rpc.example.test/tok-123456", RELAYER_PRIVATE_KEY: "short" };
  const secrets = secretValues(env);

  it("keeps only long-enough set values", () => {
    expect(secrets.map((s) => s.name)).toEqual(["CMC_PRO_API_KEY", "BASE_SEPOLIA_RPC_URL"]);
  });
  it("reports names, never values", () => {
    const leaks = findLeaks(`{"x":"${env.CMC_PRO_API_KEY}"}`, secrets);
    expect(leaks).toEqual(["CMC_PRO_API_KEY"]);
    expect(JSON.stringify(leaks)).not.toContain(env.CMC_PRO_API_KEY);
  });
  it("catches header names and key-shaped values", () => {
    expect(findLeaks("X-CMC_PRO_API_KEY: x", secrets)).toContain("x-cmc_pro_api_key header name");
    expect(findLeaks(`private key ${"0x" + "ab".repeat(32)}`, secrets)).toContain("private-key shaped value");
  });
  it("passes a clean body, including ordinary transaction hashes", () => {
    expect(findLeaks(`{"hash":"${"0x" + "cd".repeat(32)}","score":100}`, secrets)).toEqual([]);
  });
});
