#!/usr/bin/env node
/**
 * The API contract of this app: `contract/api-contract.json` holds only the
 * endpoints the app calls, and of those only the fields it sends or reads.
 * This repository is public and production hides its OpenAPI, so the full
 * specification, descriptions and unused endpoints must never be committed.
 *
 *   node scripts/api-contract.mjs --update  <openapi.json>   regenerate the contract
 *   node scripts/api-contract.mjs --check                    every API call in src matches it (no OpenAPI needed)
 *   node scripts/api-contract.mjs --against <openapi.json>   does that API still satisfy it? (the API repository's CI;
 *                                                            needs Node only, no npm install)
 *
 * --update and --check read the app through the TypeScript compiler: each
 * `http.<method><T>(path, …)` call and each raw `fetch` to API_BASE_URL gives
 * a method, a path, the query and body it sends and the response type it
 * reads, and all of them are compared with the API's schemas. A call that
 * cannot be resolved fails; it is never skipped. A network call that is not an
 * API call needs `// api-contract-ignore: <reason>` on the line above it.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CONTRACT = path.join(ROOT, "contract", "api-contract.json");
const VERBS = { get: "GET", post: "POST", put: "PUT", patch: "PATCH", del: "DELETE", upload: "POST" };
/** The position of (query | body | form, options) in each http.* helper. */
const ARGS = { get: ["query", 1, 2], del: [null, null, 1], upload: ["form", 1, 2] };
const IGNORE = /api-contract-ignore:\s*(\S.*)/;

/* ------------------------------------------------------------------ OpenAPI */

/**
 * A schema in the contract's own small vocabulary, with every $ref inlined:
 * object {properties, required}, map {values}, array {items}, string (enum),
 * integer, number, boolean, union {of}, any — each optionally `nullable`.
 */
export function normalizeSchema(schema, spec, seen = []) {
  if (!schema || schema === true || Object.keys(schema).length === 0) return { type: "any" };
  if (schema.$ref) {
    if (seen.includes(schema.$ref)) return { type: "any" };
    const target = schema.$ref
      .replace(/^#\//, "")
      .split("/")
      .reduce((node, key) => node?.[key.replace(/~1/g, "/").replace(/~0/g, "~")], spec);
    if (!target) throw new Error(`unresolvable $ref ${schema.$ref}`);
    return normalizeSchema(target, spec, [...seen, schema.$ref]);
  }
  const variants = schema.anyOf ?? schema.oneOf ?? (schema.allOf?.length === 1 ? schema.allOf : undefined);
  if (variants) return unionOf(variants.map((v) => normalizeSchema(v, spec, seen)));
  if (schema.allOf) {
    const parts = schema.allOf.map((v) => normalizeSchema(v, spec, seen));
    if (!parts.every((p) => p.type === "object")) return { type: "any" };
    return { ...parts.reduce(mergeSchemas), required: [...new Set(parts.flatMap((p) => p.required))].sort() };
  }
  if (Array.isArray(schema.type)) {
    return unionOf(schema.type.map((type) => normalizeSchema({ ...schema, type }, spec, seen)));
  }
  const values = "const" in schema ? [schema.const] : schema.enum;
  if (values) {
    const known = values.filter((v) => v !== null);
    const type = schema.type ?? (typeof known[0] === "number" ? "integer" : typeof known[0]);
    return { type, enum: sortValues(known), ...(known.length < values.length ? { nullable: true } : {}) };
  }
  if (schema.type === "array") return { type: "array", items: normalizeSchema(schema.items, spec, seen) };
  if (schema.type === "object" || schema.properties) {
    if (schema.properties && Object.keys(schema.properties).length) {
      const properties = {};
      for (const name of Object.keys(schema.properties).sort()) {
        properties[name] = normalizeSchema(schema.properties[name], spec, seen);
      }
      return { type: "object", properties, required: [...(schema.required ?? [])].sort() };
    }
    const extra = schema.additionalProperties;
    if (extra === false) return { type: "object", properties: {}, required: [] };
    return { type: "map", values: normalizeSchema(extra, spec, seen) };
  }
  return schema.type ? { type: schema.type } : { type: "any" };
}

function unionOf(members) {
  const nullable = members.some((m) => m.type === "null" || m.nullable);
  const flat = members
    .filter((m) => m.type !== "null")
    .flatMap((m) => (m.type === "union" ? m.of : [m]))
    .map((m) => without(m, "nullable"));
  const distinct = flat.filter((m, i) => flat.findIndex((o) => same(o, m)) === i);
  let result;
  if (distinct.some((m) => m.type === "any")) result = { type: "any" };
  else if (distinct.length === 1) result = distinct[0];
  else if (distinct.length === 0) result = { type: "any" };
  else result = { type: "union", of: distinct };
  return nullable && result.type !== "any" ? { ...result, nullable: true } : result;
}

const segmentsOf = (p) => p.split("/").filter(Boolean);
const isParam = (segment) => segment.startsWith("{");

/** The template a called path reaches: `{}` only fits a parameter, and a literal segment beats a parameter. */
export function matchPath(called, templates) {
  const want = segmentsOf(called);
  const literals = (t) => segmentsOf(t).filter((s) => !isParam(s)).length;
  return templates
    .filter((template) => {
      const have = segmentsOf(template);
      return (
        have.length === want.length &&
        have.every((s, i) => (isParam(want[i]) ? isParam(s) : isParam(s) || s === want[i]))
      );
    })
    .sort((a, b) => literals(b) - literals(a))[0];
}

/** One operation of the OpenAPI in the contract's vocabulary, still with every field. */
export function describeOperation(spec, template, method) {
  const operation = spec.paths?.[template]?.[method.toLowerCase()];
  if (!operation) return null;
  const query = {};
  for (const raw of [...(spec.paths[template].parameters ?? []), ...(operation.parameters ?? [])]) {
    if (raw.in !== "query") continue;
    query[raw.name] = { ...normalizeSchema(raw.schema, spec), ...(raw.required ? { required: true } : {}) };
  }
  const status = Object.keys(operation.responses ?? {})
    .filter((code) => /^2\d\d$/.test(code))
    .map(Number)
    .sort((a, b) => a - b);
  let response = null;
  for (const code of status) {
    const content = operation.responses[String(code)].content;
    if (!content) continue;
    const json = content["application/json"];
    response = json ? normalizeSchema(json.schema, spec) : { type: "string" };
    break;
  }
  const body = operation.requestBody;
  let request = null;
  if (body) {
    const [contentType, media] = Object.entries(body.content)[0];
    request = { contentType, required: body.required === true, schema: normalizeSchema(media.schema, spec) };
  }
  return { status, query, request, response };
}

/* ------------------------------------------------------- shared schema helpers */

const without = (object, key) => Object.fromEntries(Object.entries(object).filter(([k]) => k !== key));
const same = (a, b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const sortValues = (values) => [...values].sort((a, b) => (String(a) < String(b) ? -1 : 1));

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sortKeys(value[key])]),
  );
}

