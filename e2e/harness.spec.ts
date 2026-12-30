import { readFileSync } from "node:fs";
import { expect, test } from "./support/test";
import { API_ORIGIN } from "./support/env";

// Whether the suite would notice: each of these must end up in `api.problems`,
// which fails any other test.

test("the build is served with production's security headers", async ({ page }) => {
  const vercel = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
  const headers = (await page.goto("/login"))!.headers();
  for (const { key, value } of vercel.headers[0].headers) expect(headers[key.toLowerCase()]).toBe(value);
});

test("a policy violation, an uncaught error and a stray request are all caught", async ({ page, api }) => {
  await page.goto("/login");
  await page.evaluate((origin) => {
    const inline = document.createElement("script");
    inline.textContent = "window.injected = true";
    document.head.append(inline);
    setTimeout(() => {
      throw new Error("boom");
    });
    void fetch(`${origin}/admin/unknown`).catch(() => {});
    void fetch(`${origin}/admin/users`).catch(() => {});
    new Image().src = "https://elsewhere.test/pixel.png";
  }, API_ORIGIN);
  for (const problem of [
    /Content Security Policy/,
    /uncaught error: boom/,
    /not in the contract: GET \/admin\/unknown/,
    /no mock for GET \/admin\/users/,
    /a request to another site: GET https:\/\/elsewhere\.test/,
  ]) {
    await expect.poll(() => api.problems.some((p) => problem.test(p)), `${problem}`).toBe(true);
  }
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
  api.problems.length = 0;
});
