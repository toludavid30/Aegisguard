import { fallback, http, type FallbackTransport } from "viem";

/** The free public Base Sepolia endpoint. It is shared by everyone, so it is the fallback and never the first choice. */
export const PUBLIC_BASE_SEPOLIA_RPC = "https://sepolia.base.org";

/** How often a receipt is checked while a transaction is pending. Base Sepolia blocks take about 2 seconds. */
export const RECEIPT_POLL_MS = 2_000;

/**
 * Base Sepolia transport used everywhere (the browser's wagmi config, the agent wallet and the server client):
 * the dedicated endpoint first, the public one only if it fails. Requests made in the same tick are batched into one
 * JSON-RPC call, a failed request is retried twice with a short delay, and nothing waits longer than 10 seconds.
 */
export function executionTransport(dedicatedUrl?: string): FallbackTransport {
  const options = { batch: true, retryCount: 2, retryDelay: 400, timeout: 10_000 } as const;
  const urls = [...new Set([dedicatedUrl, PUBLIC_BASE_SEPOLIA_RPC].filter((url): url is string => typeof url === "string" && url.length > 0))];
  return fallback(
    urls.map((url) => http(url, options)),
    { rank: false, retryCount: 2 },
  );
}
