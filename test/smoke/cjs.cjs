// Requires the built package by name from CommonJS (run after `npm run build`).
const assert = require("node:assert/strict");
const { LocalSEOData, ENDPOINTS, InsufficientCreditsError } = require("@localseodata/sdk");

(async () => {
  const fetch = async () =>
    new Response(JSON.stringify({ status: "error", request_id: "r", error: { code: "insufficient_credits", message: "no", required_credits: 2, current_balance: 0 } }), { status: 402 });
  const client = new LocalSEOData({ apiKey: "sk_live_smoke", fetch });
  await assert.rejects(client.localPack({ keyword: "plumber", location: "Denver, CO" }), (err) => err instanceof InsufficientCreditsError && err.requiredCredits === 2);
  assert.ok(typeof client.localAudit === "function" && typeof client.monitors.create === "function");
  console.log(`CJS smoke test passed (${ENDPOINTS.length} endpoints)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
