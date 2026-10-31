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
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // Not vitest's 5 s: a full run on a busy machine slows the longest tests
    // tenfold (a chart sweep, a modal dismissed four ways), and only a test
    // that hangs should fail on time.
    testTimeout: 20_000,
  },
});
