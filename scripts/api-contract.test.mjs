import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  checkContract,
  compareWithSpec,
  describeOperation,
  format,
  matchPath,
  normalizeSchema,
  updateContract,
} from "./api-contract.mjs";

const str = { type: "string" };
const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
const json = (schema) => ({ content: { "application/json": { schema } } });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

/** A small API: a list, one item, a create, an upload, and an endpoint the app never calls. */
const spec = () => ({
  paths: {
    "/items": {
      get: {
        description: "internal notes",
        parameters: [
          { in: "query", name: "q", schema: orNull(str) },
          { in: "query", name: "sort", schema: { enum: ["name", "date"], type: "string" } },
          { in: "query", name: "debug", schema: str },
        ],
        responses: { 200: json({ type: "object", properties: { items: { type: "array", items: ref("Item") } } }) },
      },
      post: { requestBody: { required: true, ...json(ref("ItemCreate")) }, responses: { 201: json(ref("Item")) } },
    },
    "/items/{item_id}": {
      get: { responses: { 200: json(ref("Item")) } },
      delete: { responses: { 204: {} } },
    },
    "/items/{item_id}/file": {
      put: {
        requestBody: {
          required: true,
          content: {
            "multipart/form-data": { schema: { type: "object", properties: { file: str }, required: ["file"] } },
          },
        },
        responses: { 200: json(ref("Item")) },
      },
    },
    "/secret-admin-thing": { get: { responses: { 200: json(ref("Item")) } } },
  },
  components: {
    schemas: {
      Item: {
        type: "object",
        properties: {
          id: str,
          name: { ...str, description: "the name" },
          note: orNull(str),
          state: { enum: ["on", "off"], type: "string" },
          internal_score: { type: "integer" },
        },
      },
      ItemCreate: {
        type: "object",
        properties: { name: str, note: orNull(str), count: { type: "integer" }, admin_only: str },
        required: ["name"],
      },
    },
  },
});

const API = `
import { http } from "./lib/http";
interface Item { id: string; name: string; note: string | null; state: "on" | "off" }
type Query = Record<string, string | undefined>;
const BASE = "/items";
export const api = {
  list: (params: Query) => http.get<{ items: Item[] }>(BASE, params),
  one: (id: string) => http.get<Item>(\`\${BASE}/\${encodeURIComponent(id)}\`),
  create: (body: { name: string; note?: string | null }) => http.post<Item>("/items", body),
  remove: (id: string) => http.del<void>(\`/items/\${id}\`),
  upload: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return http.upload<{ id: string }>(\`/items/\${id}/file\`, form, { method: "PUT" });
  },
};
export const usage = (q: string) => api.list({ q: q || undefined, sort: "name" });
`;
const CLIENT = `
type Options = { method?: string; query?: object; body?: unknown; form?: FormData };
async function send<T>(path: string, options?: Options): Promise<T> {
  // api-contract-ignore: the client itself
  return (await fetch(path, { method: options?.method })).json();
}
export const http = {
  get: <T>(p: string, query?: object, o?: Options) => send<T>(p, { ...o, query }),
  post: <T>(p: string, body?: unknown, o?: Options) => send<T>(p, { ...o, body }),
  put: <T>(p: string, body?: unknown, o?: Options) => send<T>(p, { ...o, body }),
  del: <T>(p: string, o?: Options) => send<T>(p, o),
  upload: <T>(p: string, form: FormData, o?: Options) => send<T>(p, { ...o, form }),
};
`;

let dir;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "api-contract-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let apps = 0;
/** An app whose src holds the client and these files. */
function app(files) {
  const root = path.join(dir, `app-${(apps += 1)}`);
  mkdirSync(path.join(root, "src", "lib"), { recursive: true });
  writeFileSync(path.join(root, "src", "lib", "http.ts"), CLIENT);
  const compilerOptions = { target: "ES2021", lib: ["ES2021", "DOM"], module: "ESNext", strict: true, types: [] };
  writeFileSync(
    path.join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { ...compilerOptions, moduleResolution: "bundler" } }),
  );
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(root, "src", name), text);
  return root;
}
const problemsIn = async (code, api = spec()) => (await updateContract(app({ "api.ts": code }), api)).problems;
const using = (call) => `import { http } from "./lib/http";\nexport const run = (id: string) => ${call};\n`;

