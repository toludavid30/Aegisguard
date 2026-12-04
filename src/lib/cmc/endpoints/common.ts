import "server-only";
import { isAddress } from "viem";
import { z } from "zod";
import { ApiError } from "@/lib/errors";
import { statusSchema } from "@/lib/cmc/client";

/** CMC platform slug/name used by the DEX endpoints for Base Mainnet (rules.md §3.3). */
export const CMC_PLATFORM_BASE = "base";

/** A decimal number CMC sends as a string, for example `"29.3077832600"`. Rejects empty and non-finite values. */
export const numericString = z
  .string()
  .refine((value) => value.trim() !== "" && Number.isFinite(Number(value)), "expected a numeric string")
  .transform(Number);

export const responseEnvelope = <T extends z.ZodTypeAny>(data: T) => z.object({ data, status: statusSchema });

/** Lower-cases and validates an EVM address so cache keys and upstream calls are canonical. */
export function normalizeAddress(address: string): string {
  if (!isAddress(address, { strict: false })) {
    throw new ApiError("VALIDATION", "Token address is not a valid EVM address");
  }
  return address.toLowerCase();
}
