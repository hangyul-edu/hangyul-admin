import { Problem } from "./support/api";
import { mockDashboard, mockMembers } from "./support/data";
import { SUPER_ADMIN, VIEWER, expect, storedSession, test } from "./support/test";
import type { Page } from "@playwright/test";

async function fillLogin(page: Page, password = "correct horse") {
  await page.getByLabel("이메일").fill("root@example.test");
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
}

test("signing in opens the dashboard", async ({ page, api }) => {
  mockDashboard(api);
  api.on("GET /admin/me", SUPER_ADMIN);
  await page.goto("/users");
  await expect(page).toHaveURL("/login");

  await fillLogin(page);
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByText("4,321").first()).toBeVisible();
  await expect(page.getByText("김하늘").first()).toBeVisible();
  expect(api.callsTo("POST /auth/login/email")[0].body).toEqual({
    email: "root@example.test",
    password: "correct horse",
  });
});

test("a wrong password is explained and leaves nobody signed in", async ({ page, api }) => {
  api.on("POST /auth/login/email", new Problem(401, "invalid_credentials"));
  await page.goto("/login");
  await fillLogin(page, "wrong");
  await expect(page.getByRole("alert")).toContainText("비밀번호");
  await expect(page).toHaveURL("/login");
  expect(await storedSession(page)).toBeNull();
  expect(api.callsTo("POST /auth/token/refresh")).toHaveLength(0);
});

test("a member without an admin role is refused and their session ended", async ({ page, api }) => {
  api.on("GET /admin/me", new Problem(403, "forbidden"));
  await page.goto("/login");
  await fillLogin(page);
  await expect(page.getByRole("alert")).toHaveText("관리자 권한이 없는 계정이에요.");
  expect(await storedSession(page)).toBeNull();
  expect(api.signedIn).toBe(false);
});

test("an expired access token is renewed without the admin noticing", async ({ page, api, signIn }) => {
  mockMembers(api);
  await signIn();
  api.expireAccessToken();
  await page.goto("/users");
  await expect(page.getByRole("cell", { name: /김하늘/ })).toBeVisible();
  expect(api.callsTo("POST /auth/token/refresh")).toHaveLength(1);
});

test("a session ended on the server returns to the sign-in form", async ({ page, api, signIn }) => {
  mockMembers(api);
  await signIn();
  await page.goto("/users");
  await expect(page.getByRole("cell", { name: /김하늘/ })).toBeVisible();

  api.endSession();
  await page.getByRole("cell", { name: /김하늘/ }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByLabel("비밀번호")).toBeVisible();
  expect(await storedSession(page)).toBeNull();
});

test("signing out ends the session on the server and in the browser", async ({ page, api, signIn }) => {
  mockMembers(api);
  await signIn();
  await page.goto("/users");
  await page.getByRole("button", { name: "로그아웃" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "로그아웃" }).click();
  await expect(page).toHaveURL("/login");
  expect(api.signedIn).toBe(false);
  expect(await storedSession(page)).toBeNull();

  await page.goto("/users");
  await expect(page).toHaveURL("/login");
});

test.describe("a lesser role", () => {
  test("sees neither the pages nor the actions it has no scope for", async ({ page, api, signIn }) => {
    mockMembers(api);
    await signIn(VIEWER);
    await page.goto("/users");
    await expect(page.getByRole("cell", { name: /김하늘/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "+ 테스터 계정 생성" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "관리자 계정", exact: true })).toHaveCount(0);

    await page.getByRole("cell", { name: /김하늘/ }).click();
    await expect(page.getByRole("heading", { name: /김하늘/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "계정 정지" })).toHaveCount(0);
  });

  for (const [path, scope] of [
    ["/admins", "admins:manage"],
    ["/settings", "settings:read"],
    ["/notifications", "ops:write"],
  ]) {
    test(`is refused at ${path} without asking the API`, async ({ page, api, signIn }) => {
      await signIn(VIEWER);
      await page.goto(path);
      await expect(page.getByText("접근 권한이 없습니다")).toBeVisible();
      await expect(page.getByText(`'${scope}' 권한이 필요합니다`)).toBeVisible();
      expect(new Set(api.calls.map((call) => call.key))).toEqual(new Set(["GET /admin/me"]));
    });
  }

  test("is told when the API refuses what the page offered", async ({ page, api, signIn }) => {
    api.on("GET /admin/users", new Problem(403, "forbidden"));
    await signIn(VIEWER);
    await page.goto("/users");
    await expect(page.getByText(/권한/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "다시 시도" })).toBeVisible();
  });
});