/** What two calls of one endpoint see between them. */
function mergeSchemas(a, b) {
  if (!a || !b) return a ?? b ?? null;
  if (a.type === "object" && b.type === "object") {
    const properties = { ...a.properties };
    for (const [name, schema] of Object.entries(b.properties)) {
      properties[name] = properties[name] ? mergeSchemas(properties[name], schema) : schema;
    }
    return { ...a, properties };
  }
  if (a.type === "array" && b.type === "array") return { ...a, items: mergeSchemas(a.items, b.items) };
  return a;
}

/* ------------------------------------------------------------------ --against */

/**
 * Every way in which `spec` no longer satisfies the contract. Additions (new
 * endpoints, optional request fields, response fields, enum values in
 * responses) are fine.
 */
export function compareWithSpec(contract, spec) {
  const problems = [];
  const templates = Object.keys(spec.paths ?? {});
  for (const [key, endpoint] of Object.entries(contract.endpoints)) {
    const [method, template] = key.split(" ");
    const add = (message) => problems.push(`${key}: ${message}`);
    const found = templates.find((t) => t.replace(/\{[^}]*\}/g, "{}") === template.replace(/\{[^}]*\}/g, "{}"));
    const now = found && describeOperation(spec, found, method);
    if (!now) {
      add("the endpoint was removed");
      continue;
    }
    for (const status of endpoint.status) {
      if (!now.status.includes(status)) add(`success status ${status} is no longer documented (now ${now.status})`);
    }
    for (const [name, was] of Object.entries(endpoint.query)) {
      if (!now.query[name]) add(`query parameter "${name}" was removed`);
      else compareRequest(without(was, "required"), without(now.query[name], "required"), `query.${name}`, add);
    }
    for (const [name, param] of Object.entries(now.query)) {
      if (param.required && !endpoint.query[name]?.required) add(`query parameter "${name}" is newly required`);
    }
    if (endpoint.request) {
      if (!now.request) add("the request body was removed");
      else {
        if (now.request.contentType !== endpoint.request.contentType) {
          add(`request content type changed: ${endpoint.request.contentType} → ${now.request.contentType}`);
        }
        compareRequest(endpoint.request.schema, now.request.schema, "request", add);
      }
    } else if (now.request?.required) add("a request body is newly required");
    if (endpoint.response) {
      if (!now.response) add("the response body was removed");
      else compareResponse(endpoint.response, now.response, "response", add);
    }
  }
  return problems;
}

