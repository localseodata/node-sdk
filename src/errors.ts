import type { Job } from "./types.js";

export interface ErrorInit {
  status?: number | null;
  code?: string;
  requestId?: string | null;
  details?: Record<string, unknown>;
  headers?: Headers;
  cause?: unknown;
}

/** Base class for every error the SDK throws. */
export class LocalSEODataError extends Error {
  /** HTTP status, or null when no response was received. */
  readonly status: number | null;
  /** Machine-readable error code from the API (e.g. `insufficient_credits`), or an SDK code such as `connection_error`. */
  readonly code: string;
  /** The API's request id, when there was a response. */
  readonly requestId: string | null;
  /** The full `error` object the API returned (extra fields such as `required_credits` included). */
  readonly details: Record<string, unknown>;
  readonly headers?: Headers;

  constructor(message: string, init: ErrorInit = {}) {
    super(message, init.cause !== undefined ? { cause: init.cause } : undefined);
    this.name = new.target.name;
    this.status = init.status ?? null;
    this.code = init.code ?? "error";
    this.requestId = init.requestId ?? null;
    this.details = init.details ?? {};
    this.headers = init.headers;
  }
}

/** 400 / 422: the parameters were rejected (`invalid_params`, `invalid_grid_size`, ...). */
export class InvalidRequestError extends LocalSEODataError {}
/** 401: the API key is missing, malformed, revoked or expired. */
export class AuthenticationError extends LocalSEODataError {}
/** 402: not enough credits. */
export class InsufficientCreditsError extends LocalSEODataError {
  get requiredCredits(): number | undefined {
    return this.details.required_credits as number | undefined;
  }
  get currentBalance(): number | undefined {
    return this.details.current_balance as number | undefined;
  }
}
/** 403: the account may not do this (e.g. email not verified, plan limit). */
export class PermissionDeniedError extends LocalSEODataError {}
/** 404: business, job, monitor or history entry not found, or no results. */
export class NotFoundError extends LocalSEODataError {}
/** 429: rate limited. Retried automatically; thrown once retries run out. */
export class RateLimitError extends LocalSEODataError {
  /** Seconds the API asked to wait, if it said. */
  readonly retryAfter: number | null;
  constructor(message: string, init: ErrorInit & { retryAfter?: number | null } = {}) {
    super(message, init);
    this.retryAfter = init.retryAfter ?? null;
  }
}
/** 5xx: the API or an upstream provider failed. Retried automatically; thrown once retries run out. */
export class ServerError extends LocalSEODataError {}
/** No response: DNS, connection reset, or similar. Retried automatically. */
export class ConnectionError extends LocalSEODataError {}
/** A request attempt exceeded `timeoutMs`. Retried automatically. */
export class TimeoutError extends ConnectionError {}
/** An async job finished with `status: "failed"`. */
export class JobFailedError extends LocalSEODataError {
  readonly job: Job;
  constructor(job: Job, requestId: string | null) {
    super(`Job ${job.job_id ?? ""} failed: ${job.error ?? "no reason given"}`.replace("  ", " "), { code: "job_failed", requestId });
    this.job = job;
  }
}
/** An async job was still running when `waitTimeoutMs` ran out. It keeps running server-side; wait for it again with its `jobId`. */
export class JobTimeoutError extends LocalSEODataError {
  readonly jobId: string;
  readonly lastStatus: Job;
  constructor(jobId: string, lastStatus: Job, waitedMs: number) {
    super(`Job ${jobId} was still ${lastStatus.status ?? "running"} after ${Math.round(waitedMs / 1000)}s`, { code: "job_timeout" });
    this.jobId = jobId;
    this.lastStatus = lastStatus;
  }
}

/** Maps an HTTP error response to the matching error class. */
export function errorFromResponse(status: number, body: any, headers: Headers, retryAfter: number | null): LocalSEODataError {
  const err = body && typeof body === "object" && body.error && typeof body.error === "object" ? body.error : {};
  const code: string = typeof err.code === "string" ? err.code : `http_${status}`;
  const message: string = typeof err.message === "string" ? err.message : `HTTP ${status}`;
  const init: ErrorInit = {
    status,
    code,
    requestId: (body && typeof body.request_id === "string" ? body.request_id : null) ?? headers.get("x-request-id"),
    details: err,
    headers,
  };
  if (status === 400 || status === 422) return new InvalidRequestError(message, init);
  if (status === 401) return new AuthenticationError(message, init);
  if (status === 402) return new InsufficientCreditsError(message, init);
  if (status === 403) return new PermissionDeniedError(message, init);
  if (status === 404) return new NotFoundError(message, init);
  if (status === 429) return new RateLimitError(message, { ...init, retryAfter });
  if (status >= 500) return new ServerError(message, init);
  return new LocalSEODataError(message, init);
}
