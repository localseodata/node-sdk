import { LocalSEOData } from "../src/index.js";
import type { ClientOptions } from "../src/index.js";

export interface Recorded {
  url: URL;
  method: string;
  headers: Record<string, string>;
  body: any;
}

type Reply = Response | Error | ((req: Recorded) => Response | Error);

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

export function ok(data: unknown, extra: Record<string, unknown> = {}): Response {
  return json({ status: "success", request_id: "req_1", credits_used: 0, credits_remaining: 100, cached: false, data, ...extra });
}

export function apiError(status: number, code: string, message = "nope", extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return json({ status: "error", request_id: "req_err", error: { code, message, ...extra } }, status, headers);
}

/** A fetch that answers from a queue (the last reply repeats) and records every request. */
export function mockFetch(...replies: Reply[]) {
  const calls: Recorded[] = [];
  let i = 0;
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    const req: Recorded = {
      url: new URL(String(input)),
      method: init.method ?? "GET",
      headers,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(req);
    const reply = replies[Math.min(i++, replies.length - 1)];
    const r = typeof reply === "function" ? reply(req) : reply;
    if (r instanceof Error) throw r;
    return r.clone();
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

export function client(fetch: typeof globalThis.fetch, options: ClientOptions = {}) {
  return new LocalSEOData({
    apiKey: "sk_test_123",
    fetch,
    retryBaseDelayMs: 1,
    pollIntervalMs: 1,
    ...options,
  });
}