const describe = (s) => (s.type === "union" ? s.of.map((m) => m.type).join(" | ") : s.type);
const members = (s) => (s.type === "union" ? s.of : [s]);

function compareResponse(was, now, at, add) {
  if (was.type === "any") return;
  if (now.nullable && !was.nullable) add(`${at} may now be null`);
  if (was.type === "union" || now.type === "union") {
    for (const member of members(now)) {
      const attempts = members(was).map((candidate) => {
        const found = [];
        compareResponse(without(candidate, "nullable"), without(member, "nullable"), at, (m) => found.push(m));
        return found;
      });
      if (attempts.every((found) => found.length)) add(`${at}: type changed (${describe(was)} → ${describe(now)})`);
    }
    return;
  }
  if (was.type !== now.type && !(was.type === "number" && now.type === "integer")) {
    add(`${at}: type changed (${describe(was)} → ${describe(now)})`);
    return;
  }
  if (was.type === "array") compareResponse(was.items, now.items, `${at}[]`, add);
  if (was.type === "map") compareResponse(was.values, now.values, `${at}{}`, add);
  if (was.type !== "object") return;
  for (const [name, schema] of Object.entries(was.properties)) {
    if (!now.properties[name]) {
      add(`${at}.${name} was removed`);
      continue;
    }
    compareResponse(schema, now.properties[name], `${at}.${name}`, add);
  }
}

function compareRequest(was, now, at, add) {
  if (now.type === "any" || was.type === "any") return;
  if (was.nullable && !now.nullable) add(`${at} no longer accepts null`);
  if (was.type === "union" || now.type === "union") {
    for (const member of members(was)) {
      const attempts = members(now).map((candidate) => {
        const found = [];
        compareRequest(without(member, "nullable"), without(candidate, "nullable"), at, (m) => found.push(m));
        return found;
      });
      if (attempts.every((found) => found.length)) add(`${at}: type changed (${describe(was)} → ${describe(now)})`);
    }
    return;
  }
  if (was.type !== now.type && !(was.type === "integer" && now.type === "number")) {
    add(`${at}: type changed (${describe(was)} → ${describe(now)})`);
    return;
  }
  if (now.enum) {
    const refused = was.enum ? was.enum.filter((v) => !now.enum.includes(v)) : ["values outside its new list"];
    if (refused.length) add(`${at} no longer accepts ${refused.join(", ")}`);
  }
  if (was.type === "array") compareRequest(was.items, now.items, `${at}[]`, add);
  if (was.type === "map") compareRequest(was.values, now.values, `${at}{}`, add);
  if (was.type !== "object") return;
  for (const [name, schema] of Object.entries(was.properties)) {
    if (!now.properties[name]) add(`${at}.${name} was removed`);
    else compareRequest(schema, now.properties[name], `${at}.${name}`, add);
  }
  for (const name of now.required) if (!was.required.includes(name)) add(`${at}.${name} is newly required`);
}

/* ------------------------------------------------------------ calls in the app */

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "test" ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name) ? [file] : [];
  });
}

