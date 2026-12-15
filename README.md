# Local SEO Data Node.js SDK: a Local SEO API client for Node.js and TypeScript

[![CI](https://github.com/localseodata/node-sdk/actions/workflows/ci.yml/badge.svg)](https://github.com/localseodata/node-sdk/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@localseodata/sdk.svg)](https://www.npmjs.com/package/@localseodata/sdk)

**`@localseodata/sdk` is the official Node.js and TypeScript SDK for the [Local SEO Data API](https://localseodata.com), a local SEO API that returns Google local pack, Maps and organic rankings, geogrid rank scans, Google Business Profiles, reviews, citation audits, keyword data, backlinks and AI visibility from one API key.** Install it, pass your key, and every endpoint is one typed method call.

- TypeScript types included for every endpoint's parameters
- Automatic retries with exponential backoff
- Credit usage tracking
- Works in Node.js (18+), Deno and Bun; zero runtime dependencies (uses the global `fetch`)
- ESM and CommonJS builds

## Install

```bash
npm install @localseodata/sdk
```

## Quick start

```ts
import { LocalSEOData } from "@localseodata/sdk";

const client = new LocalSEOData({ apiKey: "sk_live_your_key" });

// Local pack rankings
const results = await client.localPack({ keyword: "plumber", location: "Denver, CO" });

// Geogrid scan
const grid = await client.geogridScan({ business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", gridSize: "5x5" });

// Full audit
const audit = await client.localAudit({ businessName: "Mike's Plumbing", location: "Denver, CO" });
```

Every method returns the response's `data` object. Parameters are camelCase in the SDK and sent to the API as snake_case (`businessName` becomes `business_name`); response fields are returned exactly as the API sends them, in snake_case, as documented at [localseodata.com/docs](https://localseodata.com/docs).

CommonJS works too:

```js
const { LocalSEOData } = require("@localseodata/sdk");
```

## What you can build

The SDK covers every Local SEO Data endpoint, so the usual local SEO jobs are a call or two each:

| To | Use | More |
|---|---|---|
| Track local pack and Google Maps rankings | `localPack`, `maps` | [Local Pack API](https://localseodata.com/local-pack-api) |
| Run geogrid rank scans with SoLV, ARP and ATRP | `geogridScan`, `geogridMap` | [Local Rank Tracking API](https://localseodata.com/local-rank-tracking-api) |
| Pull a Google Business Profile | `businessProfile` | [Google Business Profile API](https://localseodata.com/google-business-profile-api) |
| Read and monitor Google reviews | `googleReviews` | [Google Reviews API](https://localseodata.com/google-reviews-api) |
| Audit NAP citations across directories | `citationAudit` | [Citation Audit API](https://localseodata.com/citation-audit-api) |
| Check rankings on Apple Maps and Bing | `appleMaps`, `bingLocal` | [Apple Maps API](https://localseodata.com/apple-maps-api) |
| Research local keywords | `keywordSuggestions`, `searchVolume` | [Keyword Suggestions API](https://localseodata.com/keyword-suggestions-api) |
| Measure how often ChatGPT, Gemini and AI Mode recommend a business | `aiSample`, `aiVisibility` | [AI Visibility API](https://localseodata.com/ai-visibility-api) |
| Find the sources AI answers cite for competitors | `aiCitationGap` | [AI Citation Gap API](https://localseodata.com/ai-citation-gap-api) |

Weekly tracking with alerts runs on the API's own scheduler through `client.monitors`, so there is no cron job to host. See [Monitors](#monitors).

## Authentication

Get an API key at [localseodata.com/signup](https://localseodata.com/signup) (every account starts with free credits). The SDK sends it as `Authorization: Bearer <key>`.

```ts
new LocalSEOData({ apiKey: "sk_live_..." }); // explicit
new LocalSEOData(); // reads LOCALSEODATA_API_KEY, then LSD_API_KEY
```

| Option | Default | |
|---|---|---|
| `apiKey` | `LOCALSEODATA_API_KEY` or `LSD_API_KEY` | Your key. `sk_test_...` keys return sandbox data and cost nothing. |
| `baseUrl` | `LOCALSEODATA_BASE_URL` or `https://api.localseodata.com` | |
| `maxRetries` | `3` | Retries for 429, 5xx and network errors. `0` disables them. |
| `timeoutMs` | `120000` | Per attempt. |
| `retryBaseDelayMs` / `retryMaxDelayMs` | `500` / `60000` | Backoff bounds. |
| `pollIntervalMs` / `waitTimeoutMs` | `3000` / `600000` | Async job polling. |
| `headers` | | Extra headers on every request. |
| `fetch` | `globalThis.fetch` | A custom fetch (proxies, tests). |

Every method also takes a last `options` argument: `{ signal, timeoutMs, maxRetries, headers }`.

## Credits

Every response reports what it cost. The client keeps the last response's metadata and a running total:

```ts
await client.localPack({ keyword: "plumber", location: "Denver, CO" });

client.lastResponse;
// { requestId: "req_...", creditsUsed: 2, creditsRemaining: 398, cached: false, httpStatus: 200, headers: Headers }
client.creditsRemaining; // 398
client.totalCreditsUsed; // credits spent by this client instance

await client.balance(); // free: { balance, monthly_balance, wallet_balance, plan }
await client.usage();   // free: spend this period, by endpoint
```

Cached answers cost nothing (`cached: true`). `requestId` opens the full response later with `client.historyGet(requestId)`.

## Errors

Failed calls throw a `LocalSEODataError` subclass carrying the HTTP `status`, the API's error `code`, its `message`, the `requestId`, and the full error object as `details`:

```ts
import { LocalSEOData, LocalSEODataError, InsufficientCreditsError } from "@localseodata/sdk";

try {
  await client.geogridScan({ business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", gridSize: "25x25" });
} catch (err) {
  if (err instanceof InsufficientCreditsError) {
    console.log(`Need ${err.requiredCredits}, have ${err.currentBalance}`);
  } else if (err instanceof LocalSEODataError) {
    console.log(err.status, err.code, err.message, err.requestId);
  } else {
    throw err;
  }
}
```

| Class | When |
|---|---|
| `InvalidRequestError` | 400 / 422: `invalid_params`, `invalid_grid_size`, `upstream_input_rejected` |
| `AuthenticationError` | 401: `invalid_api_key`, `expired_api_key` |
| `InsufficientCreditsError` | 402: `insufficient_credits` (`requiredCredits`, `currentBalance`) |
| `PermissionDeniedError` | 403: e.g. `email_not_verified`, `monitor_limit_reached` |
| `NotFoundError` | 404: `business_not_found`, `job_not_found`, `no_results`, ... |
| `RateLimitError` | 429 after retries ran out (`retryAfter`) |
| `ServerError` | 5xx after retries ran out |
| `ConnectionError` / `TimeoutError` | no response after retries ran out (`status` is `null`) |
| `JobFailedError` | an async job finished with `status: "failed"` (`job`) |
| `JobTimeoutError` | an async job was still running after `waitTimeoutMs` (`jobId`) |

## Retries

429s, 5xx responses, timeouts and network errors are retried up to `maxRetries` times (3 by default) with exponential backoff and full jitter (0.5s, 1s, 2s, ... capped at `retryMaxDelayMs`). When the API sends `Retry-After` (or `error.retry_after`), the SDK waits that long instead. Other 4xx errors are never retried.

Billed `POST` calls are retried too. That is safe because the API deduplicates identical submits: a retried geogrid scan, AI sample or citation-gap job joins the job the first attempt started instead of paying twice, an identical citation audit that is still running is joined, and most other endpoints serve an identical recent call from cache at no charge. If you would rather never resend a billed call, set `maxRetries: 0` for that call.

## Async jobs

Geogrid scans, local audits, AI answer sampling, AI citation gap and (with `waitSeconds`) citation audits run as jobs. Status polls are free.

- `geogridScan` and `localAudit` wait for the finished result by default (as in the quick start). Pass `{ wait: false }` to get the job back right away.
- `aiSample`, `aiCitationGap` and `citationAudit` return what the API returns (the job, or the result if it is already done). Pass `{ wait: true }` to wait.
- `waitForGeogrid`, `waitForLocalAudit`, `waitForAiSample`, `waitForAiCitationGap` and `waitForCitationAudit` take a job or a job id and poll until it is `complete` (returning the result) or `failed` (throwing `JobFailedError`).

```ts
const job = await client.geogridScan(
  { business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", gridSize: "9x9" },
  { wait: false },
);
console.log(job.job_id, job.estimated_seconds);

// ...later, or in another process
const grid = await client.waitForGeogrid(job.job_id!, { pollIntervalMs: 5000, waitTimeoutMs: 15 * 60_000 });
console.log(grid.average_rank, grid.solv);

const sample = await client.aiSample({ keyword: "best plumber in Buffalo", platform: "chat_gpt", samples: 10 });
const answers = await client.waitForAiSample(sample);
```

A `JobTimeoutError` does not cancel anything: the job keeps running and you can wait for it again with its id. Pass `{ signal }` to stop polling.

## Reviews, authority and keyword opportunities

```ts
// Google, Bing and Apple ratings in one call (9 credits for all three)
const multi = await client.multiPlatformReviews({ businessName: "Acme Plumbing", location: "Denver, CO", platforms: ["google", "bing", "apple"] });
console.log(multi.combined_rating); // null when no platform has a rating
for (const [platform, p] of Object.entries(multi.platforms) as [string, any][]) {
  console.log(platform, p.matched, p.rating, p.count, p.recent_trend);
}
for (const missing of multi.unavailable_platforms ?? []) console.log("unavailable:", missing.platform, missing.reason); // refunded

// Praise and complaint themes are opt-in on googleReviews, reviewVelocity and reputationAudit
const velocity = await client.reviewVelocity({ businessName: "Acme Plumbing", location: "Denver, CO", sentiment: true });
for (const theme of velocity.sentiment?.negative ?? []) console.log(theme.label, theme.count, theme.quote); // sentiment is null if the model read failed (not charged)

// Local authority: citations are scored by default and a fresh directory check can take up to 90s
const authority = await client.localAuthority({ businessName: "Acme Plumbing", location: "Denver, CO" });
const citations = authority.breakdown.citations; // null when not scored; see authority.notes
const quick = await client.localAuthority({ businessName: "Acme Plumbing", location: "Denver, CO", citations: false });

// Keyword opportunities, with the competitor domains that rank for each keyword (+20 credits each)
const opps = await client.keywordOpportunities({ businessName: "Acme Plumbing", location: "Denver, CO", competitors: ["rivalplumbing.com"] });
for (const kw of opps.keywords) console.log(kw.keyword, kw.search_volume, kw.keyword_difficulty, kw.competition_level, kw.competitors);
```

`multiPlatformReviews` no longer accepts `"trustpilot"` (`ReviewPlatform` is `"google" | "bing" | "apple"`), and the API rejects it with a 400 (`InvalidRequestError`). Keep the client's default 120-second `timeoutMs` (or pass `{ timeoutMs: 120_000 }`) for `localAuthority` with citations on.

## Monitors

Monitors run a call on a schedule and record what changed. Managing them is free; each run costs the normal credits of its calls.

```ts
const monitor = await client.monitors.create({
  name: "Acme Plumbing — map pack",
  endpoint: "/v1/serp/local-pack",
  params: { location: "Orchard Park, NY" },
  inputs: [{ keyword: "emergency plumber" }, { keyword: "water heater repair" }],
  target: { name: "Acme Plumbing" },
  schedule: { every: "week", day: "mon", hourUtc: 13 },
  deliveries: [{ type: "email", mode: "immediate" }],
  maxCreditsPerMonth: 500,
});

await client.monitors.list();
await client.monitors.get(monitor.id);
await client.monitors.update(monitor.id, { inputs: [{ keyword: "emergency plumber" }] });
await client.monitors.pause(monitor.id); // resume(id)
await client.monitors.run(monitor.id);   // run now, at the normal price
await client.monitors.events(monitor.id, { severity: "alert" });
await client.monitors.series(monitor.id, { from: "2026-01-01T00:00:00Z" });
await client.monitors.runs(monitor.id);  // getRun(id, runId)
await client.monitors.delete(monitor.id);
```

Also: `monitors.preview(params)` (runs the first input once, saves nothing), `monitors.createAiVisibility(params)` and `monitors.shareOfVoice(id)`. Webhooks are signed with Standard Webhooks; get the secret with `client.webhookSecret()` and replace it with `client.rotateWebhookSecret()`.

## Any endpoint

`request` calls any path with the parameters as given (snake_case, no conversion) and returns `data`:

```ts
const data = await client.request("POST", "/v1/serp/local-pack", { keyword: "plumber", location: "Denver, CO", limit: 10 });
const locations = await client.request("GET", "/v1/locations/search", { q: "Buffalo" });
```

## Methods

One method per endpoint in the [API reference](https://localseodata.com/docs). Each method's JSDoc has the endpoint's description, cost and documented response fields.

**SERP Endpoints**

| Method | Endpoint | |
|---|---|---|
| `localPack` | `POST /v1/serp/local-pack` | Local Pack Rankings |
| `organicSerp` | `POST /v1/serp/organic` | Full SERP Analysis |
| `localServicesAds` | `POST /v1/serp/lsa` | Local Services Ads |
| `maps` | `POST /v1/serp/maps` | Google Maps SERP |
| `localFinder` | `POST /v1/serp/local-finder` | Local Finder |
| `aiOverview` | `POST /v1/serp/ai-overview` | AI Overview |
| `aiMode` | `POST /v1/serp/ai-mode` | AI Mode |

**Business Data**

| Method | Endpoint | |
|---|---|---|
| `businessProfile` | `POST /v1/business/profile` | Business Profile |
| `googleReviews` | `POST /v1/business/reviews` | Google Reviews |
| `qa` | `POST /v1/business/qa` | Google Q&A |

**Composite Endpoints**

| Method | Endpoint | |
|---|---|---|
| `localAudit` | `POST /v1/audit/local` | Local Audit |
| `localAuditStatus(jobId)` | `GET /v1/audit/local/status/{job_id}` | Local Audit Status |
| `citationAudit` | `POST /v1/audit/citation` | Citation Audit |
| `reputationAudit` | `POST /v1/audit/reputation` | Reputation Audit |

**Apple Maps & Bing**

| Method | Endpoint | |
|---|---|---|
| `appleMaps` | `POST /v1/serp/apple-maps` | Apple Maps Rankings |
| `bingLocal` | `POST /v1/serp/bing-local` | Bing Local Rankings |
| `appleBusinessProfile` | `POST /v1/business/apple-profile` | Apple Maps Business Profile |
| `bingBusinessProfile` | `POST /v1/business/bing-profile` | Bing Places Business Profile |

**Competitive Intelligence**

| Method | Endpoint | |
|---|---|---|
| `businessListings` | `POST /v1/business/listings` | Business Listings |
| `multiPlatformReviews` | `POST /v1/reviews/multi-platform` | Multi-Platform Reviews |
| `competitorAds` | `POST /v1/ads/competitor` | Competitor Ads |
| `brandMentions` | `POST /v1/brand/mentions` | Brand Mentions |

**Geogrid**

| Method | Endpoint | |
|---|---|---|
| `geogridScan` | `POST /v1/geogrid/scan` | Geogrid Rank Scan |
| `geogridStatus(jobId)` | `GET /v1/geogrid/status/{job_id}` | Geogrid Scan Status |
| `geogridMap` | `POST /v1/geogrid/map` | Geogrid Map |

**Composite Reports**

| Method | Endpoint | |
|---|---|---|
| `competitorGap` | `POST /v1/report/competitor-gap` | Competitor Gap Report |
| `reviewVelocity` | `POST /v1/reviews/velocity` | Review Velocity |
| `localAuthority` | `POST /v1/score/local-authority` | Local Authority Score |
| `keywordOpportunities` | `POST /v1/keywords/local-opportunities` | Keyword Opportunities |

**Audits**

| Method | Endpoint | |
|---|---|---|
| `profileHealth` | `POST /v1/profile/health` | Business Profile Health |
| `citationConsistency` | `POST /v1/audit/citation-consistency` | Citation Consistency Check |

**Keyword Research**

| Method | Endpoint | |
|---|---|---|
| `searchVolume` | `POST /v1/keywords/search-volume` | Keyword Search Volume |
| `keywordOverview` | `POST /v1/keywords/overview` | Keyword Overview |
| `keywordSuggestions` | `POST /v1/keywords/suggestions` | Keyword Suggestions |
| `keywordsForSite` | `POST /v1/keywords/for-site` | Keywords for Site |
| `relatedKeywords` | `POST /v1/keywords/related` | Related Keywords |
| `keywordTrends` | `POST /v1/keywords/trends` | Google Trends |

**AI Optimization**

| Method | Endpoint | |
|---|---|---|
| `aiKeywordData` | `POST /v1/ai/keyword-data` | AI Keyword Data |
| `aiMentions` | `POST /v1/ai/mentions` | LLM Mentions |
| `aiTopSources` | `POST /v1/ai/top-sources` | LLM Top Sources |
| `aiTopPages` | `POST /v1/ai/top-pages` | LLM Top Pages |
| `aiVisibility` | `POST /v1/ai/visibility` | AI Visibility Score |
| `aiCompare` | `POST /v1/ai/compare` | AI Compare |
| `aiLlmResponse` | `POST /v1/ai/llm-response` | LLM Response |
| `aiScraper` | `POST /v1/ai/scraper` | AI Answer Capture |

**AI Visibility**

| Method | Endpoint | |
|---|---|---|
| `aiMatch` | `POST /v1/ai/match` | AI Entity Match |
| `aiSample` | `POST /v1/ai/sample` | AI Answer Sampling |
| `aiSampleStatus(jobId)` | `GET /v1/ai/sample/status/{job_id}` | AI Sample Status |
| `aiCitationGap` | `POST /v1/ai/citation-gap` | AI Citation Gap |
| `aiCitationGapStatus(jobId)` | `GET /v1/ai/citation-gap/status/{job_id}` | AI Citation Gap Status |

**Backlinks & Site**

| Method | Endpoint | |
|---|---|---|
| `backlinkSummary` | `POST /v1/backlinks/summary` | Backlinks Summary |
| `backlinkGap` | `POST /v1/backlinks/gap` | Backlink Gap Analysis |
| `pageAudit` | `POST /v1/site/page-audit` | Page Audit |

**Getting Started**

| Method | Endpoint | |
|---|---|---|
| `historySearch` | `GET /v1/history` | History Search |
| `historyGet(id)` | `GET /v1/history/{id}` | History Get |

**Locations**

| Method | Endpoint | |
|---|---|---|
| `locationSearch` | `GET /v1/locations/search` | Location Search |

**Account, jobs and monitors**

| Method | Endpoint |
|---|---|
| `balance()` | `GET /v1/account/balance` |
| `usage()` | `GET /v1/account/usage` |
| `webhookSecret()` / `rotateWebhookSecret()` | `GET /v1/account/webhook-secret`, `POST /v1/account/webhook-secret/rotate` |
| `citationAuditStatus(jobId)` | `GET /v1/audit/citation/status/{job_id}` |
| `waitForGeogrid`, `waitForLocalAudit`, `waitForAiSample`, `waitForAiCitationGap`, `waitForCitationAudit` | the matching status endpoint, polled |
| `monitors.list / get / create / preview / createAiVisibility / update / pause / resume / delete / run / runs / getRun / events / series / shareOfVoice` | `/v1/monitors...` |
| `request(method, path, params)` | any |

## FAQ

### What is the Local SEO Data Node.js SDK?

It is the official Node.js and TypeScript client for the Local SEO Data API. `npm install @localseodata/sdk` gives you one method per endpoint, with retries, credit tracking and waiting on async jobs built in.

### How much does it cost?

The SDK is free and MIT licensed. API calls are paid per call from a credit balance that never expires: 1 credit is $0.005, a local pack check is 2 credits and a 5x5 geogrid is 50. New accounts get 400 free credits, and `sk_test_` keys return realistic sample data for free. See [pricing](https://localseodata.com/pricing).

### Can I track Google Maps rankings with Node.js?

Yes. `geogridScan` searches a keyword from every point of a grid around a business and returns its rank at each point with share of local voice (SoLV), average rank (ARP) and average total rank (ATRP). `localPack` and `maps` check a single location.

### Does it work with AI agents?

Yes. Call the SDK from your agent's tools, or connect the agent to the same tools through the [Local SEO Data MCP server](https://localseodata.com/docs/mcp-server) instead of writing code.

### Is there a Python version?

Yes, the [Python SDK](https://github.com/localseodata/python-sdk) has the same methods and behavior.

## Related projects

- [Local Rank Tracker](https://github.com/localseodata/local-rank-tracker): free, open-source geogrid rank tracker built on this API
- [Local AI Visibility Tracker](https://github.com/localseodata/local-ai-visibility-tracker): free, open-source tracker for ChatGPT, Gemini and Google AI Mode recommendations
- [Python SDK](https://github.com/localseodata/python-sdk)
- [Local SEO Skills](https://github.com/madeinsweats/localseoskills): open-source local SEO skills for Claude, powered by the same data

## Development

```bash
npm install
npm run generate     # regenerate src/endpoints.ts from spec/openapi.json
npm run typecheck
npm test
npm run build && npm run smoke
```

`src/endpoints.ts` is generated from `spec/openapi.json` (the spec the API serves at `https://localseodata.com/openapi.json`) by `scripts/generate.mjs` and committed. To pick up new endpoints, run `npm run spec:update && npm run generate`.

## Releasing

Publishing runs in GitHub Actions (`.github/workflows/publish.yml`) with npm Trusted Publishing, so no npm token is stored anywhere:

1. One time: on npmjs.com, the package's Settings → Trusted publishing links it to GitHub Actions (organization `localseodata`, repository `node-sdk`, workflow `publish.yml`, environment `npm`) with `npm publish` allowed.
2. Bump `version` in `package.json` (and `src/version.ts`) and `CHANGELOG.md`, merge to `main`.
3. `git tag v0.1.1 && git push origin v0.1.1`, or run the workflow from the Actions tab on `main`. A tag must match the version. The workflow runs the checks and tests, builds, smoke-tests and publishes with provenance.

## License

MIT
