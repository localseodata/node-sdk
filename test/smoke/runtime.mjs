// Imports the built ESM bundle by path; used for Deno (`deno run test/smoke/runtime.mjs`) and Bun.
import { LocalSEOData, ENDPOINTS } from "../../dist/index.js";

const fetch = async () =>
  new Response(JSON.stringify({ status: "success", request_id: "r", credits_used: 2, credits_remaining: 98, cached: false, data: { results: [{ position: 1 }] } }), { status: 200 });
const client = new LocalSEOData({ apiKey: "sk_live_smoke", fetch });
const data = await client.localPack({ keyword: "plumber", location: "Denver, CO" });
if (data.results[0].position !== 1 || client.creditsRemaining !== 98) throw new Error("runtime smoke test failed");
console.log(`runtime smoke test passed (${ENDPOINTS.length} endpoints)`);