/** Reads every API call under `<root>/src` with the TypeScript compiler. */
export async function collectCalls(root) {
  const { default: ts } = await import("typescript");
  const config = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  const files = sourceFiles(path.join(root, "src"));
  const program = ts.createProgram(files, options);
  const checker = program.getTypeChecker();
  const sources = program.getSourceFiles().filter((f) => files.includes(path.normalize(f.fileName)));
  const clientFile = path.join(root, "src", "lib", "http.ts");
  const calls = [];
  const errors = [];
  const ignored = [];

  const where = (node) => {
    const file = node.getSourceFile();
    return `${path.relative(root, file.fileName)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  };
  const visit = (node, fn) => {
    fn(node);
    ts.forEachChild(node, (child) => visit(child, fn));
  };
  const symbolOf = (node) => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && ts.isShorthandPropertyAssignment(node.parent)) {
      symbol = checker.getShorthandAssignmentValueSymbol(node.parent);
    }
    return symbol && symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
  };
  const isClient = (symbol) =>
    symbol?.name === "http" &&
    symbol.declarations?.some((d) => path.normalize(d.getSourceFile().fileName) === clientFile);
  const ignoreReason = (node) => {
    const lines = node.getSourceFile().text.split("\n");
    const line = node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line;
    return IGNORE.exec(lines[line - 1] ?? "")?.[1];
  };

  // Who calls what: a client method that takes an untyped body or query is
  // described by what its callers pass.
  const callers = new Map();
  for (const source of sources) {
    visit(source, (node) => {
      if (!ts.isCallExpression(node)) return;
      const symbol = symbolOf(ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression);
      const declaration = symbol?.valueDeclaration;
      if (!declaration) return;
      if (!callers.has(declaration)) callers.set(declaration, []);
      callers.get(declaration).push(node);
    });
  }

  const unwrap = (node) => {
    while (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node)
    ) {
      node = node.expression;
    }
    return node;
  };

  /** The text of a path expression, a value it only knows at run time as `{}`; null when it cannot be read. */
  const pathText = (raw) => {
    const node = unwrap(raw);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) {
      if (node.text === "API_BASE_URL") return "";
      const declaration = symbolOf(node)?.valueDeclaration;
      const constant =
        declaration &&
        ts.isVariableDeclaration(declaration) &&
        ts.getCombinedNodeFlags(declaration) & ts.NodeFlags.Const &&
        declaration.initializer;
      return constant ? pathText(constant) : null;
    }
    if (!ts.isTemplateExpression(node)) return null;
    let text = node.head.text;
    for (const span of node.templateSpans) {
      const constant = ts.isIdentifier(span.expression) ? pathText(span.expression) : null;
      text += (constant ?? "{}") + span.literal.text;
    }
    return text;
  };
  const isPath = (text) =>
    text !== null && /^\//.test(text) && segmentsOf(text).every((s) => s === "{}" || /^[\w.~-]+$/.test(s));

  const isLoose = (type) =>
    Boolean(type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) ||
    Boolean(checker.getIndexInfosOfType(type).length);

  /**
   * The types an expression can send. A parameter typed as an open record is
   * followed to the callers' arguments; null when even those are open.
   */
  const sentTypes = (raw, depth = 0) => {
    const node = unwrap(raw);
    if (depth > 6) return null;
    if (ts.isIdentifier(node) && node.text === "undefined") return [];
    const all = (list) => {
      const found = list.map((item) => sentTypes(item, depth + 1));
      return found.includes(null) ? null : found.flat();
    };
    if (ts.isConditionalExpression(node)) return all([node.whenTrue, node.whenFalse]);
    const type = checker.getNonNullableType(checker.getTypeAtLocation(node));
    if (!isLoose(type)) return [type];
    if (!ts.isIdentifier(node)) return null;
    const declaration = symbolOf(node)?.valueDeclaration;
    if (!declaration) return null;
    if (ts.isVariableDeclaration(declaration) && declaration.initializer) {
      return sentTypes(declaration.initializer, depth + 1);
    }
    if (!ts.isParameter(declaration)) return null;
    const fn = declaration.parent;
    const named = ts.isPropertyAssignment(fn.parent) || ts.isVariableDeclaration(fn.parent) ? fn.parent : fn;
    const uses = callers.get(named) ?? [];
    if (!uses.length) return null;
    const index = fn.parameters.indexOf(declaration);
    return all(uses.map((use) => use.arguments[index]).filter(Boolean));
  };

  const formFields = (raw) => {
    const node = unwrap(raw);
    if (!ts.isIdentifier(node)) return null;
    const form = symbolOf(node);
    const declaration = form?.valueDeclaration;
    if (!declaration || ts.isParameter(declaration)) return null;
    const names = [];
    let known = true;
    visit(declaration.getSourceFile(), (n) => {
      if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return;
      if (symbolOf(n.expression.expression) !== form) return;
      if (ts.isStringLiteralLike(n.arguments[0])) names.push(n.arguments[0].text);
      else known = false;
    });
    return known && names.length ? names : null;
  };

  const property = (object, name) => {
    const node = object && unwrap(object);
    if (!node || !ts.isObjectLiteralExpression(node)) return undefined;
    const found = node.properties.find((p) => p.name?.getText() === name);
    return found && (ts.isShorthandPropertyAssignment(found) ? found.name : found.initializer);
  };

  const record = (node, method, pathNode, sent, responseType) => {
    const text = pathText(pathNode);
    if (!isPath(text)) {
      errors.push(`${where(node)}: the path of this API call cannot be read: ${pathNode.getText()}`);
      return;
    }
    const call = { method, path: text, at: where(node), query: [], body: null, form: null, responseType };
    for (const kind of ["query", "body"]) {
      if (!sent[kind]) continue;
      const types = sentTypes(sent[kind]);
      if (types) call[kind] = types;
      else errors.push(`${where(node)}: ${method} ${text}: the ${kind} is untyped: ${sent[kind].getText()}`);
    }
    if (sent.form) {
      call.form = formFields(sent.form);
      if (!call.form) errors.push(`${where(node)}: ${method} ${text}: the form's fields cannot be read`);
    }
    calls.push(call);
  };

  const clientCall = (node) => {
    const helper = node.expression.name.text;
    if (!(helper in VERBS)) {
      errors.push(`${where(node)}: unknown client method http.${helper}`);
      return;
    }
    const [kind, at, optionsAt] = ARGS[helper] ?? ["body", 1, 2];
    const options = node.arguments[optionsAt];
    if (options && !ts.isObjectLiteralExpression(unwrap(options))) {
      errors.push(`${where(node)}: the options of this API call must be an object literal`);
      return;
    }
    const override = property(options, "method");
    if (override && !ts.isStringLiteralLike(override)) {
      errors.push(`${where(node)}: the method of this API call cannot be read`);
      return;
    }
    const sent = { query: property(options, "query"), body: property(options, "body") };
    if (kind && node.arguments[at]) sent[kind] = node.arguments[at];
    const type = node.typeArguments?.[0] && checker.getTypeFromTypeNode(node.typeArguments[0]);
    record(node, override?.text ?? VERBS[helper], node.arguments[0], sent, type);
  };

  const rawFetch = (node) => {
    const init = node.arguments[1];
    const method = property(init, "method");
    if (
      !node.arguments[0].getText().includes("API_BASE_URL") ||
      (init && !ts.isObjectLiteralExpression(unwrap(init)))
    ) {
      errors.push(`${where(node)}: a network call outside src/lib/http.ts: ${node.getText().split("\n")[0]}`);
      return;
    }
    const body = property(init, "body");
    const json = body && ts.isCallExpression(body) && body.expression.getText() === "JSON.stringify";
    if (body && !json) errors.push(`${where(node)}: the body of this API call cannot be read`);
    // What is read of the answer: `(await res.json()) as T` in the same function.
    let scope = node.parent;
    while (scope && !ts.isFunctionLike(scope)) scope = scope.parent;
    let type;
    if (scope) {
      visit(scope, (n) => {
        if (ts.isAsExpression(n) && n.expression.getText().includes(".json()"))
          type = checker.getTypeFromTypeNode(n.type);
      });
    }
    record(node, method?.text ?? "GET", node.arguments[0], { body: json ? body.arguments[0] : undefined }, type);
  };

  const TRANSPORTS = new Set(["XMLHttpRequest", "EventSource", "WebSocket"]);
  for (const source of sources) {
    visit(source, (node) => {
      if (ts.isIdentifier(node) && node.text === "http" && isClient(symbolOf(node))) {
        const parent = node.parent;
        if (ts.isImportSpecifier(parent) || ts.isVariableDeclaration(parent)) return;
        if (ts.isPropertyAccessExpression(parent) && ts.isCallExpression(parent.parent)) {
          if (parent.parent.expression === parent) return clientCall(parent.parent);
        }
        errors.push(`${where(node)}: the API client must be called directly, as http.<method>("/path")`);
        return;
      }
      const isFetch =
        ts.isIdentifier(node) &&
        node.text === "fetch" &&
        symbolOf(node)?.declarations?.some((d) => d.getSourceFile().isDeclarationFile);
      const other =
        ts.isIdentifier(node) &&
        ((TRANSPORTS.has(node.text) && ts.isNewExpression(node.parent)) || node.text === "sendBeacon");
      if (!isFetch && !other) return;
      const reason = ignoreReason(node);
      if (reason) ignored.push(`${where(node)}: ${reason}`);
      else if (isFetch && ts.isCallExpression(node.parent) && node.parent.expression === node) rawFetch(node.parent);
      else errors.push(`${where(node)}: a network call outside src/lib/http.ts: ${node.parent.getText()}`);
    });
  }
  return { ts, checker, calls, errors, ignored };
}

