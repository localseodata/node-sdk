const CAMEL_KEY = /^[a-z][a-zA-Z0-9]*$/;

/** `businessName` -> `business_name`. Keys that are not plain camelCase identifiers are left alone. */
export function toSnakeKey(key: string): string {
  if (!CAMEL_KEY.test(key)) return key;
  return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Recursively converts object keys to snake_case and drops `undefined` values. Values are never changed. */
export function toSnakeCase(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toSnakeCase);
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v === undefined) continue;
    out[toSnakeKey(k)] = toSnakeCase(v);
  }
  return out;
}
