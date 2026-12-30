import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { matchPath } from "../../scripts/api-contract.mjs";

export interface Schema {
  type: "object" | "map" | "array" | "union" | "any" | "string" | "integer" | "number" | "boolean";
  nullable?: boolean;
  enum?: (string | number | boolean)[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  values?: Schema;
  of?: Schema[];
}
export interface Endpoint {
  status: number[];
  query: Record<string, Omit<Schema, "required"> & { required?: boolean }>;
  request: { contentType: string; required: boolean; schema: Schema } | null;
  response: Schema | null;
}

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../contract/api-contract.json");
const { endpoints } = JSON.parse(readFileSync(file, "utf8")) as { endpoints: Record<string, Endpoint> };

export function endpoint(key: string): Endpoint {
  const found = endpoints[key];
  if (!found) throw new Error(`${key} is not in contract/api-contract.json`);
  return found;
}

/** The contract key ("GET /admin/users/{user_id}") a request reaches, if any. */
export function endpointKey(method: string, pathname: string): string | undefined {
  const templates = Object.keys(endpoints)
    .filter((key) => key.startsWith(`${method} `))
    .map((key) => key.slice(method.length + 1));
  const template = matchPath(pathname, templates);
  return template && `${method} ${template}`;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * What is wrong with `value` as `schema`. Unknown fields count: the contract
 * holds everything the app uses, so one it does not know is a drifted mock (or
 * a request the API was never known to accept). A response must be complete.
 */
export function violations(schema: Schema, value: unknown, at: string, direction: "request" | "response"): string[] {
  if (schema.type === "any") return [];
  if (value === null) return schema.nullable ? [] : [`${at}: null`];
  if (schema.type === "union") {
    const tries = (schema.of ?? []).map((member) => violations(member, value, at, direction));
    return tries.some((t) => t.length === 0) ? [] : (tries[0] ?? []);
  }
  if (schema.type === "array") {
    if (!Array.isArray(value)) return [`${at}: not an array`];
    return value.flatMap((item, i) => violations(schema.items!, item, `${at}[${i}]`, direction));
  }
  if (schema.type === "map") {
    if (!isRecord(value)) return [`${at}: not an object`];
    return Object.entries(value).flatMap(([k, v]) => violations(schema.values!, v, `${at}.${k}`, direction));
  }
  if (schema.type === "object") {
    if (!isRecord(value)) return [`${at}: not an object`];
    const known = schema.properties ?? {};
    const needed = direction === "response" ? Object.keys(known) : (schema.required ?? []);
    return [
      ...needed.filter((name) => value[name] === undefined).map((name) => `${at}.${name}: missing`),
      ...Object.entries(value).flatMap(([name, v]) =>
        known[name] ? violations(known[name], v, `${at}.${name}`, direction) : [`${at}.${name}: not in the contract`],
      ),
    ];
  }
  const ok = schema.type === "integer" ? Number.isInteger(value) : typeof value === schema.type;
  if (!ok) return [`${at}: ${JSON.stringify(value)} is not a ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value as string)) return [`${at}: ${JSON.stringify(value)} is not allowed`];
  return [];
}

/** An empty but valid value: null where allowed, no items, zero, the first enum value. */
function blank(schema: Schema): unknown {
  if (schema.nullable) return null;
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case "object":
      return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([name, s]) => [name, blank(s)]));
    case "array":
      return [];
    case "map":
      return {};
    case "union":
      return blank(schema.of![0]);
    case "string":
      return "";
    case "boolean":
      return false;
    case "any":
      return null;
    default:
      return 0;
  }
}

function fill(schema: Schema, given: unknown): unknown {
  if (given === undefined) return blank(schema);
  if (schema.type === "array" && Array.isArray(given)) return given.map((item) => fill(schema.items!, item));
  if (schema.type !== "object" || !isRecord(given)) return given;
  const names = new Set([...Object.keys(schema.properties ?? {}), ...Object.keys(given)]);
  return Object.fromEntries(
    [...names].map((name) => [
      name,
      schema.properties?.[name] ? fill(schema.properties[name], given[name]) : given[name],
    ]),
  );
}

/**
 * A response of an endpoint: the given fields, everything else blank. Throws
 * when a given field is not what the API sends, so a mock cannot drift.
 */
export function fixture(key: string, given: unknown = {}): unknown {
  const { response } = endpoint(key);
  if (!response) return undefined;
  const value = fill(response, given);
  const wrong = violations(response, value, key, "response");
  if (wrong.length) throw new Error(`This mock is not what the API sends:\n  ${wrong.join("\n  ")}`);
  return value;
}