/* ------------------------------------------------- the part of a schema a call sees */

/**
 * Compares a TypeScript type with a schema and returns the part of the schema
 * the type covers. `direction` is "response" (every value the API may send
 * must fit the type) or "request" (every value of the type must fit the API).
 */
function project({ ts, checker }, schema, type, direction, at, add) {
  const F = ts.TypeFlags;
  const parts = type.isUnion() ? type.types : [type];
  const hasNull = parts.some((t) => t.flags & F.Null);
  const values = parts.filter((t) => !(t.flags & (F.Null | F.Undefined | F.Void)));
  const keep = (result) => (schema.nullable ? { ...result, nullable: true } : result);
  if (schema.type === "any") return { type: "any" };
  if (values.some((t) => t.flags & (F.Any | F.Unknown))) return keep(opaque(without(schema, "nullable"), direction));
  if (direction === "response" && schema.nullable && !hasNull)
    add(`${at}: the API may send null, the app's type says never`);
  if (direction === "request" && hasNull && !schema.nullable) add(`${at}: the app may send null, the API refuses it`);
  if (!values.length) return keep(opaque(without(schema, "nullable"), direction));

  if (schema.type === "union") {
    const results = schema.of.map((member) => {
      const found = [];
      return { found, result: project({ ts, checker }, member, type, direction, at, (m) => found.push(m)) };
    });
    const enough =
      direction === "response" ? results.every((r) => !r.found.length) : results.some((r) => !r.found.length);
    if (!enough) add(results.find((r) => r.found.length).found[0]);
    return { type: "union", of: results.map((r) => r.result), ...(schema.nullable ? { nullable: true } : {}) };
  }

  const wrong = () =>
    add(
      `${at}: the API has ${schema.type}, the app's type is ${checker.typeToString(type, undefined, 0).slice(0, 80)}`,
    );
  const scalar = { string: F.StringLike, integer: F.NumberLike, number: F.NumberLike, boolean: F.BooleanLike };
  if (schema.type in scalar) {
    if (!values.every((t) => t.flags & scalar[schema.type])) wrong();
    else if (schema.enum && values.every((t) => t.isLiteral())) {
      const known = values.map((t) => t.value);
      const odd =
        direction === "response"
          ? schema.enum.filter((v) => !known.includes(v))
          : known.filter((v) => !schema.enum.includes(v));
      if (odd.length && direction === "response")
        add(`${at}: the API may send ${odd.join(", ")}, unknown to the app's type`);
      else if (odd.length) add(`${at}: the app may send ${odd.join(", ")}, which the API refuses`);
    }
    return { ...schema };
  }
  if (!values.every((t) => t.flags & (F.Object | F.Intersection))) {
    wrong();
    return keep(opaque(without(schema, "nullable"), direction));
  }
  const only = values.length === 1 ? values[0] : checker.getNonNullableType(type);
  if (schema.type === "array") {
    const element = checker.getIndexTypeOfType(only, ts.IndexKind.Number);
    if (!element) {
      wrong();
      return keep({ type: "array", items: { type: "any" } });
    }
    return keep({ type: "array", items: project({ ts, checker }, schema.items, element, direction, `${at}[]`, add) });
  }
  if (values.some((t) => checker.isArrayType(t))) {
    wrong();
    return keep(opaque(without(schema, "nullable"), direction));
  }
  const indexed = checker.getIndexTypeOfType(only, ts.IndexKind.String);
  if (schema.type === "map") {
    if (!indexed) return { ...schema };
    return keep({ type: "map", values: project({ ts, checker }, schema.values, indexed, direction, `${at}{}`, add) });
  }
  if (indexed) return keep(opaque(without(schema, "nullable"), direction));

  const properties = {};
  const names = new Set(values.flatMap((t) => checker.getPropertiesOfType(t).map((p) => p.name)));
  const optional = new Set();
  for (const name of [...names].sort()) {
    const having = values.map((t) => checker.getPropertyOfType(t, name));
    if (having.some((p) => !p || p.flags & ts.SymbolFlags.Optional)) optional.add(name);
    const field = schema.properties[name];
    if (!field) {
      add(
        `${at}.${name}: ${direction === "response" ? "read by the app, not sent by the API" : "sent by the app, unknown to the API"}`,
      );
      continue;
    }
    for (const symbol of having) {
      if (!symbol) continue;
      const seen = project({ ts, checker }, field, checker.getTypeOfSymbol(symbol), direction, `${at}.${name}`, add);
      properties[name] = properties[name] ? mergeSchemas(properties[name], seen) : seen;
    }
  }
  if (direction === "request") {
    for (const name of schema.required) {
      if (!names.has(name) || optional.has(name)) add(`${at}.${name}: required by the API, not always sent by the app`);
      properties[name] ??= opaque(schema.properties[name], direction);
    }
  }
  const required = direction === "request" ? { required: schema.required } : {};
  return keep({ type: "object", properties: sortKeys(properties), ...required });
}

