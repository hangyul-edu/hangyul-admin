import { test as base, expect } from "@playwright/test";
import { MockApi } from "./api";

const SESSION_KEY = "hangyul.admin.session.v1";

/** Two tiers with the scopes the API gives them (its ADMIN_ROLE_SCOPES). */
const READ_SCOPES = [
  "users:read",
  "content:read",
  "commerce:read",
  "ops:read",
  "audit:read",
  "analytics:read",
  "learners:read",
  "ai:read",
];
export const SUPER_ADMIN = {
  user_id: "user_admin",
  email: "root@example.test",
  name: "최고 관리자",
  admin_role: "super_admin",
  scopes: [
    ...READ_SCOPES,
    "users:write",
    "content:write",
    "content:review",
    "content:publish",
    "commerce:write",
    "ops:write",
    "ai:write",
    "transcripts:read",
    "exports:create",
    "settings:read",
    "settings:write",
    "admins:manage",
    "proficiency:correct",
    "proficiency:validate",
  ],
};
export const VIEWER = {
  user_id: "user_viewer",
  email: "viewer@example.test",
  name: "조회 담당",
  admin_role: "viewer",
  scopes: READ_SCOPES,
};

interface Fixtures {
  api: MockApi;
  /** Opens the portal with a stored session, as this admin. */
  signIn: (me?: object) => Promise<void>;
}

/**
 * Every test gets a mocked API and fails on what a visitor would never see
 * but we should: an unmocked or off-contract request, a request to another
 * site, an uncaught error, a console error, a Content-Security-Policy violation.
 */
export const test = base.extend<Fixtures>({
  api: [
    async ({ page }, run) => {
      const api = new MockApi();
      await api.attach(page);
      page.on("pageerror", (error) => api.problems.push(`uncaught error: ${error.message}`));
      page.on("console", (message) => {
        // Chromium logs every 4xx answer; the tests that cause one assert what the page shows for it.
        if (message.type() !== "error" || message.text().startsWith("Failed to load resource")) return;
        api.problems.push(`console error: ${message.text()}`);
      });
      await run(api);
      expect(api.problems, "the page misbehaved behind the scenes").toEqual([]);
    },
    { auto: true },
  ],
  signIn: async ({ page, api }, run) => {
    await run(async (me = SUPER_ADMIN) => {
      api.on("GET /admin/me", me);
      const tokens = api.issue();
      const session = {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        accessExpiresAt: Date.now() + 1_800_000,
      };
      await page.goto("/login");
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), [SESSION_KEY, JSON.stringify(session)]);
    });
  },
});

export const storedSession = (page: import("@playwright/test").Page) =>
  page.evaluate((key) => localStorage.getItem(key), SESSION_KEY);

export { expect };
