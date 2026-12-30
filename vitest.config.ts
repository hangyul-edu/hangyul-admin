import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Frontend unit/component test runner. Kept separate from vite.config.ts so the
// production build config stays untouched. jsdom + Testing Library; tests mock
// the network boundary (the api clients in src/admin/*Api.ts, or src/lib/http)
// and never hit a real backend.
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // e2e/*.spec.ts are Playwright's; only its helpers' own tests run here.
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs", "e2e/support/**/*.test.ts"],
    // Vitest copies VITE_* from the shell and .env files. Tests expect the
    // defaults, whatever the build they run in (Vercel) or the developer sets.
    env: { VITE_API_BASE_URL: "", VITE_MEMBER_APP_URL: "" },
    css: false,
    // Vercel builds on two cores, where the default (cores - 1) runs the files
    // one at a time: eight minutes of a deployment.
    maxWorkers: process.env.VERCEL ? 2 : undefined,
    // Not vitest's 5 s: a full run on a busy machine slows the longest tests
    // tenfold (a chart sweep, a modal dismissed four ways), and only a test
    // that hangs should fail on time.
    testTimeout: 20_000,
  },
});
