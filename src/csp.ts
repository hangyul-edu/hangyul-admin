/**
 * The admin portal's Content-Security-Policy. Build-time only: vite.config.ts
 * and the tests import this, the portal never does.
 *
 * Two policies are enforced together, and a request must pass both:
 *
 * - HEADER_POLICY, sent by Vercel (vercel.json, which must repeat it word for
 *   word: csp.test.ts). It cannot vary per deployment, so it is the upper
 *   bound: exact script, style and font hosts, no inline script or style, no
 *   eval, no plugins, no frames in or out; fetches only over https/wss.
 * - documentPolicy(), written into index.html as a <meta> at build time
 *   (cspMetaPlugin). It knows the build's own environment, so it pins
 *   connect-src to this deployment's API and LiveKit server. A <meta> policy
 *   cannot carry frame-ancestors, which is why the header exists at all.
 *
 * Where each source comes from:
 * - script: the bundle and public/boot-watchdog.js. The build fails if an
 *   inline script appears.
 * - style: the bundle's CSS and the Google Fonts stylesheet (index.html).
 *   React's `style` props go through the CSSOM, which CSP does not govern;
 *   nothing writes style attributes as markup (the watchdog builds its
 *   message with DOM calls for this reason).
 * - img / media: the API's /media redirects to presigned storage URLs, TTS
 *   audio is a presigned URL, lecture video previews are Cloudflare Stream
 *   HLS. The storage bucket, CDN and Stream account are admin-editable
 *   settings on the API, so a host list fixed at build time would break the
 *   first time an operator changes them; these two stay at any https host
 *   (plus blob: for local previews of picked files and hls.js's MediaSource,
 *   and data: for small inlined images).
 * - connect: the API (REST and SSE), LiveKit's signalling (wss) and its https
 *   validate call (the speech test page), hls.js fetching Stream playlists
 *   and segments, and the tus upload of lecture videos to Cloudflare
 *   (upload.videodelivery.net, the Location the API's direct upload returns).
 * - worker: hls.js runs its transmuxer in a worker built from a blob: URL.
 */

import type { Plugin } from "vite";

export type Policy = Readonly<Record<string, readonly string[]>>;

const FONT_CSS = "https://fonts.googleapis.com";
const FONT_FILES = "https://fonts.gstatic.com";
// Cloudflare Stream playback: customer-<code>.cloudflarestream.com, where the
// code is an admin-editable API setting.
const STREAM_PLAYBACK = "https://*.cloudflarestream.com";
const STREAM_UPLOAD = "https://upload.videodelivery.net";

const ANY_HTTPS_MEDIA = ["'self'", "data:", "blob:", "https:"];
const HEAD: Policy = {
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", FONT_CSS],
  "font-src": ["'self'", "data:", FONT_FILES],
  "img-src": ANY_HTTPS_MEDIA,
  "media-src": ANY_HTTPS_MEDIA,
};
const TAIL: Policy = {
  "frame-src": ["'none'"],
  "worker-src": ["'self'", "blob:"],
  "manifest-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'self'"],
  "form-action": ["'self'"],
};

export const HEADER_POLICY: Policy = {
  ...HEAD,
  "connect-src": ["'self'", "https:", "wss:"],
  ...TAIL,
  "frame-ancestors": ["'none'"],
};

export type BuildEnv = {
  /** VITE_API_BASE_URL — empty means the same origin ("/api"). */
  apiBaseUrl?: string;
  /** CSP_LIVEKIT_URL — the LiveKit URL the API hands out (its LIVEKIT_URL). */
  livekitUrl?: string;
};

export function documentPolicy(env: BuildEnv): Policy {
  return {
    ...HEAD,
    "connect-src": unique([
      "'self'",
      ...apiOrigins(env.apiBaseUrl),
      ...livekitOrigins(env.livekitUrl),
      STREAM_PLAYBACK,
      STREAM_UPLOAD,
    ]),
    ...TAIL,
  };
}

export function serializePolicy(policy: Policy): string {
  return Object.entries(policy)
    .map(([name, sources]) => [name, ...sources].join(" "))
    .join("; ");
}

export function parsePolicy(value: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const part of value.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) out[name.toLowerCase()] = sources;
  }
  return out;
}

function apiOrigins(url: string | undefined): string[] {
  const value = (url ?? "").trim();
  // Relative ("/api") or empty: the portal's own origin, already 'self'.
  if (!value || value.startsWith("/")) return [];
  return [origin(value, "VITE_API_BASE_URL")];
}

/** livekit-client signals over ws(s) and calls the same host over http(s)
 * (`/rtc/validate`) when a connection fails. */
function livekitOrigins(url: string | undefined): string[] {
  const value = (url ?? "").trim();
  if (!value) return [];
  const parsed = new URL(origin(value, "CSP_LIVEKIT_URL"));
  const secure = parsed.protocol === "wss:" || parsed.protocol === "https:";
  return [`${secure ? "wss" : "ws"}://${parsed.host}`, `${secure ? "https" : "http"}://${parsed.host}`];
}

function origin(value: string, name: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${name} must be an absolute URL for the Content-Security-Policy; got ${JSON.stringify(value)}.`);
  }
  if (!["https:", "http:", "wss:", "ws:"].includes(parsed.protocol)) {
    throw new Error(`${name} must be an http(s) or ws(s) URL; got ${JSON.stringify(value)}.`);
  }
  return `${parsed.protocol}//${parsed.host}`;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

/** Matches a <script> element that has no src: an inline script. */
export const INLINE_SCRIPT = /<script\b(?![^>]*\bsrc\s*=)[^>]*>/i;

/**
 * Writes documentPolicy() into the built index.html, right after <meta
 * charset> so it is in force before anything loads, and fails the build if
 * the page carries an inline script the policy would block. Build only: the
 * dev server's HMR client is inline and nothing deployed runs it.
 */
export function cspMetaPlugin(env: BuildEnv): Plugin {
  const content = serializePolicy(documentPolicy(env));
  return {
    name: "hangyul:csp-meta",
    apply: "build",
    enforce: "post",
    transformIndexHtml: {
      order: "post",
      handler: (html) => insertCspMeta(html, content),
    },
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === "asset" && file.fileName.endsWith(".html") && typeof file.source === "string") {
          assertNoInlineScript(file.source, file.fileName);
        }
      }
    },
  };
}

export function insertCspMeta(html: string, content: string): string {
  const charset = /<meta\s+charset=[^>]*>/i.exec(html);
  if (!charset) throw new Error("index.html has no <meta charset> to put the Content-Security-Policy after.");
  const at = charset.index + charset[0].length;
  return `${html.slice(0, at)}\n    <meta http-equiv="Content-Security-Policy" content="${content}" />${html.slice(at)}`;
}

export function assertNoInlineScript(html: string, fileName: string): void {
  const match = INLINE_SCRIPT.exec(html);
  if (match) {
    throw new Error(
      `${fileName} has an inline script (${match[0]}), which the Content-Security-Policy blocks. ` +
        `Load it from a file instead (src/csp.ts).`,
    );
  }
}
