import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildProblems, deploymentProblems } from "./check-build.mjs";

const API = "https://api.example.test";
let dist;
beforeEach(() => {
  dist = mkdtempSync(path.join(tmpdir(), "dist-"));
  mkdirSync(path.join(dist, "assets"));
  write(
    "index.html",
    `<meta content="connect-src ${API}"><script src="/assets/a.js"></script><link href="/assets/a.css">`,
  );
  write("assets/a.js", `fetch("${API}/x");new URL("http://localhost");`);
  write("assets/a.css", "body{}");
});
afterEach(() => rmSync(dist, { recursive: true, force: true }));
const write = (name, text) => writeFileSync(path.join(dist, name), text);

describe("buildProblems", () => {
  it("accepts a complete, clean build", () => expect(buildProblems(dist, `${API}/`)).toEqual([]));

  // Joined at run time, so that this file never looks like it holds a secret.
  it.each([
    ["localhost", ["http://local", "host:8000/api"], /developer's address/],
    ["a tunnel", ["https://x.ngrok-", "free.app"], /tunnel address/],
    ["an AWS key", ["AKIA", "ABCDEFGHIJKLMNOP"], /AWS key/],
    ["a Toss key", ["live_", "sk_abcdefgh123"], /Toss key/],
    ["a Toss widget key", ["test_", "gsk_abcdefgh123"], /Toss key/],
    ["a private key", ["-----BEGIN RSA ", "PRIVATE KEY-----"], /private key/],
    ["a database address", ["postgresql+asyncpg://", "user:pw@db/x"], /database address/],
    ["a source map reference", ["//# source", "MappingURL=a.js.map"], /source map/],
  ])("refuses %s without printing it", (_, parts, message) => {
    write("assets/b.js", parts.join(""));
    const problems = buildProblems(dist, API).join();
    expect(problems).toMatch(message);
    expect(problems).not.toContain(parts.join(""));
  });

  it("refuses a published map, a missing file and a build for another API", () => {
    write("assets/a.js.map", "{}");
    expect(buildProblems(dist, API).join()).toMatch(/a\.js\.map: source maps/);
    rmSync(path.join(dist, "assets/a.css"));
    expect(buildProblems(dist, API).join()).toMatch(/a\.css, which is missing/);
    expect(buildProblems(dist, "https://other.test").join()).toMatch(/does not call VITE_API_BASE_URL/);
    rmSync(path.join(dist, "index.html"));
    expect(buildProblems(dist)).toEqual(["index.html is missing"]);
  });
});

describe("deploymentProblems", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const read = (name) => JSON.parse(readFileSync(path.join(root, name), "utf8"));
  const { scripts } = read("package.json");

  it("accepts this repository's settings", () => expect(deploymentProblems(read("vercel.json"), scripts)).toEqual([]));

  it.each([
    ["a build that skips the tests", (v) => (v.buildCommand = "npm run build"), /tests before it builds/],
    ["a missing rewrite", (v) => (v.rewrites = []), /last rewrite/],
    ["no headers", (v) => (v.headers = []), /script-src 'self'/],
    [
      "inline scripts",
      (v) => {
        const csp = v.headers[0].headers.find((h) => h.key === "Content-Security-Policy");
        csp.value = csp.value.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'");
      },
      /script-src 'self'/,
    ],
  ])("refuses %s", (_, change, message) => {
    const vercel = read("vercel.json");
    change(vercel);
    expect(deploymentProblems(vercel, scripts).join()).toMatch(message);
  });

  it("refuses a build script that lost a gate", () => {
    const gutted = { ...scripts, "build:vercel": "npm run build" };
    expect(deploymentProblems(read("vercel.json"), gutted).join()).toMatch(/build:vercel must be/);
  });
});
