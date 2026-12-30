import { defineConfig, devices } from "@playwright/test";
import { API_ORIGIN, PORT } from "./e2e/support/env";

// End-to-end journeys against the production build, with the API answered by
// the tests themselves (e2e/support/api.ts). Nothing here reaches a real
// server: every request that is not for the served build is intercepted.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.spec.ts", // *.test.ts beside the helpers are Vitest's
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // No retries: a journey that passes only sometimes is a failure to look into.
  retries: 0,
  workers: 2,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx vite build --outDir dist-e2e && npx vite preview --config e2e/preview.config.ts`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { VITE_API_BASE_URL: API_ORIGIN, VITE_MEMBER_APP_URL: "", CSP_LIVEKIT_URL: "", VERCEL: "" },
  },
});
