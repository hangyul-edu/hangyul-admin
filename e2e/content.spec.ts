import type { Page } from "@playwright/test";
import type { Call, MockApi } from "./support/api";
import { Problem } from "./support/api";
import { mockMembers } from "./support/data";
import { expect, test } from "./support/test";

const SAVED = {
  faq_id: "faq_1",
  category: "getting_started",
  published: true,
  order: 0,
  translations: [{ locale: "ko", question: "어떻게 시작하나요?", answer: "앱을 설치하세요." }],
};

/** A FAQ list that keeps what is saved to it. */
function mockFaqs(api: MockApi) {
  const items: object[] = [SAVED];
  api
    .on("GET /admin/support/faqs", () => ({ items }))
    .on("POST /admin/support/faqs", ({ body }: Call) => {
      const created = { ...(body as object), faq_id: `faq_${items.length + 1}`, order: items.length };
      items.push(created);
      return created;
    })
    .on("PATCH /admin/support/faqs/{faq_id}", ({ body }: Call) => {
      items[0] = { ...SAVED, ...(body as object) };
      return items[0];
    });
}

const question = (page: Page) => page.getByLabel(/^질문 \(한국어\)/);
const answer = (page: Page) => page.getByLabel(/^답변 \(한국어\)/);
const unsaved = (page: Page) => page.getByText("저장하지 않은 변경이 있습니다");

test("creating a FAQ", async ({ page, api, signIn }) => {
  mockFaqs(api);
  await signIn();
  await page.goto("/faqs");
  await page.getByRole("button", { name: "+ FAQ 추가" }).click();
  const save = page.getByRole("button", { name: "저장", exact: true });
  await expect(save).toBeDisabled();
  await question(page).fill("환불은 어떻게 하나요?");
  await expect(save).toBeDisabled();
  await answer(page).fill("고객센터로 문의하세요.");
  await save.click();
  await expect(page.getByText("FAQ를 저장했어요.")).toBeVisible();
  await expect(page.getByRole("cell", { name: /고객센터로 문의하세요/ })).toBeVisible();
  expect(api.callsTo("POST /admin/support/faqs")[0].body).toMatchObject({
    translations: [{ locale: "ko", question: "환불은 어떻게 하나요?", answer: "고객센터로 문의하세요." }],
  });
});

test("unsaved edits are asked about, kept on request, and saved", async ({ page, api, signIn }) => {
  mockFaqs(api);
  mockMembers(api);
  await signIn();
  await page.goto("/users");
  await page.getByRole("link", { name: "FAQ" }).click();
  await page.getByRole("button", { name: "수정" }).click();
  await answer(page).fill("스토어에서 앱을 설치하세요.");

  await page.getByRole("button", { name: "취소" }).click();
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole("button", { name: "계속 편집" }).click();
  await expect(answer(page)).toHaveValue("스토어에서 앱을 설치하세요.");

  // The browser's own Back is guarded too.
  await page.goBack();
  await expect(unsaved(page)).toBeVisible();
  await page.getByRole("button", { name: "계속 편집" }).click();
  await expect(page).toHaveURL("/faqs");

  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByText("FAQ를 저장했어요.")).toBeVisible();
  await expect(page.getByText("스토어에서 앱을 설치하세요.")).toBeVisible();
});

test("leaving anyway discards the edit without saving", async ({ page, api, signIn }) => {
  mockFaqs(api);
  await signIn();
  await page.goto("/faqs");
  await page.getByRole("button", { name: "수정" }).click();
  await question(page).fill("버릴 질문");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "나가기" }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByText("어떻게 시작하나요?")).toBeVisible();
  expect(api.callsTo("PATCH /admin/support/faqs/{faq_id}")).toHaveLength(0);
});

test("a save the API refuses keeps what was typed", async ({ page, api, signIn }) => {
  mockFaqs(api);
  api.on("PATCH /admin/support/faqs/{faq_id}", new Problem(503, "service_unavailable"));
  await signIn();
  await page.goto("/faqs");
  await page.getByRole("button", { name: "수정" }).click();
  await answer(page).fill("아직 저장되지 않은 답변");
  await page.getByRole("button", { name: "저장", exact: true }).click();
  await expect(page.getByRole("alert").or(page.getByRole("status")).first()).toBeVisible();
  await expect(answer(page)).toHaveValue("아직 저장되지 않은 답변");
});