/**
 * A value whose inside the app does not type. Read from the API, only its
 * outer type is in the contract; sent to it (rows of an uploaded file), also
 * the fields the API requires, so a newly required one is noticed.
 */
function opaque(schema, direction) {
  const nullable = schema.nullable ? { nullable: true } : {};
  if (schema.type === "object") {
    if (direction === "response") return { type: "object", properties: {}, ...nullable };
    const kept = schema.required.map((name) => [name, opaque(schema.properties[name], direction)]);
    return { type: "object", properties: Object.fromEntries(kept), required: schema.required, ...nullable };
  }
  if (schema.type === "map") return { type: "map", values: { type: "any" }, ...nullable };
  if (schema.type === "array") return { type: "array", items: { type: "any" }, ...nullable };
  if (schema.type === "union") return { type: "any" };
  return schema;
}

/**
 * The contract the calls amount to, taken from `lookup(method, path)` — the
 * OpenAPI for --update, the committed contract for --check — plus every
 * mismatch found on the way.
 */
export function buildContract(found, lookup) {
  const { ts, checker, calls } = found;
  const problems = [...found.errors];
  const endpoints = {};
  for (const call of calls) {
    const hit = lookup(call.method, call.path);
    const add = (message) => problems.push(`${call.at}: ${call.method} ${call.path}: ${message}`);
    if (!hit) {
      add("no such endpoint");
      continue;
    }
    const { key, operation } = hit;
    const entry = { status: operation.status, query: {}, request: null, response: null };

    const queryNames = new Set();
    for (const type of call.query) {
      for (const symbol of checker.getPropertiesOfType(type)) {
        queryNames.add(symbol.name);
        const param = operation.query[symbol.name];
        if (!param) {
          add(`query.${symbol.name}: sent by the app, unknown to the API`);
          continue;
        }
        entry.query[symbol.name] = param;
        const sent = checker.getNonNullableType(checker.getTypeOfSymbol(symbol));
        const literals = (sent.isUnion() ? sent.types : [sent]).filter((t) => t.isStringLiteral() && t.value !== "");
        const refused = param.enum ? literals.map((t) => t.value).filter((v) => !param.enum.includes(v)) : [];
        if (refused.length) add(`query.${symbol.name}: the app may send ${refused.join(", ")}, which the API refuses`);
      }
    }
    for (const [name, param] of Object.entries(operation.query)) {
      if (!param.required) continue;
      entry.query[name] = param;
      if (!queryNames.has(name)) add(`query.${name}: required by the API, not sent by the app`);
    }

    const request = operation.request;
    const sendsBody = Boolean(call.form || call.body?.length);
    if (sendsBody && !request) add("the app sends a body, the API takes none");
    else if (!sendsBody && request?.required) add("the API requires a body, the app sends none");
    else if (sendsBody && Boolean(call.form) !== request.contentType.startsWith("multipart/")) {
      add(`the API takes ${request.contentType}`);
    } else if (call.form) {
      const { properties, required } = request.schema;
      const names = [...new Set([...call.form, ...required])].filter((name) => properties[name]);
      for (const name of call.form) if (!properties[name]) add(`form.${name}: sent by the app, unknown to the API`);
      for (const name of required) if (!call.form.includes(name)) add(`form.${name}: required by the API, not sent`);
      const kept = Object.fromEntries(names.sort().map((name) => [name, properties[name]]));
      entry.request = { ...request, schema: { type: "object", properties: kept, required } };
    } else if (sendsBody) {
      const seen = call.body.map((type) => project({ ts, checker }, request.schema, type, "request", "request", add));
      entry.request = { ...request, schema: seen.reduce(mergeSchemas) };
    }

    const type = call.responseType;
    const reads = type && !(type.flags & (ts.TypeFlags.Void | ts.TypeFlags.Unknown));
    if (reads && !operation.response) add("the app reads a response body, the API sends none");
    else if (reads) entry.response = project({ ts, checker }, operation.response, type, "response", "response", add);

    const before = endpoints[key];
    endpoints[key] = !before
      ? entry
      : {
          status: entry.status,
          query: { ...before.query, ...entry.query },
          request:
            before.request && entry.request
              ? { ...entry.request, schema: mergeSchemas(before.request.schema, entry.request.schema) }
              : (before.request ?? entry.request),
          response: mergeSchemas(before.response, entry.response),
        };
  }
  return { contract: sortKeys({ version: 1, endpoints }), problems: [...new Set(problems)].sort() };
}

