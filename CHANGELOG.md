# Changelog

All notable changes to this package are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package uses [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-15

This release follows breaking changes to four API endpoints. Calls that relied on the removed fields or on `"trustpilot"` need updating.

### Changed

- `multiPlatformReviews`: `platforms` takes `"google"`, `"bing"` and `"apple"` (typed as `ReviewPlatform[]`; default: all three). `"trustpilot"` was removed: it is a type error, and the API rejects it with a 400 (`InvalidRequestError`). Each platform in the response is `{ matched, rating, count, recent_trend, data_source }`, `combined_rating` can be `null`, and `unavailable_platforms` lists lookups that failed (refunded). Price: 9 credits for all three platforms.
- `reviewVelocity`: `sentiment_themes` was removed from the response; use `sentiment: true`.
- `reputationAudit`: the word-list `sentiment` was removed and `reputation_score` is now rating 45 + volume 33 + response rate 22; `platforms.google.trend` comes from review dates and can be `null`.
- `localAuthority`: `breakdown.citations` can be `null`, and when present is `{ score, max, detail, source, found, checked, checked_at }`. The response can include `notes`. Citations are scored by default (10-30 credits), and a fresh directory check can take up to 90 seconds, which the default 120-second `timeoutMs` covers.
- `keywordOpportunities`: `your_rank`, `top_competitor`, `competitor_rank` and `estimated_difficulty` were removed. Each keyword is `{ keyword, search_volume, keyword_difficulty, competition_level }`.

### Added

- `sentiment` parameter on `googleReviews`, `reviewVelocity` and `reputationAudit`: with `sentiment: true` the response gains `sentiment` (`positive` and `negative` themes as `{ label, count, quote }`, `reviews_analyzed`, `model`). It costs 7 credits per model call.
- `citations` parameter on `localAuthority` (default `true`); `citations: false` skips the component and costs 10 credits.
- `competitors` parameter on `keywordOpportunities` (1-3 domains, +20 credits each): each keyword gains `competitors: [{ domain, position }]`, and the response gains `competitors` and `ranking_scope`.
- `ReviewPlatform` type.

## [0.1.0] - 2026-12-09

### Added

- `LocalSEOData` client with one typed method per endpoint of the Local SEO Data REST API (56 endpoints, generated from the OpenAPI spec), camelCase parameters sent as snake_case.
- Automatic retries for 429, 5xx, timeouts and network errors: exponential backoff with jitter, honouring `Retry-After`; configurable with `maxRetries`.
- Credit tracking: `lastResponse` (request id, credits used and remaining, cached), `creditsRemaining`, `totalCreditsUsed`, `balance()` and `usage()`.
- Typed errors: `LocalSEODataError` and subclasses with `status`, `code`, `requestId` and `details`.
- Async jobs: `geogridScan` and `localAudit` wait for the result by default; `waitForGeogrid`, `waitForLocalAudit`, `waitForAiSample`, `waitForAiCitationGap` and `waitForCitationAudit` poll the free status endpoints.
- Monitors: `client.monitors` create, preview, list, get, update, pause, resume, delete, run, runs, events, series and share of voice; webhook secret helpers.
- `request(method, path, params)` for any endpoint.
- ESM and CommonJS builds with type declarations; no runtime dependencies; Node.js 18+, Deno and Bun.

[0.2.0]: https://github.com/localseodata/node-sdk/releases/tag/v0.2.0
[0.1.0]: https://github.com/localseodata/node-sdk/releases/tag/v0.1.0
