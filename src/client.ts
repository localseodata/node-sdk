import { Endpoints } from "./endpoints.js";
import { encodePathSegment } from "./core.js";
import { Monitors } from "./monitors.js";
import type { ApiData, ClientOptions, Job, RequestOptions } from "./types.js";

/**
 * The Local SEO Data API client.
 *
 * @example
 * import { LocalSEOData } from "@localseodata/sdk";
 * const client = new LocalSEOData({ apiKey: "sk_live_..." });
 * const results = await client.localPack({ keyword: "plumber", location: "Denver, CO" });
 * console.log(client.lastResponse?.creditsUsed, client.creditsRemaining);
 */
export class LocalSEOData extends Endpoints {
  /** Scheduled monitors: create, list, update, run and read results. */
  readonly monitors: Monitors;

  constructor(options: ClientOptions = {}) {
    super(options);
    this.monitors = new Monitors((method, path, input, opts) => this.call(method, path, input, opts));
  }

  /** `GET /v1/account/balance` (free) — total, monthly and wallet balance, and the plan. */
  balance(options?: RequestOptions): Promise<ApiData> {
    return this.call("GET", "/v1/account/balance", {}, options);
  }

  /** `GET /v1/account/usage` (free) — credits spent this period, by endpoint. */
  usage(options?: RequestOptions): Promise<ApiData> {
    return this.call("GET", "/v1/account/usage", {}, options);
  }

  /** `GET /v1/account/webhook-secret` — the secret that signs monitor webhooks (Standard Webhooks). */
  webhookSecret(options?: RequestOptions): Promise<ApiData> {
    return this.call("GET", "/v1/account/webhook-secret", {}, options);
  }

  /** `POST /v1/account/webhook-secret/rotate` — replace the webhook signing secret. */
  rotateWebhookSecret(options?: RequestOptions): Promise<ApiData> {
    return this.call("POST", "/v1/account/webhook-secret/rotate", {}, options);
  }

  /** `GET /v1/audit/citation/status/{job_id}` (free) — a citation audit started with `waitSeconds`. */
  citationAuditStatus(jobId: string, options?: RequestOptions): Promise<Job> {
    return this.call<Job>("GET", `/v1/audit/citation/status/${encodePathSegment(jobId)}`, {}, options);
  }
}