const specLookup = (spec) => (method, called) => {
  const offering = Object.keys(spec.paths ?? {}).filter((t) => spec.paths[t][method.toLowerCase()]);
  const template = matchPath(called, offering);
  return template && { key: `${method} ${template}`, operation: describeOperation(spec, template, method) };
};

const contractLookup = (contract) => (method, called) => {
  const offering = Object.keys(contract.endpoints).filter((key) => key.startsWith(`${method} `));
  const template = matchPath(
    called,
    offering.map((key) => key.slice(method.length + 1)),
  );
  return template && { key: `${method} ${template}`, operation: contract.endpoints[`${method} ${template}`] };
};

/** --update: the contract for the calls in `<root>/src`, and where they disagree with the OpenAPI. */
export async function updateContract(root, spec) {
  const found = await collectCalls(root);
  return { ...buildContract(found, specLookup(spec)), ignored: found.ignored };
}

/** --check: where the calls in `<root>/src` disagree with the committed contract. */
export async function checkContract(root, contract) {
  const found = await collectCalls(root);
  const { contract: used, problems } = buildContract(found, contractLookup(contract));
  if (!problems.length && !same(used, contract)) {
    for (const key of Object.keys(contract.endpoints)) {
      if (!used.endpoints[key]) problems.push(`${key}: in the contract, no longer called by the app`);
      else if (!same(used.endpoints[key], contract.endpoints[key])) {
        problems.push(`${key}: the contract holds more than the app uses`);
      }
    }
  }
  return { problems, ignored: found.ignored, calls: found.calls.length };
}

