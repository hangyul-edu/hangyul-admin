import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { cspMetaPlugin } from "./src/csp";

// The admin portal is served at the root of its own domain — by this dev
// server, by `vite preview` and by its own Vercel deployment. The API never
// serves the portal. Addresses from when it lived under /admin are sent to
// the same page at the root (vercel.json redirects; src/admin/lib/legacyPath
// in the app for every other host, this dev server included).
//
// The dev server proxies /api → the backend so the browser never makes a
// cross-origin request in development. The portal is reached only through
// its own server; the member app's server does not serve or forward it.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const backend = env.VITE_DEV_BACKEND || "http://127.0.0.1:8000";
  requireApiUrlOnVercel(env);
  warnWithoutLivekitOnVercel(env);
  return {
    plugins: [react(), cspMetaPlugin({ apiBaseUrl: env.VITE_API_BASE_URL, livekitUrl: env.CSP_LIVEKIT_URL })],
    server: {
      port: 5174,
      proxy: {
        "/api": {
          target: backend,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, ""),
        },
      },
    },
    preview: { port: 5174 },
    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: mode !== "production",
      // The portal's own chunks are all under 400 kB (pages load on demand,
      // src/admin/routes.tsx). Only two third-party libraries exceed Vite's
      // 500 kB default, each fetched only when first needed and not
      // splittable further: hls.js (~593 kB, video preview on browsers
      // without native HLS) and livekit-client (~587 kB, the speech test).
      // The limit sits just above them so a new oversized app chunk still
      // warns.
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          // Pages are loaded on demand (src/admin/routes.tsx). An icon or a
          // query hook used by two pages but not the dashboard would
          // otherwise be a chunk of a few hundred bytes, one more request
          // per page open; they travel with the entry instead.
          manualChunks: (id) => {
            if (id.includes("/node_modules/lucide-react/")) return "icons";
            if (id.includes("/node_modules/@tanstack/")) return "query";
            return undefined;
          },
        },
      },
    },
  };
});

/** On Vercel the API is another domain. Without its address the build would
 * fall back to "/api" on the portal's own domain, where the SPA rewrite
 * answers every API call with index.html — so fail the build instead. */
function requireApiUrlOnVercel(env: Record<string, string>): void {
  if (!env.VERCEL) return;
  const url = (env.VITE_API_BASE_URL ?? "").trim();
  if (!/^https:\/\/[^/]/.test(url)) {
    throw new Error(
      `VITE_API_BASE_URL must be the API's https URL (e.g. https://api.example.com) in the Vercel project's ` +
        `environment variables; got ${url ? JSON.stringify(url) : "nothing"}.`,
    );
  }
}

/** The Content-Security-Policy written into the page (src/csp.ts) lets
 * livekit-client reach only the LiveKit server named here. Without it the
 * speech test page cannot stream the microphone, so say so in the build log;
 * a deployment without LiveKit leaves it empty on purpose. */
function warnWithoutLivekitOnVercel(env: Record<string, string>): void {
  if (!env.VERCEL || (env.CSP_LIVEKIT_URL ?? "").trim()) return;
  console.warn(
    "CSP_LIVEKIT_URL is not set: the page's Content-Security-Policy will block LiveKit on the speech test page. " +
      "Set it to the API's LIVEKIT_URL (e.g. wss://livekit.example.com).",
  );
}