describe("--update", () => {
  it("keeps only the endpoints and fields the app uses, and nothing descriptive", async () => {
    const { contract, problems, ignored } = await updateContract(app({ "api.ts": API }), spec());
    expect(problems).toEqual([]);
    expect(ignored).toHaveLength(1);
    expect(Object.keys(contract.endpoints)).toEqual([
      "DELETE /items/{item_id}",
      "GET /items",
      "GET /items/{item_id}",
      "POST /items",
      "PUT /items/{item_id}/file",
    ]);
    expect(Object.keys(contract.endpoints["GET /items"].query)).toEqual(["q", "sort"]);
    expect(contract.endpoints["POST /items"]).toEqual({
      status: [201],
      query: {},
      request: {
        contentType: "application/json",
        required: true,
        schema: {
          type: "object",
          properties: { name: { type: "string" }, note: { type: "string", nullable: true } },
          required: ["name"],
        },
      },
      response: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          note: { type: "string", nullable: true },
          state: { type: "string", enum: ["off", "on"] },
        },
      },
    });
    expect(contract.endpoints["DELETE /items/{item_id}"].response).toBeNull();
    const text = JSON.stringify(contract);
    for (const hidden of ["secret-admin-thing", "internal", "admin_only", "debug", "description", "the name"]) {
      expect(text).not.toContain(hidden);
    }
  });

  it("gives the same text whatever the order in the OpenAPI", async () => {
    const root = app({ "api.ts": API });
    const reversed = spec();
    reversed.paths = Object.fromEntries(Object.entries(reversed.paths).reverse());
    const item = reversed.components.schemas.Item;
    item.properties = Object.fromEntries(Object.entries(item.properties).reverse());
    const [a, b] = [await updateContract(root, spec()), await updateContract(root, reversed)];
    expect(format(b.contract)).toBe(format(a.contract));
    expect(JSON.parse(format(a.contract))).toEqual(a.contract);
  });

  it.each([
    ["an endpoint the API lacks", 'http.get<void>("/nothing")', /GET \/nothing: no such endpoint/],
    ["the wrong method", "http.put<void>(`/items/${id}`, {})", /PUT \/items\/{}: no such endpoint/],
    [
      "a field the API does not send",
      "http.get<{ titel: string }>(`/items/${id}`)",
      /response\.titel: read by the app/,
    ],
    ["a field of another type", "http.get<{ name: number }>(`/items/${id}`)", /response\.name: the API has string/],
    [
      "a null the app does not expect",
      "http.get<{ note: string }>(`/items/${id}`)",
      /response\.note: .* may send null/,
    ],
    ["a value the app does not know", 'http.get<{ state: "on" }>(`/items/${id}`)', /response\.state: .* may send off/],
    [
      "a body field the API does not take",
      'http.post<void>("/items", { name: "a", titel: "b" })',
      /request\.titel: sent/,
    ],
    ["a missing required body field", 'http.post<void>("/items", { note: "a" })', /request\.name: required by the API/],
    ["a body field of another type", 'http.post<void>("/items", { name: 1 })', /request\.name: the API has string/],
    ["a missing body", 'http.post<void>("/items")', /the API requires a body/],
    ["an unknown query parameter", 'http.get<void>("/items", { page: 1 })', /query\.page: sent by the app/],
    ["a refused query value", 'http.get<void>("/items", { sort: "size" as const })', /query\.sort: .* may send size/],
    ["a path only known at run time", "http.get<void>(id)", /the path of this API call cannot be read: id/],
    ["an untyped body", 'http.post<void>("/items", JSON.parse(id))', /the body is untyped/],
    ["the client passed around", "[http].length", /must be called directly/],
    ["a request around the client", 'fetch("https://x.test/" + id)', /outside src\/lib\/http\.ts/],
    ["another transport", "new EventSource(id)", /outside src\/lib\/http\.ts/],
  ])("reports %s", async (_, call, message) => {
    expect((await problemsIn(using(call))).join("\n")).toMatch(message);
  });

  it("reports an open query no caller explains, and one a caller gets wrong", async () => {
    const open = `import { http } from "./lib/http";
      const list = (params: Record<string, string>) => http.get<void>("/items", params);`;
    expect((await problemsIn(open)).join()).toMatch(/the query is untyped: params/);
    expect((await problemsIn(`${open}\nexport const x = list({ page: "1" });`)).join()).toMatch(/query\.page: sent/);
  });

  it("accepts another request only with a reason on the line above", async () => {
    const raw = (comment) => `export const run = () =>\n  ${comment}\n  fetch("https://x.test");`;
    expect(await problemsIn(raw("// api-contract-ignore: another site"))).toEqual([]);
    expect(await problemsIn(raw("// api-contract-ignore:"))).toHaveLength(1);
  });

  it("checks a raw fetch to the API like any other call", async () => {
    const raw = (body) => `const API_BASE_URL = "https://api.test";
      export async function run() {
        const res = await fetch(\`\${API_BASE_URL}/items\`, { method: "POST", body: JSON.stringify(${body}) });
        return (await res.json()) as { id: string };
      }`;
    const { contract, problems } = await updateContract(app({ "api.ts": raw('{ name: "a" }') }), spec());
    expect(problems).toEqual([]);
    expect(contract.endpoints["POST /items"].response.properties).toEqual({ id: { type: "string" } });
    expect((await problemsIn(raw('{ titel: "a" }'))).join()).toMatch(/request\.titel: sent/);
  });
});