/* ------------------------------------------------------------------------ CLI */

/** JSON with everything that fits on one line on one line, so a diff names the field that changed. */
export function format(value, indent = "") {
  const line = JSON.stringify(value);
  if (line.length + indent.length <= 110 || !value || typeof value !== "object") return line;
  const inner = `${indent} `;
  const [open, close] = Array.isArray(value) ? "[]" : "{}";
  const rows = Array.isArray(value)
    ? value.map((item) => inner + format(item, inner))
    : Object.entries(value).map(([key, item]) => `${inner}${JSON.stringify(key)}: ${format(item, inner)}`);
  return `${open}\n${rows.join(",\n")}\n${indent}${close}`;
}

async function main([mode, file]) {
  const read = (name) => JSON.parse(readFileSync(name, "utf8"));
  const fail = (title, problems) => {
    console.error(`${title}\n${problems.map((p) => `  ✗ ${p}`).join("\n")}`);
    process.exitCode = 1;
  };
  if (mode === "--check" && !file) {
    if (!existsSync(CONTRACT)) return fail("contract/api-contract.json is missing", []);
    const contract = read(CONTRACT);
    const { problems, ignored, calls } = await checkContract(ROOT, contract);
    for (const line of ignored) console.log(`  not an API call — ${line}`);
    if (problems.length) {
      return fail(
        `${problems.length} mismatch(es) between src and contract/api-contract.json. If the API already offers what ` +
          `the app uses, regenerate it: npm run contract:update -- <openapi.json>`,
        problems,
      );
    }
    console.log(`API contract: ${calls} calls match ${Object.keys(contract.endpoints).length} endpoints.`);
  } else if (mode === "--update" && file) {
    const { contract, problems } = await updateContract(ROOT, read(file));
    if (problems.length)
      return fail(`${problems.length} mismatch(es) between src and the API; nothing written.`, problems);
    mkdirSync(path.dirname(CONTRACT), { recursive: true });
    writeFileSync(CONTRACT, `${format(contract)}\n`);
    console.log(`Wrote ${Object.keys(contract.endpoints).length} endpoints to contract/api-contract.json.`);
  } else if (mode === "--against" && file) {
    const contract = read(CONTRACT);
    const problems = compareWithSpec(contract, read(file));
    if (problems.length) return fail(`The API breaks ${problems.length} thing(s) this app relies on:`, problems);
    console.log(`The API satisfies all ${Object.keys(contract.endpoints).length} endpoints this app calls.`);
  } else {
    console.error("usage: api-contract.mjs --check | --update <openapi.json> | --against <openapi.json>");
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
