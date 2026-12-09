# Changelog

All notable changes to this package are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package uses [Semantic Versioning](https://semver.org/).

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

[0.1.0]: https://github.com/localseodata/node-sdk/releases/tag/v0.1.0
