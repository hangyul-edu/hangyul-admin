#!/usr/bin/env node
/**
 * What a finished build must look like before it may replace the live site:
 *
 *   node scripts/check-build.mjs [dist]
 *
 * - index.html and every file it loads are there, and it calls the API the
 *   build was given (VITE_API_BASE_URL);
 * - nothing private is in it: source maps, credentials, developer addresses;
 * - vercel.json still serves it safely (security headers, SPA rewrite) and
 *   still runs the tests before each deployment.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Never in a public bundle. */
const FORBIDDEN = [
  ["a source map reference", /\/[/*]# sourceMappingURL=(?!data:)/],
  // React Router resolves against a bare "http://localhost"; an address with a port or path is a developer's.
  ["a developer's address", /\b(?:https?|wss?):\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])[:/]\w/],
  ["a private network address", /\b(?:https?|wss?):\/\/(?:10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d/],
  ["a tunnel address", /\bngrok(?:-free)?\.(?:app|io|dev)\b|\btrycloudflare\.com\b/],
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an AWS key", /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["a Toss key", /\b(?:live|test)_g?[sc]k_\w{8}/],
  ["a Stripe-style secret key", /\b[sr]k_(?:live|test)_\w{8}/],
  ["a GitHub token", /\bgh[pousr]_[0-9A-Za-z]{30}/],
  ["a SendGrid key", /\bSG\.[\w-]{16,}\.[\w-]{16,}/],
  ["a Slack token", /\bxox[abprs]-\w{8}/],
  ["a Google API key", /\bAIza[\w-]{35}/],
  ["an AI provider key", /\bsk-(?:ant-|proj-)?[\w-]{32,}/],
  ["a database address", /\b(?:postgres(?:ql)?|mysql|redis|mongodb)(?:\+\w+)?:\/\/\S+@/],
];

const filesIn = (dir, base = "") =>
  readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((entry) => {
    const name = path.posix.join(base, entry.name);
    return entry.isDirectory() ? filesIn(dir, name) : [name];
  });

/** What is wrong with the build in `dist`. The matched text is never printed: it may be a secret. */
export function buildProblems(dist, apiBaseUrl = "") {
  if (!existsSync(path.join(dist, "index.html"))) return ["index.html is missing"];
  const problems = [];
  const files = filesIn(dist);
  let scripts = "";
  for (const file of files) {
    if (file.endsWith(".map")) problems.push(`${file}: source maps must not be published`);
    if (path.basename(file).startsWith(".env")) problems.push(`${file}: an environment file`);
    if (!/\.(js|css|html|json|svg|txt|webmanifest)$/.test(file)) continue;
    const text = readFileSync(path.join(dist, file), "utf8");
    if (file.endsWith(".js")) scripts += text;
    for (const [what, pattern] of FORBIDDEN) if (pattern.test(text)) problems.push(`${file}: contains ${what}`);
  }

  const html = readFileSync(path.join(dist, "index.html"), "utf8");
  const loads = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  for (const url of loads) {
    if (!url.startsWith("/")) problems.push(`index.html loads ${url}, which is not part of the build`);
    else if (!files.includes(url.slice(1))) problems.push(`index.html loads ${url}, which is missing`);
  }
  if (!loads.some((url) => /^\/assets\/.+\.js$/.test(url))) problems.push("index.html loads no application script");
  if (!loads.some((url) => /^\/assets\/.+\.css$/.test(url))) problems.push("index.html loads no stylesheet");

  const api = apiBaseUrl.trim().replace(/\/+$/, "");
  if (api) {
    if (!scripts.includes(api)) problems.push("the build does not call VITE_API_BASE_URL");
    if (!html.includes(new URL(api).origin)) problems.push("the page's policy does not allow VITE_API_BASE_URL");
  }
  return problems;
}

/** Directives the policy header must hold exactly: each one is a way in if loosened. */
const POLICY = {
  "default-src": "'self'",
  "script-src": "'self'",
  "object-src": "'none'",
  "base-uri": "'self'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
};
const GATES = ["npm run contract:check", "npm test", "npm run build", "node scripts/check-build.mjs"];

/** What is wrong with how Vercel is told to build and serve. */
export function deploymentProblems(vercel, scripts) {
  const problems = [];
  const everywhere = vercel.headers?.find((rule) => rule.source === "/(.*)")?.headers ?? [];
  const header = (name) => everywhere.find((h) => h.key.toLowerCase() === name)?.value;
  for (const [name, value] of [
    ["x-content-type-options", "nosniff"],
    ["x-frame-options", "DENY"],
    ["referrer-policy", "strict-origin-when-cross-origin"],
  ]) {
    if (header(name) !== value) problems.push(`vercel.json: ${name} must be ${value} on every path`);
  }
  const directives = Object.fromEntries(
    (header("content-security-policy") ?? "").split(";").map((directive) => {
      const [name, ...sources] = directive.trim().split(/\s+/);
      return [name, sources.join(" ")];
    }),
  );
  for (const [name, value] of Object.entries(POLICY)) {
    if (directives[name] !== value) problems.push(`vercel.json: the policy must say ${name} ${value}`);
  }
  if (vercel.outputDirectory !== "dist") problems.push("vercel.json: outputDirectory must be dist");
  const last = vercel.rewrites?.at(-1);
  if (last?.source !== "/(.*)" || last.destination !== "/index.html") {
    problems.push("vercel.json: the last rewrite must send every other path to /index.html");
  }
  if (vercel.buildCommand !== "npm run build:vercel") {
    problems.push("vercel.json: buildCommand must be npm run build:vercel, which tests before it builds");
  }
  if (scripts["build:vercel"] !== GATES.join(" && ")) {
    problems.push(`package.json: build:vercel must be ${GATES.join(" && ")}`);
  }
  return problems;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = (name) => JSON.parse(readFileSync(path.join(ROOT, name), "utf8"));
  const dist = path.resolve(ROOT, process.argv[2] ?? "dist");
  const problems = [
    ...buildProblems(dist, process.env.VITE_API_BASE_URL),
    ...deploymentProblems(read("vercel.json"), read("package.json").scripts),
  ];
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  if (problems.length) process.exitCode = 1;
  else console.log("The build is complete, holds nothing private, and is served as it should be.");
}
