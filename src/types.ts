/** A response's `data` object. Fields are snake_case, exactly as the API returns them. */
export type ApiData = Record<string, any>;

/** Status of an async job (geogrid scan, local audit, AI sample, citation gap, citation audit). */
export type JobStatus = "pending" | "processing" | "running" | "complete" | "failed" | (string & {});

/** An async job, or its finished result once `status` is `"complete"`. */
export interface Job {
  job_id?: string;
  status?: JobStatus;
  poll_url?: string;
  estimated_seconds?: number;
  progress?: number;
  /** Set when `status` is `"failed"`. */
  error?: string;
  [key: string]: any;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ClientOptions {
  /** API key (`sk_live_...` or `sk_test_...`). Defaults to the `LOCALSEODATA_API_KEY` (or `LSD_API_KEY`) environment variable. */
  apiKey?: string;
  /** Defaults to `LOCALSEODATA_BASE_URL` or `https://api.localseodata.com`. */
  baseUrl?: string;
  /** Retries for 429, 5xx and network errors. Default 3. */
  maxRetries?: number;
  /** Per-attempt request timeout in milliseconds. Default 120000. */
  timeoutMs?: number;
  /** First backoff delay in milliseconds; doubles on each retry, with jitter. Default 500. */
  retryBaseDelayMs?: number;
  /** Longest wait between retries, including a server's Retry-After. Default 60000. */
  retryMaxDelayMs?: number;
  /** Default polling interval for async jobs, in milliseconds. Default 3000. */
  pollIntervalMs?: number;
  /** Default time to wait for an async job before giving up, in milliseconds. Default 600000 (10 minutes). */
  waitTimeoutMs?: number;
  /** Headers added to every request. */
  headers?: Record<string, string>;
  /** A custom fetch implementation (for tests, proxies, or older runtimes). Defaults to the global fetch. */
  fetch?: typeof fetch;
}

export interface RequestOptions {
  /** Cancels the request (and any retries or polling). */
  signal?: AbortSignal;
  /** Overrides the client's per-attempt timeout. */
  timeoutMs?: number;
  /** Overrides the client's retry count. */
  maxRetries?: number;
  /** Extra headers for this request. */
  headers?: Record<string, string>;
}

export interface WaitOptions {
  /** For async endpoints: wait for the job to finish (true) or return the job right away (false). */
  wait?: boolean;
  /** Polling interval in milliseconds. */
  pollIntervalMs?: number;
  /** Give up waiting after this many milliseconds (the job keeps running server-side). */
  waitTimeoutMs?: number;
}

/** What the last API response said about itself: use it for credit tracking. */
export interface ResponseMeta {
  /** HTTP status code. */
  httpStatus: number;
  /** The API's request id; quote it to support and use it with `historyGet`. */
  requestId: string | null;
  /** Credits this call cost (0 for free and cached calls). */
  creditsUsed: number;
  /** Account balance after the call, when the API reported it. */
  creditsRemaining: number | null;
  /** Whether the answer was served from cache. */
  cached: boolean;
  /** Response headers (rate limit headers among them). */
  headers: Headers;
}
