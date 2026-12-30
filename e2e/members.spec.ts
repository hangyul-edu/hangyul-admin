import { MEMBER, mockDashboard, mockMembers } from "./support/data";
import { Problem } from "./support/api";
import { expect, test } from "./support/test";

test("finding a member and opening their account", async ({ page, api, signIn }) => {
  mockMembers(api);
  await signIn();
  await page.goto("/users");
  const search = page.getByPlaceholder("이메일·닉네임·이름·ID·전화번호 검색");
  await search.fill("nobody");
  await search.press("Enter");
  await expect(page.getByText("조건에 맞는 사용자가 없습니다.")).toBeVisible();

  await search.fill("kim@");
  await search.press("Enter");
  await page.getByRole("cell", { name: /김하늘/ }).click();
  await expect(page).toHaveURL("/users/user_kim");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("김하늘");
  await expect(page.getByText("+82 10-****-5678")).toBeVisible();
  for (const tab of ["구독·결제", "학습·게임", "온보딩", "쿠폰·기기"]) {
    await page.getByRole("button", { name: tab }).click();
  }
  await page.goBack();
  await expect(search).toHaveValue("kim@");
});

test("suspending a member asks first, then shows the new state", async ({ page, api, signIn }) => {
  mockMembers(api);
  api.on("PATCH /admin/users/{user_id}", () => {
    api.on("GET /admin/users/{user_id}", { ...MEMBER, status: "suspended" });
    return { user_id: MEMBER.user_id, status: "suspended" };
  });
  await signIn();
  await page.goto("/users/user_kim");
  await page.getByRole("button", { name: "계정 정지" }).click();
  expect(api.callsTo("PATCH /admin/users/{user_id}")).toHaveLength(0);
  await page.getByRole("button", { name: "진행" }).click();
  await expect(page.getByText("변경 사항이 저장되었어요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "정지 해제" })).toBeVisible();
  expect(api.callsTo("PATCH /admin/users/{user_id}")[0].body).toMatchObject({ status: "suspended" });
});

test("the dashboard says so when a figure cannot be loaded, and recovers", async ({ page, api, signIn }) => {
  mockDashboard(api);
  api.on("GET /admin/metrics/overview", new Problem(503, "service_unavailable"));
  await signIn();
  await page.goto("/");
  const retry = page.getByRole("button", { name: "다시 시도" }).first();
  await expect(retry).toBeVisible();
  mockDashboard(api);
  await retry.click();
  await expect(page.getByText("4,321").first()).toBeVisible();
});

test("an old /admin address opens the same page at the root", async ({ page, api, signIn }) => {
  mockMembers(api);
  await signIn();
  await page.goto("/admin/users?q=kim");
  await expect(page).toHaveURL("/users?q=kim");
  await expect(page.getByRole("cell", { name: /김하늘/ })).toBeVisible();
});
