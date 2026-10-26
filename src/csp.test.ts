import { describe, expect, it } from "vitest";
import {
  HEADER_POLICY,
  assertNoInlineScript,
  cspMetaPlugin,
  documentPolicy,
  insertCspMeta,
  serializePolicy,
} from "./csp";
// The files as committed: Vite reads them at test time.
import vercelConfig from "../vercel.json";
import indexHtml from "../index.html?raw";

type Header = { key: string; value: string };
function vercelHeaders(): Header[] {
  const config = vercelConfig as { headers: { source: string; headers: Header[] }[] };
  const all = config.headers.find((h) => h.source === "/(.*)");
  if (!all) throw new Error('vercel.json has no headers for "/(.*)"');
  return all.headers;
}
function header(name: string): string | undefined {
  return vercelHeaders().find((h) => h.key.toLowerCase() === name.toLowerCase())?.value;
}

/** A policy string as directive → sources, to compare vercel.json's header with HEADER_POLICY. */
function parsePolicy(value: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of value.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name.toLowerCase()] = sources;
  }
  return out;
}

const PRODUCTION = {
  apiBaseUrl: "https://api.talkhangyul.com",
  livekitUrl: "wss://livekit.talkhangyul.com",
};

/** Whether `source` in a narrower policy is also allowed by `allowed`. */
function covered(allowed: readonly string[], source: string): boolean {
  if (allowed.includes(source)) return true;
  if (source.startsWith("'") || source.endsWith(":")) return false;
  const scheme = source.slice(0, source.indexOf(":") + 1);
  return allowed.includes(scheme);
}

describe("the Content-Security-Policy header (vercel.json)", () => {
  const csp = parsePolicy(header("Content-Security-Policy") ?? "");

  it("is HEADER_POLICY word for word", () => {
    expect(header("Content-Security-Policy")).toBe(serializePolicy(HEADER_POLICY));
  });

  it("forbids framing, plugins and a foreign <base>", () => {
    expect(csp["frame-ancestors"]).toEqual(["'none'"]);
    expect(header("X-Frame-Options")).toBe("DENY");
    expect(csp["object-src"]).toEqual(["'none'"]);
    expect(csp["base-uri"]).toEqual(["'self'"]);
    expect(csp["default-src"]).toEqual(["'self'"]);
  });

  it("lets forms post only to the portal", () => {
    expect(csp["form-action"]).toEqual(["'self'"]);
  });

  it("allows no inline script, no eval and no wildcard source", () => {
    expect(csp["script-src"]).not.toContain("'unsafe-inline'");
    for (const sources of Object.values(csp)) {
      expect(sources).not.toContain("'unsafe-eval'");
      expect(sources).not.toContain("*");
      expect(sources).not.toContain("http:");
    }
  });

  it("allows scripts, styles and fonts from the portal only, and no frames", () => {
    expect(csp["script-src"]).toEqual(["'self'"]);
    expect(csp["style-src"]).toEqual(["'self'"]);
    expect(csp["font-src"]).toEqual(["'self'", "data:"]);
    expect(csp["frame-src"]).toEqual(["'none'"]);
  });

  it("keeps the other security headers", () => {
    expect(header("X-Content-Type-Options")).toBe("nosniff");
    expect(header("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });
});

describe("the page's own policy (documentPolicy)", () => {
  it("pins connect-src to this deployment's API and LiveKit server", () => {
    const connect = documentPolicy(PRODUCTION)["connect-src"];
    expect(connect).toContain("https://api.talkhangyul.com");
    expect(connect).toContain("wss://livekit.talkhangyul.com");
    expect(connect).toContain("https://livekit.talkhangyul.com");
    expect(connect).toContain("https://*.cloudflarestream.com");
    expect(connect).toContain("https://upload.videodelivery.net");
    expect(connect).not.toContain("https:");
    expect(connect).not.toContain("wss:");
  });

  it("keeps a plain ws:// LiveKit for a local all-in-one build", () => {
    const connect = documentPolicy({ livekitUrl: "ws://localhost:7880" })["connect-src"];
    expect(connect).toEqual(expect.arrayContaining(["ws://localhost:7880", "http://localhost:7880"]));
  });

  it("needs nothing extra for a same-origin API", () => {
    expect(documentPolicy({ apiBaseUrl: "/api" })["connect-src"][0]).toBe("'self'");
    expect(documentPolicy({})["connect-src"]).not.toContain("/api");
  });

  it("refuses an API address it cannot turn into an origin", () => {
    expect(() => documentPolicy({ apiBaseUrl: "api.example.com" })).toThrow(/VITE_API_BASE_URL/);
    expect(() => documentPolicy({ livekitUrl: "ftp://x.example" })).toThrow(/CSP_LIVEKIT_URL/);
  });

  it("never allows more than the header does", () => {
    for (const env of [PRODUCTION, {}]) {
      const policy = documentPolicy(env);
      for (const [name, sources] of Object.entries(policy)) {
        const allowed = HEADER_POLICY[name] ?? HEADER_POLICY["default-src"];
        for (const source of sources) expect([name, covered(allowed, source)]).toEqual([name, true]);
      }
    }
  });

  it("leaves out frame-ancestors, which a <meta> policy cannot set", () => {
    expect(documentPolicy(PRODUCTION)["frame-ancestors"]).toBeUndefined();
  });
});

describe("the build", () => {
  const html =
    '<!doctype html>\n<html>\n  <head>\n    <meta charset="UTF-8" />\n    <title>x</title>\n  </head>\n</html>';

  it("writes the policy right after <meta charset>", () => {
    const out = insertCspMeta(html, "default-src 'self'");
    expect(out).toMatch(
      /<meta charset="UTF-8" \/>\n {4}<meta http-equiv="Content-Security-Policy" content="default-src 'self'" \/>\n {4}<title>/,
    );
  });

  it("writes this build's policy through the Vite plugin", () => {
    const plugin = cspMetaPlugin(PRODUCTION);
    const hook = plugin.transformIndexHtml as { handler: (html: string) => string };
    expect(hook.handler(html)).toContain(`content="${serializePolicy(documentPolicy(PRODUCTION))}"`);
  });

  it("fails on an inline script and accepts external ones", () => {
    expect(() => assertNoInlineScript("<head><script>alert(1)</script></head>", "index.html")).toThrow(/inline script/);
    expect(() =>
      assertNoInlineScript('<script type="module" crossorigin src="/assets/index.js"></script>', "index.html"),
    ).not.toThrow();
    expect(() =>
      assertNoInlineScript('<script async src="/assets/preload-language-1.js"></script>', "x"),
    ).not.toThrow();
  });

  it("starts from an index.html without inline scripts", () => {
    expect(() => assertNoInlineScript(indexHtml, "index.html")).not.toThrow();
  });
});
