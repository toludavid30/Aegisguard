import type { ZodType } from "zod";
import { apiErrorSchema, type ApiErrorBody } from "./schema";

export type FetchState<T> =
  | { status: "idle" }
  | { status: "loading"; previous: T | null }
  | { status: "ready"; data: T }
  | { status: "error"; error: ApiErrorBody; httpStatus: number; previous: T | null };

export const IDLE = { status: "idle" } as const;

/** Maps one `apiFetch` result to a state. A body that fails validation becomes an explicit error, never a guess. */
export function resolveFetch<T>(
  result: { ok: boolean; status: number; body: unknown },
  schema: ZodType<T>,
  previous: T | null,
): FetchState<T> {
  if (result.ok) {
    const parsed = schema.safeParse(result.body);
    if (parsed.success) return { status: "ready", data: parsed.data };
    return {
      status: "error",
      httpStatus: result.status,
      previous,
      error: { code: "INVALID_RESPONSE", message: "The server answered with a response this page does not recognise.", failClosed: true },
    };
  }
  const envelope = apiErrorSchema.safeParse(result.body);
  return {
    status: "error",
    httpStatus: result.status,
    previous,
    error: envelope.success
      ? envelope.data.error
      : { code: "UNKNOWN", message: `The request failed with HTTP ${result.status}.`, failClosed: result.status === 503 },
  };
}

export function networkFailure<T>(previous: T | null): FetchState<T> {
  return {
    status: "error",
    httpStatus: 0,
    previous,
    error: { code: "NETWORK", message: "Could not reach the AegisGuard server. Check your connection and retry.", failClosed: false },
  };
}

export function currentData<T>(state: FetchState<T>): T | null {
  if (state.status === "ready") return state.data;
  if (state.status === "loading" || state.status === "error") return state.previous;
  return null;
}
