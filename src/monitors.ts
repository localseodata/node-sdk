import type { ApiData, HttpMethod, RequestOptions } from "./types.js";

type Call = <T = ApiData>(method: HttpMethod, path: string, input: { body?: unknown; query?: unknown }, options?: RequestOptions) => Promise<T>;

/** Endpoints a monitor can run on a schedule. */
export type MonitorEndpoint =
  | "/v1/serp/local-pack"
  | "/v1/serp/maps"
  | "/v1/serp/local-finder"
  | "/v1/geogrid/scan"
  | "/v1/ai/sample"
  | "/v1/ai/scraper"
  | "/v1/ai/llm-response"
  | "/v1/serp/ai-overview"
  | "/v1/serp/ai-mode"
  | "/v1/reviews/google";

export interface MonitorSchedule {
  every: "day" | "week" | "month";
  /** For weekly monitors: "mon" ... "sun". */
  day?: "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
  /** For monthly monitors: 1-28. */
  dayOfMonth?: number;
  /** Hour of the day, UTC (0-23). */
  hourUtc?: number;
}

export interface MonitorTarget {
  name?: string;
  placeId?: string;
  cid?: string;
  domain?: string;
  phone?: string;
  address?: string;
}

export interface MonitorCompetitor {
  name: string;
  domain?: string;
  cid?: string;
}

export type MonitorRule =
  | { event: "rank_changed"; minDelta?: number }
  | { event: "entered_top3" | "left_top3" | "top3_changed" }
  | { event: "solv_changed"; minDelta?: number }
  | { event: "arp_changed"; minDelta?: number }
  | { event: "ai_mention_gained" | "ai_mention_lost" | "ai_citation_gained" | "ai_citation_lost" | "ai_competitor_new" }
  | { event: "ai_rate_changed"; minDelta?: number }
  | { event: "new_review" }
  | { event: "negative_review"; maxRating?: number }
  | { event: "rating_changed"; minDelta?: number };

export type MonitorDelivery =
  | { type: "webhook"; url: string }
  | { type: "slack"; url: string; minSeverity?: "info" | "warn" | "alert" }
  | { type: "email"; mode: "immediate" | "digest_weekly"; minSeverity?: "info" | "warn" | "alert" };

export interface MonitorCreateParams {
  name: string;
  endpoint: MonitorEndpoint | (string & {});
  /** Parameters shared by every input (e.g. `{ location: "Buffalo, NY" }`). */
  params?: Record<string, unknown>;
  /** One entry per call each run makes, merged over `params` (up to 100). */
  inputs: Array<Record<string, unknown>>;
  /** The business to track. */
  target?: MonitorTarget;
  /** AI monitors only: businesses to measure the target against (up to 10). */
  competitors?: MonitorCompetitor[];
  schedule: MonitorSchedule;
  /** Which changes to record; omit for all that apply to the endpoint. */
  rules?: MonitorRule[];
  deliveries?: MonitorDelivery[];
  /** Skip any run that would take the month's spend past this. */
  maxCreditsPerMonth?: number;
  tags?: string[];
}

export interface MonitorUpdateParams extends Partial<Omit<MonitorCreateParams, "endpoint" | "target" | "maxCreditsPerMonth">> {
  target?: MonitorTarget | null;
  maxCreditsPerMonth?: number | null;
  status?: "active" | "paused";
}

export interface AiVisibilityMonitorParams {
  name: string;
  /** The questions to ask. */
  prompts: string[];
  platforms: Array<"chat_gpt" | "gemini" | "google_ai_mode">;
  /** Answers to sample per prompt and platform. */
  samples?: number;
  location?: string;
  target: MonitorTarget;
  competitors?: MonitorCompetitor[];
  schedule: MonitorSchedule;
  rules?: MonitorRule[];
  deliveries?: MonitorDelivery[];
  maxCreditsPerMonth?: number;
  tags?: string[];
  /** Run the first prompt once and save nothing. */
  preview?: boolean;
  [key: string]: unknown;
}

export interface PageParams {
  limit?: number;
  offset?: number;
}

/**
 * Monitors: saved calls that run on a schedule and record what changed.
 * Managing monitors is free; each run costs the normal credits of the calls it makes.
 *
 * @see https://localseodata.com/docs/monitors
 */
export class Monitors {
  readonly #call: Call;

  constructor(call: Call) {
    this.#call = call;
  }

  /** `GET /v1/monitors` — all monitors, with status, next run and monthly estimates. */
  list(params?: { status?: string; tag?: string }, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", "/v1/monitors", { query: params }, options);
  }

  /** `GET /v1/monitors/{id}` — one monitor and its last run. */
  get(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}`, {}, options);
  }

  /** `POST /v1/monitors` — create a monitor. */
  create(params: MonitorCreateParams, options?: RequestOptions): Promise<ApiData> {
    return this.#call("POST", "/v1/monitors", { body: params }, options);
  }

  /** `POST /v1/monitors/preview` — run the first input once at its normal price and save nothing. */
  preview(params: Omit<MonitorCreateParams, "name"> & { name?: string }, options?: RequestOptions): Promise<ApiData> {
    return this.#call("POST", "/v1/monitors/preview", { body: params }, options);
  }

  /** `POST /v1/monitors/ai-visibility` — one AI sample monitor across prompts and platforms, against competitors. */
  createAiVisibility(params: AiVisibilityMonitorParams, options?: RequestOptions): Promise<ApiData> {
    return this.#call("POST", "/v1/monitors/ai-visibility", { body: params }, options);
  }

  /** `PATCH /v1/monitors/{id}` — change any field, or `{ status: "paused" }` / `"active"`. */
  update(id: string, params: MonitorUpdateParams, options?: RequestOptions): Promise<ApiData> {
    return this.#call("PATCH", `/v1/monitors/${enc(id)}`, { body: params }, options);
  }

  /** Pause a monitor. */
  pause(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.update(id, { status: "paused" }, options);
  }

  /** Resume a paused monitor. */
  resume(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.update(id, { status: "active" }, options);
  }

  /** `DELETE /v1/monitors/{id}` — stop a monitor for good. */
  delete(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.#call("DELETE", `/v1/monitors/${enc(id)}`, {}, options);
  }

  /** `POST /v1/monitors/{id}/run` — run it now, at the normal price. */
  run(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.#call("POST", `/v1/monitors/${enc(id)}/run`, {}, options);
  }

  /** `GET /v1/monitors/{id}/runs` — runs, newest first. */
  runs(id: string, params?: PageParams, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}/runs`, { query: params }, options);
  }

  /** `GET /v1/monitors/{id}/runs/{runId}` — one run with its observations and events. */
  getRun(id: string, runId: string, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}/runs/${enc(runId)}`, {}, options);
  }

  /** `GET /v1/monitors/{id}/events` — the changes, newest first. */
  events(id: string, params?: PageParams & { severity?: "info" | "warn" | "alert" }, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}/events`, { query: params }, options);
  }

  /** `GET /v1/monitors/{id}/series` — recorded figures over time, per input (default: last 90 days). */
  series(id: string, params?: { input?: string; from?: string; to?: string }, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}/series`, { query: params }, options);
  }

  /** `GET /v1/monitors/{id}/share-of-voice` — AI monitors: the target against its competitors. */
  shareOfVoice(id: string, options?: RequestOptions): Promise<ApiData> {
    return this.#call("GET", `/v1/monitors/${enc(id)}/share-of-voice`, {}, options);
  }
}

function enc(id: string): string {
  if (typeof id !== "string" || id === "") throw new TypeError("Expected a non-empty id");
  return encodeURIComponent(id);
}
