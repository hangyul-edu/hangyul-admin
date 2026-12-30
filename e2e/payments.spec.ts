import type { Page } from "@playwright/test";
import type { MockApi } from "./support/api";
import { Problem } from "./support/api";
import { VIEWER, expect, test } from "./support/test";

const REFUND = "POST /admin/commerce/payments/{payment_id}/refund";
const PAID = {
  payment_id: "pay_1",
  invoice_id: "inv_1",
  user_id: "user_kim",
  user_email: "kim@example.test",
  provider: "toss_card",
  status: "succeeded",
  currency: "krw",
  amount_cents: 9900,
  paid_at: "2026-06-10T00:00:00Z",
  created_at: "2026-06-10T00:00:00Z",
};

const confirmRefund = (page: Page) =>
  page.getByRole("dialog", { name: "환불할까요?" }).getByRole("button", { name: "환불", exact: true }).click();

/** The payments list; no provider is involved, a refund only changes the row. */
function mockPayments(api: MockApi) {
  const show = (changes: object) =>
    api.on("GET /admin/commerce/payments", { items: [{ ...PAID, ...changes }], total: 1, page: 1, page_size: 25 });
  show({});
  api.on(REFUND, () => {
    show({ status: "refunded", refunded_amount_cents: 9900 });
    return { payment_id: "pay_1", status: "refunded", refund_amount_cents: 9900, currency: "krw", amount_cents: 9900 };
  });
  return show;
}

test("refunding a payment takes a reason and a confirmation", async ({ page, api, signIn }) => {
  mockPayments(api);
  await signIn();
  await page.goto("/payments");
  await page.getByRole("button", { name: "환불", exact: true }).click();
  const submit = page.getByRole("button", { name: "환불하기" });
  await expect(submit).toBeDisabled();
  await page.getByLabel("환불 사유").fill("고객 요청");
  await page.getByLabel("환불 금액").fill("99999999");
  await expect(submit).toBeDisabled();
  await page.getByLabel("환불 금액").fill("9900");
  await submit.click();
  await expect(page.getByText("환불할까요?")).toBeVisible();
  expect(api.callsTo(REFUND)).toHaveLength(0);

  await confirmRefund(page);
  await expect(page.getByText(/환불했습니다/)).toBeVisible();
  const sent = api.callsTo(REFUND);
  expect(sent).toHaveLength(1);
  expect(sent[0].body).toMatchObject({ amount_cents: 9900, reason: "고객 요청" });
  expect((sent[0].body as { request_id: string }).request_id).toMatch(/^[0-9a-f-]{36}$/);
});

test("a refund whose outcome is unknown is retried as the same request", async ({ page, api, signIn }) => {
  mockPayments(api);
  api.on(REFUND, new Problem(503, "service_unavailable"));
  await signIn();
  await page.goto("/payments");
  await page.getByRole("button", { name: "환불", exact: true }).click();
  await page.getByLabel("환불 사유").fill("고객 요청");
  await page.getByRole("button", { name: "환불하기" }).click();
  await confirmRefund(page);

  const again = page.getByRole("button", { name: "같은 금액으로 다시 시도" });
  await expect(again).toBeVisible();
  await expect(page.getByLabel("환불 금액")).not.toBeEditable();
  await again.click();
  await confirmRefund(page);
  await expect.poll(() => api.callsTo(REFUND).length).toBe(2);
  const [first, second] = api.callsTo(REFUND);
  expect(second.body).toEqual(first.body);
});

test("an admin who may only read payments is offered no refund", async ({ page, api, signIn }) => {
  mockPayments(api);
  await signIn(VIEWER);
  await page.goto("/payments");
  await expect(page.getByRole("cell", { name: "kim@example.test" })).toBeVisible();
  await expect(page.getByRole("button", { name: "환불", exact: true })).toHaveCount(0);
});
