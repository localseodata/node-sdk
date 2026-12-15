import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AuthenticationError,
  ConnectionError,
  ENDPOINTS,
  InsufficientCreditsError,
  InvalidRequestError,
  JobFailedError,
  JobTimeoutError,
  LocalSEOData,
  LocalSEODataError,
  NotFoundError,
  RateLimitError,
  ServerError,
  TimeoutError,
} from "../src/index.js";
import { parseRetryAfter, retryDelayMs } from "../src/core.js";
import { toSnakeCase } from "../src/case.js";
import { apiError, client, mockFetch, ok } from "./helpers.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("construction", () => {
  it("reads the key from LOCALSEODATA_API_KEY, then LSD_API_KEY", async () => {
    const { fetch, calls } = mockFetch(ok({}));
    vi.stubEnv("LOCALSEODATA_API_KEY", "sk_env_primary");
    await new LocalSEOData({ fetch }).balance();
    expect(calls[0].headers.authorization).toBe("Bearer sk_env_primary");

    vi.stubEnv("LOCALSEODATA_API_KEY", "");
    vi.stubEnv("LSD_API_KEY", "sk_env_short");
    await new LocalSEOData({ fetch }).balance();
    expect(calls[1].headers.authorization).toBe("Bearer sk_env_short");
  });

  it("throws without a key", () => {
    vi.stubEnv("LOCALSEODATA_API_KEY", "");
    vi.stubEnv("LSD_API_KEY", "");
    expect(() => new LocalSEOData({ fetch: mockFetch().fetch })).toThrow(/No API key/);
  });

  it("uses the default base URL and allows overriding it", async () => {
    const { fetch, calls } = mockFetch(ok({}));
    await client(fetch).balance();
    await client(fetch, { baseUrl: "http://localhost:8787/" }).balance();
    expect(calls[0].url.toString()).toBe("https://api.localseodata.com/v1/account/balance");
    expect(calls[1].url.toString()).toBe("http://localhost:8787/v1/account/balance");
  });

  it("sends auth, accept, user agent and custom headers", async () => {
    const { fetch, calls } = mockFetch(ok({}));
    await client(fetch, { headers: { "X-Team": "a" } }).localPack({ keyword: "k", location: "l" }, { headers: { "X-Trace": "t" } });
    expect(calls[0].headers).toMatchObject({
      authorization: "Bearer sk_test_123",
      accept: "application/json",
      "content-type": "application/json",
      "x-team": "a",
      "x-trace": "t",
    });
    expect(calls[0].headers["user-agent"]).toMatch(/^localseodata-node\//);
  });
});

