#!/usr/bin/env node
/**
 * Generates src/endpoints.ts from spec/openapi.json (the spec served at
 * https://api.localseodata.com/openapi.json / localseodata.com/openapi.json).
 *
 *   node scripts/generate.mjs          # rewrite src/endpoints.ts
 *   node scripts/generate.mjs --check  # fail if src/endpoints.ts is stale
 *
 * The output is committed so it can be read and reviewed like hand-written code.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const spec = JSON.parse(readFileSync(join(root, "spec/openapi.json"), "utf8"));
const outFile = join(root, "src/endpoints.ts");

/** operationId -> SDK method name (snake_case; converted to camelCase here).
 *  Defaults to the operationId; these match the names the MCP tools use. */
const RENAMES = {
  reviews: "google_reviews",
  maps_serp: "maps",
  keywords_overview: "keyword_overview",
  keywords_related: "related_keywords",
  backlinks_summary: "backlink_summary",
  backlinks_gap: "backlink_gap",
  locations_search: "location_search",
};

/** Endpoints that start an async job, the status path that collects it, the
 *  name of the wait helper, and whether the submit method waits by default. */
const JOBS = {
  geogrid_scan: { status: "/v1/geogrid/status/", waiter: "geogrid", waitByDefault: true },
  local_audit: { status: "/v1/audit/local/status/", waiter: "local_audit", waitByDefault: true },
  ai_sample: { status: "/v1/ai/sample/status/", waiter: "ai_sample", waitByDefault: false },
  ai_citation_gap: { status: "/v1/ai/citation-gap/status/", waiter: "ai_citation_gap", waitByDefault: false },
  citation_audit: { status: "/v1/audit/citation/status/", waiter: "citation_audit", waitByDefault: false },
  citation_consistency: { status: "/v1/audit/citation/status/", waiter: null, waitByDefault: false },
};

/** Parameter types narrower than the spec's. */
const PARAM_TYPE_OVERRIDES = {
  "geogrid_scan.grid_size": "GridSize",
  "geogrid_scan.center": "{ lat: number; lng: number }",
  "geogrid_scan.zoom": '"auto" | number',
  "multi_platform_reviews.platforms": "ReviewPlatform[]",
};

/** SDK notes appended to a method's description. */
const NOTES = {
  local_authority:
    "With `citations` on, a fresh directory check can take up to 90 seconds. The client's default 120-second `timeoutMs` covers it; if you lower it, pass `{ timeoutMs: 120_000 }` here or `citations: false`.",
};

const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const snake = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
const pascal = (s) => camel(s).replace(/^./, (c) => c.toUpperCase());
const IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const prop = (name) => (IDENT.test(name) ? name : JSON.stringify(name));

function tsType(schema) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (schema.anyOf) return schema.anyOf.map(tsType).join(" | ");
  switch (schema.type) {
    case "string": return "string";
    case "integer":
    case "number": return "number";
    case "boolean": return "boolean";
    case "array": return schema.items ? `Array<${tsType(schema.items)}>` : "unknown[]";
    case "object": return "Record<string, unknown>";
    default: return "unknown";
  }
}

function doc(lines, indent) {
  const clean = lines.flatMap((l) => String(l).split("\n")).map((l) => l.replace(/\*\//g, "*\\/"));
  while (clean.length && clean[clean.length - 1].trim() === "") clean.pop();
  if (clean.length === 1) return `${indent}/** ${clean[0]} */\n`;
  return `${indent}/**\n${clean.map((l) => `${indent} *${l ? " " + l : ""}`).join("\n")}\n${indent} */\n`;
}

const ops = [];
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, op] of Object.entries(methods)) ops.push({ path, method: method.toUpperCase(), op });
}

let interfaces = "";
let methods = "";
const index = [];

