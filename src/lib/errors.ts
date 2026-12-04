import "server-only";

/**
 * Typed API failures. Required-endpoint failures surface as HTTP 503 with structured diagnostics
 * (rules.md §2.3): the relayer never fabricates safe defaults.
 */
export type ApiErrorCode =
  | "UPSTREAM_TIMEOUT"
  | "UPSTREAM_4XX"
  | "UPSTREAM_5XX"
  | "UPSTREAM_SCHEMA"
  | "NO_COVERAGE"
  | "VALIDATION"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "RATE_LIMITED"
  | "RATE_BUDGET";

export interface ApiErrorDetails {
  /** Upstream endpoint path (no query string, no secrets). */
  endpoint?: string;
  /** Upstream HTTP status, when one was received. */
  httpStatus?: number;
  /** Upstream provider error code (for example CMC `1006` plan error). */
  upstreamCode?: string;
  /** Seconds until a rate-limited caller may retry. */
  retryAfterSec?: number;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly details: ApiErrorDetails;

  constructor(code: ApiErrorCode, message: string, details: ApiErrorDetails = {}) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.details = details;
  }
}

const STATUS_BY_CODE: Record<ApiErrorCode, number> = {
  VALIDATION: 400,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  RATE_LIMITED: 429,
  /** The shared CoinMarketCap call budget (or a 429 circuit breaker) says wait: fail closed, serve cache only. */
  RATE_BUDGET: 503,
  UPSTREAM_TIMEOUT: 503,
  UPSTREAM_4XX: 503,
  UPSTREAM_5XX: 503,
  UPSTREAM_SCHEMA: 503,
  NO_COVERAGE: 503,
};

/** HTTP status a route should return for `code`. */
export function toHttpStatus(code: ApiErrorCode): number {
  return STATUS_BY_CODE[code];
}

export interface ErrorBody {
  error: {
    code: ApiErrorCode;
    message: string;
    failClosed: boolean;
    details: ApiErrorDetails;
  };
}

/** Structured, secret-free body for a route response. `failClosed` is true for upstream-data failures. */
export function toErrorBody(error: ApiError): ErrorBody {
  return {
    error: {
      code: error.code,
      message: error.message,
      failClosed: toHttpStatus(error.code) === 503,
      details: error.details,
    },
  };
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}