describe("quick start from the docs", () => {
  it("localPack posts the documented body and returns data", async () => {
    const { fetch, calls } = mockFetch(ok({ results: [{ position: 1, name: "Roto-Rooter" }] }, { credits_used: 2, credits_remaining: 398 }));
    const c = client(fetch);
    const keyword = "plumber";
    const location = "Denver, CO";
    const results = await c.localPack({ keyword, location });
    expect(calls[0].method).toBe("POST");
    expect(calls[0].url.pathname).toBe("/v1/serp/local-pack");
    expect(calls[0].body).toEqual({ keyword: "plumber", location: "Denver, CO" });
    expect(results.results[0].name).toBe("Roto-Rooter");
  });

  it("geogridScan waits for the finished grid by default", async () => {
    const { fetch, calls } = mockFetch(
      ok({ job_id: "geo_1", status: "pending", poll_url: "/v1/geogrid/status/geo_1", estimated_seconds: 20 }, { credits_used: 50, credits_remaining: 350 }),
      ok({ job_id: "geo_1", status: "processing", progress: 10 }),
      ok({ job_id: "geo_1", status: "complete", average_rank: 2.4, grid: [[1, 2], [3, 4]] }, { credits_remaining: 350 }),
    );
    const c = client(fetch);
    const grid = await c.geogridScan({ business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", gridSize: "5x5" });
    expect(calls[0].body).toEqual({ business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", grid_size: "5x5" });
    expect(calls.slice(1).map((r) => `${r.method} ${r.url.pathname}`)).toEqual(["GET /v1/geogrid/status/geo_1", "GET /v1/geogrid/status/geo_1"]);
    expect(grid.status).toBe("complete");
    expect(grid.average_rank).toBe(2.4);
    expect(c.totalCreditsUsed).toBe(50);
    expect(c.creditsRemaining).toBe(350);
  });

  it("geogridScan({ wait: false }) returns the job", async () => {
    const { fetch, calls } = mockFetch(ok({ job_id: "geo_2", status: "pending" }));
    const job = await client(fetch).geogridScan({ business: "b", location: "l", keyword: "k" }, { wait: false });
    expect(job).toEqual({ job_id: "geo_2", status: "pending" });
    expect(calls).toHaveLength(1);
  });

  it("geogridScan returns a cached grid without polling", async () => {
    const { fetch, calls } = mockFetch(ok({ status: "complete", grid: [], cached: true }, { cached: true }));
    const grid = await client(fetch).geogridScan({ business: "b", location: "l", keyword: "k" });
    expect(grid.grid).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("localAudit sends business_name and waits for the audit", async () => {
    const { fetch, calls } = mockFetch(
      ok({ job_id: "audit_1", status: "pending", poll_url: "/v1/audit/local/status/audit_1" }),
      ok({ job_id: "audit_1", status: "complete", score: 71 }),
    );
    const audit = await client(fetch).localAudit({ businessName: "Mike's Plumbing", location: "Denver, CO" });
    expect(calls[0].body).toEqual({ business_name: "Mike's Plumbing", location: "Denver, CO" });
    expect(calls[1].url.pathname).toBe("/v1/audit/local/status/audit_1");
    expect(audit.score).toBe(71);
  });
});

describe("case conversion", () => {
  it("converts nested camelCase keys to snake_case and leaves values alone", () => {
    expect(
      toSnakeCase({ businessName: "Acme", target: { placeId: "ChIJ", businessName: "x" }, list: [{ minDelta: 1 }], skip: undefined, "Odd-Key": 1, already_snake: "camelCaseValue" }),
    ).toEqual({ business_name: "Acme", target: { place_id: "ChIJ", business_name: "x" }, list: [{ min_delta: 1 }], "Odd-Key": 1, already_snake: "camelCaseValue" });
  });

  it("sends nested params (aiMatch target) as snake_case", async () => {
    const { fetch, calls } = mockFetch(ok({ matched: true }));
    await client(fetch).aiMatch({ target: { businessName: "Acme", placeId: "p" }, businesses: [{ name: "Acme" }] });
    expect(calls[0].body).toEqual({ target: { business_name: "Acme", place_id: "p" }, businesses: [{ name: "Acme" }] });
  });

  it("puts GET params in the query string as snake_case", async () => {
    const { fetch, calls } = mockFetch(ok({ entries: [] }));
    await client(fetch).historySearch({ businessName: "Acme", limit: 5, from: "2026-01-01" });
    expect(calls[0].method).toBe("GET");
    expect(calls[0].body).toBeUndefined();
    expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ business_name: "Acme", limit: "5", from: "2026-01-01" });
  });

  it("encodes path params", async () => {
    const { fetch, calls } = mockFetch(ok({}));
    await client(fetch).historyGet("req/1 2");
    expect(calls[0].url.pathname).toBe("/v1/history/req%2F1%202");
  });
});

describe("credit tracking", () => {
  it("exposes the last response's metadata and a running total", async () => {
    const { fetch } = mockFetch(
      ok({}, { request_id: "req_a", credits_used: 2, credits_remaining: 98, cached: false }),
      ok({}, { request_id: "req_b", credits_used: 0, credits_remaining: 98, cached: true }),
    );
    const c = client(fetch);
    expect(c.lastResponse).toBeNull();
    expect(c.creditsRemaining).toBeNull();
    await c.maps({ keyword: "k", location: "l" });
    expect(c.lastResponse).toMatchObject({ requestId: "req_a", creditsUsed: 2, creditsRemaining: 98, cached: false, httpStatus: 200 });
    await c.maps({ keyword: "k", location: "l" });
    expect(c.lastResponse).toMatchObject({ requestId: "req_b", creditsUsed: 0, cached: true });
    expect(c.totalCreditsUsed).toBe(2);
    expect(c.creditsRemaining).toBe(98);
  });

  it("records the balance from a 402", async () => {
    const { fetch } = mockFetch(apiError(402, "insufficient_credits", "need more", { required_credits: 50, current_balance: 7 }));
    const c = client(fetch);
    const err = await c.geogridScan({ business: "b", location: "l", keyword: "k" }).catch((e) => e);
    expect(err).toBeInstanceOf(InsufficientCreditsError);
    expect(err.requiredCredits).toBe(50);
    expect(err.currentBalance).toBe(7);
    expect(c.creditsRemaining).toBe(7);
  });
});

describe("errors", () => {
  it.each([
    [400, "invalid_params", InvalidRequestError],
    [401, "invalid_api_key", AuthenticationError],
    [404, "business_not_found", NotFoundError],
  ])("maps %i to its error class without retrying", async (status, code, cls) => {
    const { fetch, calls } = mockFetch(apiError(status, code, "bad"));
    const err = await client(fetch).businessProfile({ businessName: "x", location: "y" }).catch((e) => e);
    expect(err).toBeInstanceOf(cls);
    expect(err).toBeInstanceOf(LocalSEODataError);
    expect(err).toMatchObject({ status, code, requestId: "req_err", message: "bad" });
    expect(calls).toHaveLength(1);
  });

  it("handles a non-JSON error body", async () => {
    const { fetch } = mockFetch(new Response("Bad Gateway", { status: 502 }));
    const err = await client(fetch, { maxRetries: 0 }).balance().catch((e) => e);
    expect(err).toBeInstanceOf(ServerError);
    expect(err.status).toBe(502);
    expect(err.message).toBe("Bad Gateway");
  });
});

describe("endpoints changed on 2026-12-15", () => {
  const sentiment = {
    positive: [{ label: "Fast response", count: 4, quote: "They came within the hour." }],
    negative: [{ label: "Pricing", count: 2, quote: "A bit expensive." }],
    reviews_analyzed: 20,
    model: "claude-sonnet-5",
  };

  it("multiPlatformReviews sends google/bing/apple and returns the new per-platform shape", async () => {
    const data = {
      platforms: {
        google: { matched: true, rating: 4.6, count: 212, recent_trend: "improving", data_source: "google_reviews" },
        bing: { matched: true, rating: 4.2, count: 18, recent_trend: null, data_source: "bing_places" },
      },
      combined_rating: 4.57,
      total_reviews: 230,
      unavailable_platforms: [{ platform: "apple", reason: "lookup failed" }],
    };
    const { fetch, calls } = mockFetch(ok(data, { credits_used: 4 }));
    const res = await client(fetch).multiPlatformReviews({ businessName: "Acme", location: "Denver, CO", platforms: ["google", "bing", "apple"] });
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe("POST /v1/reviews/multi-platform");
    expect(calls[0].body).toEqual({ business_name: "Acme", location: "Denver, CO", platforms: ["google", "bing", "apple"] });
    expect(res.platforms.google.recent_trend).toBe("improving");
    expect(res.platforms.trustpilot).toBeUndefined();
    expect(res.unavailable_platforms[0].platform).toBe("apple");
  });

  it("multiPlatformReviews: trustpilot is rejected by the API and not a valid platform type", async () => {
    const { fetch, calls } = mockFetch(apiError(400, "invalid_params", 'platforms: "trustpilot" is not supported.'));
    // @ts-expect-error "trustpilot" is no longer a ReviewPlatform
    const err = await client(fetch).multiPlatformReviews({ businessName: "Acme", location: "Denver, CO", platforms: ["trustpilot"] }).catch((e) => e);
    expect(err).toBeInstanceOf(InvalidRequestError);
    expect(err.message).toContain("trustpilot");
    expect(calls).toHaveLength(1);
  });

  it("multiPlatformReviews: combined_rating can be null", async () => {
    const { fetch } = mockFetch(
      ok({ platforms: { apple: { matched: false, rating: null, count: 0, recent_trend: null, data_source: "apple_maps" } }, combined_rating: null, total_reviews: 0 }),
    );
    const res = await client(fetch).multiPlatformReviews({ businessName: "Acme", location: "Denver, CO", platforms: ["apple"] });
    expect(res.combined_rating).toBeNull();
  });

  it.each([
    ["googleReviews", "/v1/business/reviews", { reviews: [], total_reviews: 212, average_rating: 4.6 }],
    ["reviewVelocity", "/v1/reviews/velocity", { reviews_per_month: 3.2, rating_trend: "stable", reply_rate: 0.5 }],
    [
      "reputationAudit",
      "/v1/audit/reputation",
      { reputation_score: 81, platforms: { google: { rating: 4.6, count: 212, trend: null } }, response_rate: 0.5, recommendations: [] },
    ],
  ] as const)("%s: sentiment is opt-in", async (method, path, data) => {
    const { fetch, calls } = mockFetch(ok(data), ok({ ...data, sentiment }));
    const c = client(fetch);
    const plain = await c[method]({ businessName: "Acme", location: "Denver, CO" });
    const withSentiment = await c[method]({ businessName: "Acme", location: "Denver, CO", sentiment: true });
    expect(calls.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([`POST ${path}`, `POST ${path}`]);
    expect(calls[0].body).toEqual({ business_name: "Acme", location: "Denver, CO" });
    expect(calls[1].body).toEqual({ business_name: "Acme", location: "Denver, CO", sentiment: true });
    expect(plain).not.toHaveProperty("sentiment");
    expect(plain).not.toHaveProperty("sentiment_themes");
    expect(withSentiment.sentiment.negative[0].label).toBe("Pricing");
  });

  it("localAuthority sends citations and handles a null citations component", async () => {
    const data = {
      authority_score: 74,
      breakdown: {
        ranking: { score: 20, max: 25, detail: "#2 in the local pack" },
        reviews: { score: 24, max: 30, detail: "212 reviews, 4.6 stars" },
        profile: { score: 15, max: 25, detail: "Profile 60% complete" },
        citations: null,
      },
      percentile: "Top 25%",
      notes: ["Citations were not scored (citations: false); the score is out of the other three parts, rescaled to 100."],
    };
    const { fetch, calls } = mockFetch(ok(data, { credits_used: 10 }));
    const res = await client(fetch).localAuthority({ businessName: "Acme", location: "Denver, CO", citations: false });
    expect(calls[0].body).toEqual({ business_name: "Acme", location: "Denver, CO", citations: false });
    expect(res.breakdown.citations).toBeNull();
    expect(res.notes).toHaveLength(1);
  });

  it("localAuthority: the default timeout outlasts a 90-second directory check", async () => {
    vi.useFakeTimers();
    try {
      const slow = (async (_url: unknown, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          const t = setTimeout(() => resolve(ok({ authority_score: 70 })), 100_000);
          init.signal!.addEventListener("abort", () => {
            clearTimeout(t);
            reject(new DOMException("aborted", "AbortError"));
          });
        })) as typeof fetch;
      const c = client(slow, { maxRetries: 0 });
      expect(c.timeoutMs).toBeGreaterThanOrEqual(120_000);
      const pending = c.localAuthority({ businessName: "Acme", location: "Denver, CO" });
      await vi.advanceTimersByTimeAsync(100_000);
      expect((await pending).authority_score).toBe(70);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keywordOpportunities sends competitors and returns the new keyword shape", async () => {
    const data = {
      keywords: [
        {
          keyword: "emergency plumber",
          search_volume: 880,
          keyword_difficulty: 34,
          competition_level: "HIGH",
          competitors: [{ domain: "rivalplumbing.com", position: 3 }],
        },
      ],
      competitors: [{ domain: "rivalplumbing.com", status: "ok", keywords_ranked: 1 }],
      ranking_scope: "country",
    };
    const { fetch, calls } = mockFetch(ok(data, { credits_used: 24 }));
    const res = await client(fetch).keywordOpportunities({ businessName: "Acme", location: "Denver, CO", competitors: ["rivalplumbing.com"] });
    expect(`${calls[0].method} ${calls[0].url.pathname}`).toBe("POST /v1/keywords/local-opportunities");
    expect(calls[0].body).toEqual({ business_name: "Acme", location: "Denver, CO", competitors: ["rivalplumbing.com"] });
    expect(Object.keys(res.keywords[0]).sort()).toEqual(["competition_level", "competitors", "keyword", "keyword_difficulty", "search_volume"]);
    expect(res.ranking_scope).toBe("country");
  });
});

describe("retries", () => {
  it("retries 429 and 5xx, then succeeds", async () => {
    const { fetch, calls } = mockFetch(
      apiError(429, "rate_limited", "slow down", { retry_after: 0 }, { "Retry-After": "0" }),
      apiError(503, "upstream_error", "busy"),
      ok({ results: [] }),
    );
    const data = await client(fetch).localPack({ keyword: "k", location: "l" });
    expect(data).toEqual({ results: [] });
    expect(calls).toHaveLength(3);
    // POST retries resend the identical body (the API dedupes identical submits).
    expect(calls[2].body).toEqual(calls[0].body);
  });

  it("gives up after maxRetries and throws the last error", async () => {
    const { fetch, calls } = mockFetch(apiError(500, "internal_error", "boom"));
    const err = await client(fetch, { maxRetries: 2 }).localPack({ keyword: "k", location: "l" }).catch((e) => e);
    expect(err).toBeInstanceOf(ServerError);
    expect(calls).toHaveLength(3);
  });

  it("throws RateLimitError with retryAfter when retries run out", async () => {
    const { fetch, calls } = mockFetch(apiError(429, "rate_limited", "slow", {}, { "Retry-After": "0" }));
    const err = await client(fetch, { maxRetries: 0 }).localPack({ keyword: "k", location: "l" }).catch((e) => e);
    expect(err).toBeInstanceOf(RateLimitError);
    expect(err.retryAfter).toBe(0);
    expect(calls).toHaveLength(1);
  });

  it("never retries other 4xx", async () => {
    const { fetch, calls } = mockFetch(apiError(402, "insufficient_credits"), ok({}));
    await expect(client(fetch).localPack({ keyword: "k", location: "l" })).rejects.toBeInstanceOf(InsufficientCreditsError);
    expect(calls).toHaveLength(1);
  });

  it("retries network errors and wraps the final one", async () => {
    const { fetch, calls } = mockFetch(new TypeError("fetch failed"), ok({ ok: 1 }));
    expect(await client(fetch).balance()).toEqual({ ok: 1 });
    expect(calls).toHaveLength(2);

    const failing = mockFetch(new TypeError("fetch failed"));
    const err = await client(failing.fetch, { maxRetries: 1 }).balance().catch((e) => e);
    expect(err).toBeInstanceOf(ConnectionError);
    expect(err.code).toBe("connection_error");
    expect(err.status).toBeNull();
    expect(failing.calls).toHaveLength(2);
  });

  it("times out slow attempts", async () => {
    const hang = (async (_url: unknown, init: RequestInit) =>
      new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))))) as typeof fetch;
    const err = await client(hang, { timeoutMs: 5, maxRetries: 1 }).balance().catch((e) => e);
    expect(err).toBeInstanceOf(TimeoutError);
    expect(err.code).toBe("timeout");
  });

  it("honours Retry-After", async () => {
    vi.useFakeTimers();
    try {
      const { fetch, calls } = mockFetch(apiError(429, "rate_limited", "slow", {}, { "Retry-After": "2" }), ok({}));
      const p = client(fetch, { retryBaseDelayMs: 1 }).balance();
      await vi.advanceTimersByTimeAsync(1500);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(600);
      await p;
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops when the caller aborts", async () => {
    const { fetch } = mockFetch(apiError(503, "upstream_error"));
    const ac = new AbortController();
    const p = client(fetch, { retryBaseDelayMs: 10_000 }).balance({ signal: ac.signal });
    setTimeout(() => ac.abort(new Error("cancelled")), 5);
    await expect(p).rejects.toThrow("cancelled");
  });

  it("computes backoff with jitter and caps it", () => {
    expect(retryDelayMs(0, 500, 60_000, null, () => 0)).toBe(250);
    expect(retryDelayMs(0, 500, 60_000, null, () => 1)).toBe(500);
    expect(retryDelayMs(3, 500, 60_000, null, () => 1)).toBe(4000);
    expect(retryDelayMs(20, 500, 8_000, null, () => 1)).toBe(8000);
    expect(retryDelayMs(0, 500, 60_000, 3)).toBe(3000);
    expect(retryDelayMs(0, 500, 10_000, 120)).toBe(10_000);
  });

  it("parses Retry-After seconds and dates", () => {
    expect(parseRetryAfter("5")).toBe(5);
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("soon")).toBeNull();
    const now = Date.parse("2026-01-01T00:00:00Z");
    expect(parseRetryAfter("Thu, 01 Jan 2026 00:00:10 GMT", now)).toBe(10);
  });
});

describe("async jobs", () => {
  it("aiSample returns the job; waitForAiSample polls until complete", async () => {
    const { fetch, calls } = mockFetch(
      ok({ job_id: "smp_1", status: "pending" }),
      ok({ job_id: "smp_1", status: "pending" }),
      ok({ job_id: "smp_1", status: "complete", rate: 0.4 }),
    );
    const c = client(fetch);
    const job = await c.aiSample({ keyword: "best plumber in Buffalo", platform: "chat_gpt", samples: 5 });
    expect(job.status).toBe("pending");
    const result = await c.waitForAiSample(job);
    expect(result.rate).toBe(0.4);
    expect(calls.map((r) => r.url.pathname)).toEqual(["/v1/ai/sample", "/v1/ai/sample/status/smp_1", "/v1/ai/sample/status/smp_1"]);
  });

  it("aiCitationGap({ wait: true }) waits", async () => {
    const { fetch, calls } = mockFetch(ok({ job_id: "gap_1", status: "pending" }), ok({ job_id: "gap_1", status: "complete", gaps: [] }));
    const res = await client(fetch).aiCitationGap({ businessName: "Acme", location: "Buffalo, NY", category: "plumbers" }, { wait: true });
    expect(res.gaps).toEqual([]);
    expect(calls[1].url.pathname).toBe("/v1/ai/citation-gap/status/gap_1");
  });

  it("citationAudit with waitSeconds may return a running job collected by waitForCitationAudit", async () => {
    const { fetch, calls } = mockFetch(ok({ job_id: "cit_1", status: "running" }), ok({ job_id: "cit_1", status: "complete", score: 88 }));
    const c = client(fetch);
    const job = await c.citationAudit({ businessName: "Acme", address: "1 Main St", phone: "555", waitSeconds: 30 });
    expect(calls[0].body.wait_seconds).toBe(30);
    expect((await c.waitForCitationAudit(job.job_id!)).score).toBe(88);
    expect(calls[1].url.pathname).toBe("/v1/audit/citation/status/cit_1");
  });

  it("throws JobFailedError when the job fails", async () => {
    const { fetch } = mockFetch(ok({ job_id: "geo_f", status: "pending" }), ok({ job_id: "geo_f", status: "failed", error: "No listing found" }));
    const err = await client(fetch).geogridScan({ business: "b", location: "l", keyword: "k" }).catch((e) => e);
    expect(err).toBeInstanceOf(JobFailedError);
    expect(err.job.error).toBe("No listing found");
    expect(err.message).toContain("No listing found");
  });

  it("throws JobTimeoutError when the job outlives waitTimeoutMs", async () => {
    const { fetch } = mockFetch(ok({ job_id: "geo_t", status: "pending" }), ok({ job_id: "geo_t", status: "processing" }));
    const err = await client(fetch).waitForGeogrid("geo_t", { waitTimeoutMs: 20, pollIntervalMs: 5 }).catch((e) => e);
    expect(err).toBeInstanceOf(JobTimeoutError);
    expect(err.jobId).toBe("geo_t");
  });

  it("status methods hit the free status endpoints", async () => {
    const { fetch, calls } = mockFetch(ok({ job_id: "x", status: "pending" }));
    const c = client(fetch);
    await c.geogridStatus("x");
    await c.localAuditStatus("x");
    await c.aiSampleStatus("x");
    await c.aiCitationGapStatus("x");
    await c.citationAuditStatus("x");
    expect(calls.map((r) => `${r.method} ${r.url.pathname}`)).toEqual([
      "GET /v1/geogrid/status/x",
      "GET /v1/audit/local/status/x",
      "GET /v1/ai/sample/status/x",
      "GET /v1/ai/citation-gap/status/x",
      "GET /v1/audit/citation/status/x",
    ]);
  });
});

describe("monitors and account", () => {
  it("covers CRUD with the right methods, paths and snake_case bodies", async () => {
    const { fetch, calls } = mockFetch(ok({ id: "mon_1" }));
    const c = client(fetch);
    await c.monitors.create({
      name: "Acme — map pack",
      endpoint: "/v1/serp/local-pack",
      params: { location: "Orchard Park, NY" },
      inputs: [{ keyword: "emergency plumber" }],
      target: { name: "Acme Plumbing", placeId: "ChIJ" },
      schedule: { every: "week", day: "mon", hourUtc: 13 },
      rules: [{ event: "rank_changed", minDelta: 2 }],
      deliveries: [{ type: "email", mode: "immediate", minSeverity: "alert" }],
      maxCreditsPerMonth: 500,
    });
    await c.monitors.list({ status: "active" });
    await c.monitors.get("mon_1");
    await c.monitors.update("mon_1", { name: "renamed" });
    await c.monitors.pause("mon_1");
    await c.monitors.resume("mon_1");
    await c.monitors.run("mon_1");
    await c.monitors.runs("mon_1", { limit: 10 });
    await c.monitors.getRun("mon_1", "run_1");
    await c.monitors.events("mon_1", { severity: "alert" });
    await c.monitors.series("mon_1", { from: "2026-01-01T00:00:00Z" });
    await c.monitors.shareOfVoice("mon_1");
    await c.monitors.preview({ endpoint: "/v1/serp/maps", inputs: [{ keyword: "k" }], schedule: { every: "week" } });
    await c.monitors.createAiVisibility({ name: "AI", prompts: ["p"], platforms: ["chat_gpt"], target: { name: "Acme" }, schedule: { every: "week" } });
    await c.monitors.delete("mon_1");
    await c.balance();
    await c.usage();
    await c.webhookSecret();
    await c.rotateWebhookSecret();
    expect(calls.map((r) => `${r.method} ${r.url.pathname}${r.url.search}`)).toEqual([
      "POST /v1/monitors",
      "GET /v1/monitors?status=active",
      "GET /v1/monitors/mon_1",
      "PATCH /v1/monitors/mon_1",
      "PATCH /v1/monitors/mon_1",
      "PATCH /v1/monitors/mon_1",
      "POST /v1/monitors/mon_1/run",
      "GET /v1/monitors/mon_1/runs?limit=10",
      "GET /v1/monitors/mon_1/runs/run_1",
      "GET /v1/monitors/mon_1/events?severity=alert",
      "GET /v1/monitors/mon_1/series?from=2026-01-01T00%3A00%3A00Z",
      "GET /v1/monitors/mon_1/share-of-voice",
      "POST /v1/monitors/preview",
      "POST /v1/monitors/ai-visibility",
      "DELETE /v1/monitors/mon_1",
      "GET /v1/account/balance",
      "GET /v1/account/usage",
      "GET /v1/account/webhook-secret",
      "POST /v1/account/webhook-secret/rotate",
    ]);
    expect(calls[0].body).toEqual({
      name: "Acme — map pack",
      endpoint: "/v1/serp/local-pack",
      params: { location: "Orchard Park, NY" },
      inputs: [{ keyword: "emergency plumber" }],
      target: { name: "Acme Plumbing", place_id: "ChIJ" },
      schedule: { every: "week", day: "mon", hour_utc: 13 },
      rules: [{ event: "rank_changed", min_delta: 2 }],
      deliveries: [{ type: "email", mode: "immediate", min_severity: "alert" }],
      max_credits_per_month: 500,
    });
    expect(calls[4].body).toEqual({ status: "paused" });
    expect(calls[5].body).toEqual({ status: "active" });
    expect(calls[14].body).toBeUndefined();
  });
});

describe("request escape hatch", () => {
  it("sends params as given and returns data", async () => {
    const { fetch, calls } = mockFetch(ok({ x: 1 }));
    const c = client(fetch);
    expect(await c.request("POST", "/v1/serp/local-pack", { keyword: "k", location: "l", someNewParam: 1 })).toEqual({ x: 1 });
    expect(calls[0].body).toEqual({ keyword: "k", location: "l", someNewParam: 1 });
    await c.request("GET", "/v1/locations/search", { q: "Buffalo" });
    expect(calls[1].url.search).toBe("?q=Buffalo");
  });
});

describe("generated surface", () => {
  it("has one method per spec operation", async () => {
    const spec = (await import("../spec/openapi.json", { with: { type: "json" } })).default as any;
    const ops = Object.values(spec.paths).flatMap((m: any) => Object.keys(m));
    expect(ENDPOINTS).toHaveLength(ops.length);
    const c = client(mockFetch(ok({})).fetch);
    for (const e of ENDPOINTS) expect(typeof (c as any)[e.method]).toBe("function");
  });

  it("every generated method calls its documented path", async () => {
    const { fetch, calls } = mockFetch(ok({ status: "complete" }));
    const c = client(fetch) as any;
    for (const e of ENDPOINTS) {
      const pathArgs = [...e.path.matchAll(/\{(\w+)\}/g)].map(() => "id1");
      await c[e.method](...pathArgs, {}, { wait: false });
      const last = calls[calls.length - 1];
      expect(`${last.method} ${last.url.pathname}`).toBe(`${e.http} ${e.path.replace(/\{\w+\}/g, "id1")}`);
    }
  });
});

it("VERSION matches package.json", async () => {
  const { VERSION } = await import("../src/index.js");
  const pkg = (await import("../package.json", { with: { type: "json" } })).default as { version: string };
  expect(VERSION).toBe(pkg.version);
});
