import { baseSepolia } from "viem/chains";
import { describe, expect, it } from "vitest";
import { executionTransport, PUBLIC_BASE_SEPOLIA_RPC, RECEIPT_POLL_MS } from "./transport";

interface Inner { value?: { url?: string; batch?: unknown }; config: { retryCount?: number; timeout?: number; retryDelay?: number } }
const urlsOf = (dedicated?: string) => {
  const transport = executionTransport(dedicated)({ chain: baseSepolia });
  const inner = (transport.value as unknown as { transports: Inner[] }).transports;
  return { transport, inner };
};

describe("executionTransport", () => {
  it("puts the dedicated endpoint first and the shared public one second", () => {
    const { inner } = urlsOf("https://dedicated.example/key");
    expect(inner.map((t) => t.value?.url)).toEqual(["https://dedicated.example/key", PUBLIC_BASE_SEPOLIA_RPC]);
  });

  it("does not list the public endpoint twice, and works with only the public one", () => {
    expect(urlsOf(PUBLIC_BASE_SEPOLIA_RPC).inner).toHaveLength(1);
    expect(urlsOf(undefined).inner.map((t) => t.value?.url)).toEqual([PUBLIC_BASE_SEPOLIA_RPC]);
    expect(urlsOf("").inner).toHaveLength(1);
  });

  it("retries twice with a short delay, gives up after 10 seconds, and does not re-rank endpoints", () => {
    const { transport, inner } = urlsOf("https://dedicated.example/key");
    for (const t of inner) expect(t.config).toMatchObject({ retryCount: 2, retryDelay: 400, timeout: 10_000 });
    expect(transport.config.retryCount).toBe(2);
    expect((transport.value as unknown as { rank?: unknown }).rank).toBeUndefined();
  });

  it("polls receipts no faster than every two seconds", () => {
    expect(RECEIPT_POLL_MS).toBeGreaterThanOrEqual(2_000);
  });
});