for (const { path, method, op } of ops) {
  const id = op.operationId;
  const name = RENAMES[id] ?? id;
  const methodName = camel(name);
  const pathParams = (op.parameters ?? []).filter((p) => p.in === "path");
  const queryParams = (op.parameters ?? []).filter((p) => p.in === "query");
  const bodySchema = op.requestBody?.content?.["application/json"]?.schema;

  // Fields: [{ name (wire, snake), type, required, description }]
  let fields = [];
  if (bodySchema) {
    const req = new Set(bodySchema.required ?? []);
    for (const [n, s] of Object.entries(bodySchema.properties ?? {})) {
      fields.push({ name: n, schema: s, required: req.has(n), description: s.description ?? "" });
    }
  }
  for (const p of queryParams) fields.push({ name: p.name, schema: p.schema, required: !!p.required, description: p.description ?? "" });

  // Group dotted names ("target.business_name") into nested objects.
  const nested = new Map();
  const flat = [];
  for (const f of fields) {
    const dot = f.name.indexOf(".");
    if (dot > 0) {
      const parent = f.name.slice(0, dot);
      if (!nested.has(parent)) nested.set(parent, []);
      nested.get(parent).push({ ...f, name: f.name.slice(dot + 1) });
    } else flat.push(f);
  }

  const paramsType = `${pascal(name)}Params`;
  const hasParams = fields.length > 0;
  if (hasParams) {
    let body = "";
    const fieldLine = (f, ind, override) => {
      const c = camel(f.name);
      if (snake(c) !== f.name) throw new Error(`${id}: ${f.name} does not round-trip through camelCase`);
      const t = override ?? tsType(f.schema);
      return (f.description ? doc([f.description], ind) : "") + `${ind}${prop(c)}${f.required ? "" : "?"}: ${t};\n`;
    };
    for (const f of flat) body += fieldLine(f, "  ", PARAM_TYPE_OVERRIDES[`${id}.${f.name}`]);
    for (const [parent, subs] of nested) {
      const required = subs.some((s) => s.required);
      body += `  ${prop(camel(parent))}${required ? "" : "?"}: {\n`;
      for (const s of subs) body += fieldLine(s, "    ");
      body += `  };\n`;
    }
    interfaces += doc([`Parameters for {@link Endpoints.${methodName}} (\`${method} ${path}\`).`], "") + `export interface ${paramsType} {\n${body}}\n\n`;
  }

  const job = JOBS[id];
  const description = op.description ?? "";
  const docsUrl = (op.externalDocs?.url ?? "").replace(/\?.*$/, "");
  const dataProps = op.responses?.["200"]?.content?.["application/json"]?.schema?.allOf?.[1]?.properties?.data?.properties ?? {};
  const docLines = [op.summary, "", description];
  if (NOTES[id]) docLines.push("", NOTES[id]);
  if (Object.keys(dataProps).length) {
    docLines.push("", "Documented response fields (`data`):");
    for (const [f, s] of Object.entries(dataProps)) docLines.push(`- \`${f}\`${s.description ? ` — ${s.description}` : ""}`);
  }
  docLines.push("");
  if (job) {
    docLines.push(
      job.waitByDefault
        ? `Starts an async job and, by default, polls the free status endpoint until it completes and returns the finished result. Pass \`{ wait: false }\` to get the job (\`job_id\`, \`status\`) back immediately.`
        : `May return a job (\`job_id\`, \`status\`) rather than the result. Pass \`{ wait: true }\`${job.waiter ? `, or call {@link Endpoints.waitFor${pascal(job.waiter)}} later,` : ""} to poll the free status endpoint until it completes.`,
    );
  }
  docLines.push(`\`${method} ${path}\``);
  if (docsUrl) docLines.push(`@see ${docsUrl}`);

  const sig = [];
  const args = [];
  for (const p of pathParams) sig.push(`${camel(p.name)}: string`);
  if (hasParams) sig.push(`params${fields.some((f) => f.required) ? "" : "?"}: ${paramsType}`);
  sig.push(`options?: RequestOptions${job ? " & WaitOptions" : ""}`);
  const pathExpr = pathParams.length
    ? "`" + path.replace(/\{(\w+)\}/g, (_, n) => `\${encodePathSegment(${camel(n)})}`) + "`"
    : JSON.stringify(path);
  const where = method === "GET" ? "query" : "body";
  const input = hasParams ? `{ ${where}: params }` : "{}";
  let impl;
  let ret;
  if (job) {
    ret = "Promise<Job>";
    impl = `return this.submitJob(${JSON.stringify(method)}, ${pathExpr}, ${input}, ${JSON.stringify(job.status)}, ${job.waitByDefault}, options);`;
  } else if (/_status$/.test(id) && pathParams.length) {
    ret = "Promise<Job>";
    impl = `return this.call<Job>(${JSON.stringify(method)}, ${pathExpr}, ${input}, options);`;
  } else {
    ret = "Promise<ApiData>";
    impl = `return this.call(${JSON.stringify(method)}, ${pathExpr}, ${input}, options);`;
  }
  methods += doc(docLines, "  ") + `  ${methodName}(${sig.join(", ")}): ${ret} {\n    ${impl}\n  }\n\n`;
  index.push({ methodName, method, path });

  if (job?.waiter) {
    const wname = `waitFor${pascal(job.waiter)}`;
    methods +=
      doc(
        [
          `Polls \`GET ${job.status}{job_id}\` (free) until the job is \`complete\` and returns its result.`,
          "Throws {@link JobFailedError} if the job fails and {@link JobTimeoutError} if it is still running after `waitTimeoutMs`.",
        ],
        "  ",
      ) +
      `  ${wname}(job: string | Job, options?: RequestOptions & WaitOptions): Promise<Job> {\n    return this.waitForJob(${JSON.stringify(job.status)}, job, options);\n  }\n\n`;
  }
}

const header = `// AUTO-GENERATED by scripts/generate.mjs from spec/openapi.json. Do not edit by hand:
// change the spec or the generator and run \`npm run generate\`.
/* eslint-disable */
import { BaseClient, encodePathSegment } from "./core.js";
import type { ApiData, Job, RequestOptions, WaitOptions } from "./types.js";

/** Geogrid sizes: any odd square from 3x3 to 25x25. */
export type GridSize =
  | "3x3" | "5x5" | "7x7" | "9x9" | "11x11" | "13x13"
  | "15x15" | "17x17" | "19x19" | "21x21" | "23x23" | "25x25";

/** Platforms {@link Endpoints.multiPlatformReviews} reads. */
export type ReviewPlatform = "google" | "bing" | "apple";

`;

const out =
  header +
  interfaces +
  `/** One method per REST endpoint. Parameters are camelCase and sent as snake_case. */\nexport abstract class Endpoints extends BaseClient {\n` +
  methods.replace(/\n\n$/, "\n") +
  `}\n\n/** Every generated method and the endpoint it calls. */\nexport const ENDPOINTS = [\n${index
    .map((e) => `  { method: ${JSON.stringify(e.methodName)}, http: ${JSON.stringify(e.method)}, path: ${JSON.stringify(e.path)} },`)
    .join("\n")}\n] as const;\n`;

if (process.argv.includes("--check")) {
  const current = readFileSync(outFile, "utf8");
  if (current !== out) {
    console.error("src/endpoints.ts is out of date: run `npm run generate`.");
    process.exit(1);
  }
  console.log("src/endpoints.ts is up to date.");
} else {
  writeFileSync(outFile, out);
  console.log(`Wrote ${outFile} (${index.length} endpoints).`);
}
