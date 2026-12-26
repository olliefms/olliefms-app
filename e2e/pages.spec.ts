import { expect, type Page, test } from "@playwright/test";
import { meanwhile, signIn, someone } from "./people.js";

const MANY = 110;
let tag = "";
const nameOf = (n: number) => `Paged ${tag} ${String(n).padStart(3, "0")}`;
test.beforeAll(async () => {
  test.setTimeout(120_000);
  tag = crypto.randomUUID().slice(0, 8);
  for (let from = 1; from <= MANY; from += 10)
    await Promise.all(
      Array.from({ length: 10 }, (_, i) => meanwhile("POST", "customers", { name: nameOf(from + i) })),
    );
});

const rows = (page: Page) => page.getByRole("row").filter({ hasText: `Paged ${tag}` });
const pager = (page: Page) => page.getByRole("navigation", { name: "Pages of customers" });

/** An older server: it overlooks what it doesn't know. */
const uncounted = (page: Page) =>
  page.route(/\/v1\/customers\?/, (route) => {
    const url = new URL(route.request().url());
    url.searchParams.delete("total");
    url.searchParams.delete("offset");
    return route.continue({ url: url.href });
  });

test("a long list is read a page at a time", async ({ page }) => {
  await signIn(page, await someone("owner"), `/customers?q=${tag}`);
  await expect(rows(page)).toHaveCount(50);
  await expect(pager(page).getByRole("button", { name: "Previous" })).toBeDisabled();
  const first = await rows(page).first().innerText();
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(pager(page)).toContainText(`51–100 of ${MANY}`);
  await expect(rows(page)).toHaveCount(50);
  await expect(rows(page).first()).not.toHaveText(first);
  // It is read from its top.
  await expect(rows(page).first()).toBeInViewport();
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(rows(page)).toHaveCount(MANY - 100);
  await expect(pager(page).getByRole("button", { name: "Next" })).toBeDisabled();

  // A record opened from a page leads back to it.
  await rows(page).first().getByRole("link").first().click();
  await expect(page).toHaveURL(/customers\/[0-9a-f-]+/);
  await page.goBack();
  await expect(pager(page)).toContainText(`101–${MANY} of ${MANY}`);
  await expect(rows(page)).toHaveCount(MANY - 100);

  // One the list never had is its last.
  await page.goto(`/customers?q=${tag}&page=40`);
  await expect(page).toHaveURL(/page=3/);
  await expect(rows(page)).toHaveCount(MANY - 100);

  // Another search has pages of its own.
  await page.getByRole("searchbox").first().fill(`${tag} 007`);
  await expect(rows(page)).toHaveCount(1);
  await expect(page).not.toHaveURL(/page=/);
  await expect(pager(page)).toHaveCount(0);
});

test("numbered pages open at once, and the last one ends the list", async ({ page }, info) => {
  await signIn(page, await someone("owner"), `/customers?q=${tag}`);
  await expect(pager(page)).toContainText(`1–50 of ${MANY}`);
  const three = pager(page).getByRole("button", { name: "Page 3" });
  if (info.project.name === "phone") {
    await expect(three).toBeHidden();
    await page.goto(`/customers?q=${tag}&page=3`);
  } else {
    await three.click();
    await expect(three).toHaveAttribute("aria-current", "page");
  }
  await expect(pager(page)).toContainText(`101–${MANY} of ${MANY}`);
  await expect(rows(page)).toHaveCount(MANY - 100);
  // Made ten at a time, so the last ten come in any order.
  await expect(rows(page).last()).toContainText(/ (10[1-9]|110)/);
  await expect(pager(page).getByRole("button", { name: "Next" })).toBeDisabled();
});

test("a server that can't count is read page after page", async ({ page }) => {
  await uncounted(page);
  await signIn(page, await someone("owner"), `/customers?q=${tag}`);
  await expect(rows(page)).toHaveCount(50);
  const first = await rows(page).first().innerText();
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(pager(page)).toContainText("Page 2");
  await expect(rows(page).first()).not.toHaveText(first);
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(rows(page)).toHaveCount(MANY - 100);
  await expect(pager(page).getByRole("button", { name: "Next" })).toBeDisabled();
  await page.goto(`/customers?q=${tag}&page=40`);
  await expect(page).toHaveURL(/page=3/);
  await expect(rows(page)).toHaveCount(MANY - 100);
});
