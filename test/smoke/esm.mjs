// Imports the built package by name, as a user would (run after `npm run build`).
import assert from "node:assert/strict";
import { LocalSEOData, LocalSEODataError, RateLimitError, ENDPOINTS, VERSION } from "@localseodata/sdk";

const calls = [];
const fetch = async (url, init) => {
  calls.push({ url: String(url), init });
  const body = calls.length === 1
    ? { job_id: "geo_1", status: "pending" }
    : calls.length === 2
      ? { job_id: "geo_1", status: "complete", average_rank: 1.5 }
      : { results: [] };
  return new Response(JSON.stringify({ status: "success", request_id: "r", credits_used: calls.length === 1 ? 50 : 0, credits_remaining: 350, cached: false, data: body }), { status: 200 });
};

const client = new LocalSEOData({ apiKey: "sk_live_smoke", fetch, pollIntervalMs: 1 });
const grid = await client.geogridScan({ business: "Joe's Pizza", location: "Brooklyn, NY", keyword: "pizza", gridSize: "5x5" });
assert.equal(grid.average_rank, 1.5);
assert.equal(JSON.parse(calls[0].init.body).grid_size, "5x5");
await client.localPack({ keyword: "plumber", location: "Denver, CO" });
assert.equal(client.creditsRemaining, 350);
assert.equal(client.totalCreditsUsed, 50);
assert.ok(new RateLimitError("x") instanceof LocalSEODataError);
assert.ok(ENDPOINTS.length > 50);
assert.match(VERSION, /^\d+\.\d+\.\d+/);
console.log(`ESM smoke test passed (v${VERSION}, ${ENDPOINTS.length} endpoints)`);
