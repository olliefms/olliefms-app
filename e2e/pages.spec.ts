import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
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
    url.searchParams.delete("sort");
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
  await expect(rows(page).last()).toContainText(nameOf(MANY));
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
  // Nor can it sort, so nothing offers to.
  await expect(page.getByRole("button", { name: "Customer", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Sort")).toHaveCount(0);
});

test("a list is sorted by its headings, and on a phone by a box", async ({ page }, info) => {
  const phone = info.project.name === "phone";
  await signIn(page, await someone("owner"), `/customers?q=${tag}&page=2`);
  await expect(rows(page).first()).toContainText(nameOf(51));
  const heading = page.getByRole("columnheader", { name: "Customer" });
  const last = () =>
    phone
      ? page.getByLabel("Sort").selectOption({ label: "Customer ▼" })
      : heading.getByRole("button").click();
  if (!phone) await expect(heading).toHaveAttribute("aria-sort", "ascending");
  await last();
  // Another order starts from its first page, and the address keeps it.
  await expect(page).toHaveURL(/sort=-name/);
  await expect(page).not.toHaveURL(/page=/);
  await expect(rows(page).first()).toContainText(nameOf(MANY));
  await page.reload();
  await expect(rows(page).first()).toContainText(nameOf(MANY));
  await pager(page).getByRole("button", { name: "Next" }).click();
  await expect(rows(page).first()).toContainText(nameOf(MANY - 50));
  if (phone) await page.getByLabel("Sort").selectOption("Default");
  else {
    await expect(heading).toHaveAttribute("aria-sort", "descending");
    await heading.getByRole("button").click();
  }
  await expect(rows(page).first()).toContainText(nameOf(1));
  await expect(page).not.toHaveURL(/sort=/);
});

test("every list the server sorts takes each of its orders", async ({ page }, info) => {
  test.skip(info.project.name === "phone", "The same lists, with a box for the headings.");
  test.setTimeout(120_000);
  await equipment();
  const customer = await meanwhile("POST", "customers", { name: `Sorted ${tag}` });
  const load = await meanwhile("POST", "loads", {
    loadNumber: `S-${tag}`,
    customerId: customer.id,
    kind: "administrative",
    rateItems: [{ type: "linehaul", amount: 100 }],
  });
  await meanwhile("POST", "invoices", { loadId: load.id });
  await signIn(page, await someone("owner"), "/customers");
  await expect(page.getByRole("heading", { name: "Customers", level: 1 })).toBeVisible();
  for (const [path, ...names] of [
    ["/fleet/trucks", "Unit", "Inspection due", "Registration"],
    ["/fleet/trailers", "Unit", "Inspection due", "Registration"],
    ["/fleet/drivers", "Driver", "License expires", "Medical card expires"],
    ["/facilities", "Facility", "City"],
    ["/loads/all", "Load", "Customer", "Pickup", "Delivery", "Rate"],
    ["/trips/all", "Trip", "Starts", "Ends"],
    ["/billing/all", "Invoice", "Customer", "Date", "Due", "Balance"],
  ] as const) {
    await page.goto(path);
    for (const name of names) {
      const heading = page.getByRole("columnheader", { name, exact: true });
      const way = await heading.getAttribute("aria-sort");
      await heading.getByRole("button").click();
      await expect(heading).toHaveAttribute("aria-sort", way === "ascending" ? "descending" : "ascending");
      await expect(page.getByRole("alert")).toHaveCount(0);
    }
  }
});
