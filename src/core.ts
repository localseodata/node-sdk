import { toSnakeCase } from "./case.js";
import {
  ConnectionError,
  JobFailedError,
  JobTimeoutError,
  LocalSEODataError,
  TimeoutError,
  errorFromResponse,
} from "./errors.js";
import type { ApiData, ClientOptions, HttpMethod, Job, RequestOptions, ResponseMeta, WaitOptions } from "./types.js";
import { VERSION } from "./version.js";

export const DEFAULT_BASE_URL = "https://api.localseodata.com";

interface CallInput {
  body?: unknown;
  query?: unknown;
}

function readEnv(name: string): string | undefined {
  const proc = (globalThis as any).process;
  if (proc?.env?.[name]) return proc.env[name];
  const deno = (globalThis as any).Deno;
  if (deno?.env?.get) {
    try {
      return deno.env.get(name) ?? undefined;
    } catch {
      // No --allow-env permission.
    }
  }
  return undefined;
}

export function encodePathSegment(value: string): string {
  if (typeof value !== "string" || value === "") throw new TypeError("Expected a non-empty id");
  return encodeURIComponent(value);
}

/** Parses a Retry-After header (seconds or an HTTP date) into seconds. */
export function parseRetryAfter(value: string | null | undefined, now = Date.now()): number | null {
  if (value == null || value.trim() === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  if (Number.isFinite(date)) return Math.max(0, (date - now) / 1000);
  return null;
}

/**
 * Delay before retry number `attempt` (0-based): the server's Retry-After when it
 * gave one, otherwise exponential backoff with full jitter. Capped at `maxMs`.
 */
export function retryDelayMs(attempt: number, baseMs: number, maxMs: number, retryAfterSeconds: number | null, random = Math.random): number {
  if (retryAfterSeconds != null) return Math.min(maxMs, Math.ceil(retryAfterSeconds * 1000));
  const ceiling = Math.min(maxMs, baseMs * 2 ** attempt);
  return Math.round(ceiling / 2 + random() * (ceiling / 2));
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error("Aborted"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason ?? new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const isRetryableStatus = (status: number) => status === 429 || status >= 500;

/** Transport, retries, credit tracking and job polling. Endpoint methods live in `Endpoints`. */
export abstract class BaseClient {
  readonly baseUrl: string;
  readonly maxRetries: number;
  readonly timeoutMs: number;
  readonly retryBaseDelayMs: number;
  readonly retryMaxDelayMs: number;
  readonly pollIntervalMs: number;
  readonly waitTimeoutMs: number;
  /** Metadata of the most recent API response (request id, credits used and remaining). */
  lastResponse: ResponseMeta | null = null;
  /** Credits spent by this client instance so far. */
  totalCreditsUsed = 0;

  readonly #apiKey: string;
  readonly #headers: Record<string, string>;
  readonly #fetch: typeof fetch;

  constructor(options: ClientOptions = {}) {
    const apiKey = options.apiKey ?? readEnv("LOCALSEODATA_API_KEY") ?? readEnv("LSD_API_KEY");
    if (!apiKey) {
      throw new LocalSEODataError(
        "No API key: pass { apiKey } or set LOCALSEODATA_API_KEY. Get one at https://localseodata.com/signup",
        { code: "missing_api_key" },
      );
    }
    this.#apiKey = apiKey;
    this.baseUrl = (options.baseUrl ?? readEnv("LOCALSEODATA_BASE_URL") ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.maxRetries = options.maxRetries ?? 3;
    this.timeoutMs = options.timeoutMs ?? 120_000;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? 60_000;
    this.pollIntervalMs = options.pollIntervalMs ?? 3_000;
    this.waitTimeoutMs = options.waitTimeoutMs ?? 600_000;
    this.#headers = { ...options.headers };
    const f = options.fetch ?? globalThis.fetch;
    if (typeof f !== "function") {
      throw new LocalSEODataError("No fetch implementation found: use Node.js 18+ or pass { fetch }.", { code: "missing_fetch" });
    }
    this.#fetch = f.bind(globalThis);
  }

  /** Account balance after the last call, or null before the first call. */
  get creditsRemaining(): number | null {
    return this.lastResponse?.creditsRemaining ?? null;
  }

  /**
   * Calls any endpoint as-is: no key conversion, so pass snake_case parameters.
   * For GET and DELETE the parameters go in the query string, otherwise in the JSON body.
   * Returns the response's `data`.
   *
   * @example await client.request("GET", "/v1/account/balance")
   */
  request<T = ApiData>(method: HttpMethod, path: string, params?: Record<string, unknown>, options?: RequestOptions): Promise<T> {
    const m = method.toUpperCase() as HttpMethod;
    const input = m === "GET" || m === "DELETE" ? { query: params } : { body: params };
    return this.send<T>(m, path, input, options);
  }

  /** Converts camelCase parameters to snake_case and sends them. */
  protected call<T = ApiData>(method: HttpMethod, path: string, input: CallInput, options?: RequestOptions): Promise<T> {
    return this.send<T>(method, path, { body: toSnakeCase(input.body), query: toSnakeCase(input.query) }, options);
  }

  /** Submits a job and, when asked to (or by default for some endpoints), waits for its result. */
  protected async submitJob(
    method: HttpMethod,
    path: string,
    input: CallInput,
    statusPath: string,
    waitByDefault: boolean,
    options: (RequestOptions & WaitOptions) | undefined,
  ): Promise<Job> {
    const { wait, pollIntervalMs, waitTimeoutMs, ...requestOptions } = options ?? {};
    const job = await this.call<Job>(method, path, input, requestOptions);
    if (!(wait ?? waitByDefault)) return job;
    return this.settleJob(statusPath, job, options);
  }

  /** Polls `statusPath + jobId` until the job completes or fails. */
  protected async waitForJob(statusPath: string, job: string | Job, options?: RequestOptions & WaitOptions): Promise<Job> {
    const jobId = typeof job === "string" ? job : job?.job_id;
    if (!jobId) throw new TypeError("Expected a job id or a job with job_id");
    return this.settleJob(statusPath, { job_id: jobId, status: "pending" }, options);
  }

  private async settleJob(statusPath: string, job: Job, options?: RequestOptions & WaitOptions): Promise<Job> {
    const { wait: _wait, pollIntervalMs, waitTimeoutMs, ...requestOptions } = options ?? {};
    const interval = pollIntervalMs ?? this.pollIntervalMs;
    const timeout = waitTimeoutMs ?? this.waitTimeoutMs;
    const started = Date.now();
    let current = job;
    let polled = false;
    for (;;) {
      // A result without a job id (e.g. served from cache) is already final.
      if (!current || typeof current !== "object" || !current.job_id) return current;
      if (current.status === "complete") return current;
      if (current.status === "failed") throw new JobFailedError(current, this.lastResponse?.requestId ?? null);
      const elapsed = Date.now() - started;
      if (polled && elapsed >= timeout) throw new JobTimeoutError(current.job_id, current, elapsed);
      await sleep(Math.max(0, Math.min(interval, timeout - elapsed)), requestOptions.signal);
      current = await this.send<Job>("GET", statusPath + encodePathSegment(current.job_id), {}, requestOptions);
      polled = true;
    }
  }

  private buildUrl(path: string, query: unknown): string {
    const url = new URL(path.startsWith("http") ? path : this.baseUrl + (path.startsWith("/") ? path : `/${path}`));
    if (query && typeof query === "object") {
      for (const [k, v] of Object.entries(query as Record<string, unknown>)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) for (const item of v) url.searchParams.append(k, String(item));
        else url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }

  private record(httpStatus: number, body: any, headers: Headers): void {
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
    const header = (name: string) => {
      const v = headers.get(name);
      return v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v);
    };
    const isEnvelope = body && typeof body === "object";
    const creditsUsed = (isEnvelope ? num(body.credits_used) : null) ?? (httpStatus < 400 ? header("x-credits-used") : 0) ?? 0;
    const creditsRemaining =
      (isEnvelope ? num(body.credits_remaining) : null) ??
      header("x-credits-remaining") ??
      (isEnvelope ? num(body.error?.current_balance) : null) ??
      this.lastResponse?.creditsRemaining ??
      null;
    this.lastResponse = {
      httpStatus,
      requestId: (isEnvelope && typeof body.request_id === "string" ? body.request_id : null) ?? headers.get("x-request-id"),
      creditsUsed,
      creditsRemaining,
      cached: Boolean(isEnvelope && body.cached),
      headers,
    };
    this.totalCreditsUsed += creditsUsed;
  }

  private async send<T>(method: HttpMethod, path: string, input: CallInput, options: RequestOptions = {}): Promise<T> {
    const url = this.buildUrl(path, input.query);
    const hasBody = input.body !== undefined && method !== "GET" && method !== "DELETE";
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${this.#apiKey}`,
      "User-Agent": `localseodata-node/${VERSION}`,
      ...this.#headers,
      ...options.headers,
    };
    if (hasBody) headers["Content-Type"] = "application/json";
    const payload = hasBody ? JSON.stringify(input.body ?? {}) : undefined;
    const maxRetries = options.maxRetries ?? this.maxRetries;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;

    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onAbort = () => controller.abort(options.signal?.reason);
      if (options.signal?.aborted) throw options.signal.reason ?? new Error("Aborted");
      options.signal?.addEventListener("abort", onAbort, { once: true });

      let res: Response;
      let text: string;
      try {
        res = await this.#fetch(url, { method, headers, body: payload, signal: controller.signal });
        text = await res.text();
      } catch (cause) {
        if (options.signal?.aborted) throw options.signal.reason ?? cause;
        const err = timedOut
          ? new TimeoutError(`Request timed out after ${timeoutMs}ms: ${method} ${path}`, { code: "timeout", cause })
          : new ConnectionError(`Could not reach ${this.baseUrl}: ${(cause as Error)?.message ?? cause}`, { code: "connection_error", cause });
        if (attempt < maxRetries) {
          await sleep(retryDelayMs(attempt, this.retryBaseDelayMs, this.retryMaxDelayMs, null), options.signal);
          continue;
        }
        throw err;
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", onAbort);
      }

      let body: any = null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }

      if (res.ok && !(body && body.status === "error")) {
        this.record(res.status, body, res.headers);
        if (body && typeof body === "object" && "data" in body) return body.data as T;
        return (body ?? text) as T;
      }

      this.record(res.status, body, res.headers);
      const retryAfter =
        parseRetryAfter(res.headers.get("retry-after")) ??
        (typeof body?.error?.retry_after === "number" ? body.error.retry_after : null);
      const status = res.status;
      if (!res.ok && isRetryableStatus(status) && attempt < maxRetries) {
        await sleep(retryDelayMs(attempt, this.retryBaseDelayMs, this.retryMaxDelayMs, retryAfter), options.signal);
        continue;
      }
      if (!body && text) body = { error: { message: text.slice(0, 500) } };
      throw errorFromResponse(status, body, res.headers, retryAfter);
    }
  }
}
