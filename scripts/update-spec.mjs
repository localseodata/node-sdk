#!/usr/bin/env node
// Downloads the current OpenAPI spec into spec/openapi.json. Run `npm run generate` afterwards.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const url = process.env.LOCALSEODATA_SPEC_URL ?? "https://localseodata.com/openapi.json";
const res = await fetch(url);
if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status}`);
const spec = await res.json();
const out = join(dirname(fileURLToPath(import.meta.url)), "../spec/openapi.json");
writeFileSync(out, JSON.stringify(spec, null, 2));
console.log(`Wrote ${out} (${Object.keys(spec.paths).length} paths)`);
