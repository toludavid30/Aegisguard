import type { Address } from "viem";
import { attestResponseSchema, type AttestResponse } from "./attestation";

export class AttestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** True when the server refused because CMC data was unavailable (fail closed, HTTP 503). */
    readonly failClosed: boolean,
  ) {
    super(message);
    this.name = "AttestError";
  }
}

/**
 * Fetches a fresh signed attestation. Never cached, never reused: call it immediately before the wallet prompt
 * (rules.md §4.3). The server also sends `Cache-Control: no-store`.
 */
export async function fetchAttestation(input: { user: Address; tokenOut: Address }, fetchImpl: typeof fetch = fetch): Promise<AttestResponse> {
  const response = await fetchImpl("/api/attest", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (body as { error?: { message?: string; failClosed?: boolean } } | null)?.error;
    throw new AttestError(error?.message ?? `Attestation request failed (HTTP ${response.status})`, response.status, error?.failClosed ?? false);
  }
  const parsed = attestResponseSchema.safeParse(body);
  if (!parsed.success) throw new AttestError("The attestation response was malformed", response.status, false);
  return parsed.data;
}
