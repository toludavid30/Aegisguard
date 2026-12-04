import { describe, expect, it } from "vitest";
import { ApiError, isApiError, toErrorBody, toHttpStatus, type ApiErrorCode } from "./errors";

describe("ApiError", () => {
  it("maps every code to the documented HTTP status", () => {
    const expected: Record<ApiErrorCode, number> = {
      VALIDATION: 400,
      PAYLOAD_TOO_LARGE: 413,
      UNSUPPORTED_MEDIA_TYPE: 415,
      RATE_LIMITED: 429,
      UPSTREAM_TIMEOUT: 503,
      UPSTREAM_4XX: 503,
      UPSTREAM_5XX: 503,
      UPSTREAM_SCHEMA: 503,
      NO_COVERAGE: 503,
      RATE_BUDGET: 503,
    };
    for (const [code, status] of Object.entries(expected)) {
      expect(toHttpStatus(code as ApiErrorCode)).toBe(status);
    }
  });

  it("marks upstream data failures as fail-closed with structured diagnostics", () => {
    const error = new ApiError("UPSTREAM_4XX", "plan does not support this endpoint", {
      endpoint: "/v1/dex/holders/tag_count",
      httpStatus: 403,
      upstreamCode: "1006",
    });
    const body = toErrorBody(error);
    expect(body.error.failClosed).toBe(true);
    expect(body.error.details).toEqual({ endpoint: "/v1/dex/holders/tag_count", httpStatus: 403, upstreamCode: "1006" });
  });

  it("does not mark validation errors as fail-closed", () => {
    expect(toErrorBody(new ApiError("VALIDATION", "bad address")).error.failClosed).toBe(false);
  });

  it("is detectable with isApiError", () => {
    expect(isApiError(new ApiError("NO_COVERAGE", "x"))).toBe(true);
    expect(isApiError(new Error("x"))).toBe(false);
  });
});
