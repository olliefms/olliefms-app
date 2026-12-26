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

const rows = (page: Page) => page.getByRole("listitem").filter({ hasText: `Paged ${tag}` });
const pager = (page: Page) => page.getByRole("navigation", { name: "Pages of customers" });

/** A server that counts its lists and can start anywhere in them. */
const counting = async (page: Page) => {
  const items: { name: string }[] = [];
  for (let cursor = ""; ; ) {
    const got = await meanwhile("GET", `customers?q=${tag}&limit=100${cursor && `&cursor=${cursor}`}`);
    items.push(...got.items);
    if (!got.nextCursor) break;
    cursor = got.nextCursor;
  }
  await page.route(/\/v1\/customers\?/, async (route) => {
    const asked = new URL(route.request().url()).searchParams;
    if (asked.get("total") !== "true" || !asked.get("q")) return route.continue();
    const from = Number(asked.get("offset") ?? 0);
    const to = from + Number(asked.get("limit"));
    const found = asked.get("q") === tag ? items : items.filter(({ name }) => name.endsWith("007"));
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        items: found.slice(from, to),
        nextCursor: to < found.length ? "on" : null,
        total: found.length,
      },
    });
  });
  return items.map(({ name }) => name);
};

test("a long list is read a page at a time", async ({ page }) => {
  await signIn(page, await someone("owner"), `/customers?q=${tag}`);
  await expect(rows(page)).toHaveCount(50);
  await expect(pager(page).getByRole("button", { name: "Previous" })).toBeDisabled();
  const first = await rows(page).first().innerText();
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(pager(page)).toContainText("Page 2");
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
  await expect(pager(page)).toContainText("Page 3");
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

test("a server that counts gives numbered pages and a total", async ({ page }, info) => {
  const names = await counting(page);
  await signIn(page, await someone("owner"), `/customers?q=${tag}`);
  await expect(pager(page)).toContainText(`1–50 of ${MANY}`);
  if (info.project.name === "phone") {
    await expect(pager(page).getByRole("button", { name: "Page 3" })).toBeHidden();
    await pager(page).getByRole("button", { name: "Next" }).click();
    await expect(pager(page)).toContainText(`51–100 of ${MANY}`);
    await pager(page).getByRole("button", { name: "Next" }).click();
  } else {
    await pager(page).getByRole("button", { name: "Page 3" }).click();
    await expect(pager(page).getByRole("button", { name: "Page 3" })).toHaveAttribute("aria-current", "page");
  }
  await expect(pager(page)).toContainText(`101–${MANY} of ${MANY}`);
  await expect(rows(page)).toHaveCount(MANY - 100);
  await expect(rows(page).last()).toContainText(names.at(-1) as string);
  await expect(pager(page).getByRole("button", { name: "Next" })).toBeDisabled();
});