describe("--check", () => {
  it("passes on the contract --update wrote and fails once the app or the contract moves", async () => {
    const root = app({ "api.ts": API });
    const { contract } = await updateContract(root, spec());
    expect((await checkContract(root, contract)).problems).toEqual([]);

    const more = app({ "api.ts": API, "extra.ts": using('http.get<void>("/secret-admin-thing")') });
    expect((await checkContract(more, contract)).problems.join()).toMatch(/no such endpoint/);
    const field = app({ "api.ts": API.replace("id: string; name", "id: string; internal_score: number; name") });
    expect((await checkContract(field, contract)).problems.join()).toMatch(/internal_score: read by the app/);

    const fewer = app({ "api.ts": API.replace(/remove:.*\n/, "") });
    expect((await checkContract(fewer, contract)).problems.join()).toMatch(/no longer called/);
    const less = app({ "api.ts": API.replace("note: string | null; state", "state") });
    expect((await checkContract(less, contract)).problems.join()).toMatch(/holds more than the app uses/);
  });
});

describe("--against", () => {
  let contract;
  beforeAll(async () => {
    contract = (await updateContract(app({ "api.ts": API }), spec())).contract;
  });
  const after = (change) => {
    const next = spec();
    change(next, next.components.schemas);
    return compareWithSpec(contract, next).join("\n");
  };

  it("accepts the same API, additions and a renamed path parameter", () => {
    expect(after(() => {})).toBe("");
    expect(
      after((api, { Item, ItemCreate }) => {
        api.paths["/new"] = { get: { responses: { 200: {} } } };
        api.paths["/items"].get.parameters.push({ in: "query", name: "page", schema: { type: "integer" } });
        api.paths["/items/{id}"] = api.paths["/items/{item_id}"];
        delete api.paths["/items/{item_id}"];
        delete api.paths["/secret-admin-thing"];
        Item.properties.extra = str;
        delete Item.properties.internal_score;
        ItemCreate.properties.extra = str;
        ItemCreate.properties.note = orNull({ anyOf: [str, { type: "integer" }] });
      }),
    ).toBe("");
  });

  it.each([
    ["a removed endpoint", (api) => delete api.paths["/items"].post, /POST \/items: the endpoint was removed/],
    ["a removed response field", (_, s) => delete s.Item.properties.name, /response\.name was removed/],
    ["a removed nested field", (_, s) => delete s.Item.properties.name, /GET \/items: response\.items\[\]\.name was/],
    ["a response type change", (_, s) => (s.Item.properties.name = { type: "integer" }), /name: type changed \(string/],
    ["a response that may now be null", (_, s) => (s.Item.properties.name = orNull(str)), /name may now be null/],
    ["a newly required field", (_, s) => s.ItemCreate.required.push("count"), /request\.count is newly required/],
    ["a sent field made required", (_, s) => s.ItemCreate.required.push("note"), /request\.note is newly required/],
    ["a removed request field", (_, s) => delete s.ItemCreate.properties.note, /request\.note was removed/],
    ["a request type change", (_, s) => (s.ItemCreate.properties.name = { type: "integer" }), /request\.name: type/],
    ["a request that refuses null", (_, s) => (s.ItemCreate.properties.note = str), /note no longer accepts null/],
    ["a narrowed request value", (_, s) => (s.ItemCreate.properties.name = { enum: ["a"] }), /name no longer accepts/],
    [
      "a removed query parameter",
      (api) => api.paths["/items"].get.parameters.shift(),
      /query parameter "q" was removed/,
    ],
    ["a removed query value", (api) => (api.paths["/items"].get.parameters[1].schema.enum = ["date"]), /accepts name/],
    [
      "a newly required query parameter",
      (api) => (api.paths["/items"].get.parameters[2].required = true),
      /query parameter "debug" is newly required/,
    ],
    [
      "another success status",
      (api) => (api.paths["/items"].post.responses = { 200: json(ref("Item")) }),
      /success status 201/,
    ],
    [
      "a dropped response body",
      (api) => (api.paths["/items"].post.responses = { 201: {} }),
      /the response body was removed/,
    ],
  ])("reports %s", (_, change, message) => {
    expect(after(change)).toMatch(message);
  });
});

describe("schemas and paths", () => {
  it("survives a schema that contains itself, and refuses a broken reference", () => {
    const tree = { components: { schemas: { Node: { type: "object", properties: { next: ref("Node") } } } } };
    expect(normalizeSchema(ref("Node"), tree).properties.next).toEqual({ type: "any" });
    expect(() => normalizeSchema(ref("Gone"), tree)).toThrow(/unresolvable/);
  });

  it("prefers a literal segment to a parameter", () => {
    const templates = ["/items/{id}", "/items/recent", "/items/{id}/file"];
    expect(matchPath("/items/recent", templates)).toBe("/items/recent");
    expect(matchPath("/items/{}", templates)).toBe("/items/{id}");
    expect(matchPath("/items", templates)).toBeUndefined();
  });

  it("knows nothing of an operation that is not there", () => {
    expect(describeOperation(spec(), "/items", "PATCH")).toBeNull();
  });
});

describe("this repository", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const text = readFileSync(path.join(root, "contract", "api-contract.json"), "utf8");

  it("commits no prose from the API, and in the form --update writes", () => {
    const contract = JSON.parse(text);
    expect(text).toBe(`${format(contract)}\n`);
    expect(text).not.toMatch(/"(description|summary|operationId|title|example|default)": ?"/);
  });
});
