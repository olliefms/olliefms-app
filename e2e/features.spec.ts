import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";

const SWITCHES = "an owner turns a feature off, and on again";

// Switches are the whole company's, and other tests run meanwhile. Only one that no other test uses is
// really switched here. For the others the browser alone is told that they are off.
test.afterEach(async ({ page }, { title, project }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // Only by the run that turned it off: another one ending meanwhile would turn it back on under it.
  if (title === SWITCHES && project.name !== "phone")
    await meanwhile("PATCH", "settings/features", { scale_tickets: true });
});

const without = (page: Page, ...off: string[]) =>
  page.route("**/v1/me", async (route) => {
    const answer = await route.fetch();
    const me = await answer.json();
    await route.fulfill({
      response: answer,
      json: { ...me, features: me.features.filter((one: string) => !off.includes(one)) },
    });
  });
const row = (page: Page, name: string) =>
  page.getByRole("region", { name: "Features" }).getByRole("listitem").filter({ hasText: name });
const sheet = (page: Page) => page.getByRole("dialog");

test(SWITCHES, async ({ page }, { project }) => {
  test.skip(project.name === "phone", "The company has one switch, so only one of the two sizes turns it.");
  await signIn(page, await someone("owner"), "/settings/features");
  const tickets = row(page, "Scale tickets");
  await expect(tickets).toContainText("On");
  await tickets.getByRole("button", { name: "Turn off Scale tickets" }).click();
  await expect(sheet(page)).toContainText("Past records stay readable");
  await sheet(page).getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Scale tickets: turned off." })).toBeVisible();
  await expect(tickets).toContainText("Off since");
  expect((await meanwhile("GET", "me")).features).not.toContain("scale_tickets");
  // The rest of the app follows at once.
  await page.getByRole("link", { name: "Truck tablets" }).click();
  await expect(page.locator("dt", { hasText: "Permit book" })).toBeVisible();
  await expect(page.locator("dt", { hasText: "Scale tickets" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "Features" }).click();
  await tickets.getByRole("button", { name: "Turn on Scale tickets" }).click();
  await sheet(page).getByRole("button", { name: "Turn on" }).click();
  await expect(tickets).toContainText("On");
  expect((await meanwhile("GET", "me")).features).toContain("scale_tickets");
});

test("turning a feature off names what goes with it, and says why it can't", async ({ page }) => {
  await signIn(page, await someone("owner"), "/settings/features");
  const sent: unknown[] = [];
  await page.route("**/v1/settings/features", (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 409,
      contentType: "application/problem+json",
      headers: { "access-control-allow-origin": "*" },
      json: { type: "https://olliefms.org/problems/feature-in-use", title: "Conflict", status: 409 },
    });
  });
  await row(page, "Invoicing").getByRole("button", { name: "Turn off Invoicing" }).click();
  await expect(sheet(page)).toContainText(
    "Also turns off Receivables, Factoring, Carrier statements and Accounting",
  );
  await sheet(page).getByRole("button", { name: "Turn off" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Set factored customers to direct billing");
  expect(sent).toEqual([
    { invoicing: false, receivables: false, factoring: false, carrier_statements: false, accounting: false },
  ]);
});

test("a feature that is off leaves the menu, and its old records can still be read and voided", async ({
  page,
}) => {
  const tag = crypto.randomUUID().slice(0, 6);
  const customer = await meanwhile("POST", "customers", { name: `Was billed ${tag}`, paymentTermsDays: 30 });
  const load = await meanwhile("POST", "loads", {
    loadNumber: `F-${tag}`,
    customerId: customer.id,
    kind: "administrative",
    rateItems: [{ type: "linehaul", amount: 900 }],
  });
  const { id, invoiceNumber } = await meanwhile("POST", "invoices", { loadId: load.id });
  await without(
    page,
    "invoicing",
    "receivables",
    "factoring",
    "carrier_statements",
    "accounting",
    "driver_pay",
  );
  await signIn(page, await someone("owner"), "/billing");
  await heading(page, "Invoicing");
  await expect(page.getByText("Turned off for your company.")).toBeVisible();
  await expect(page.locator('a[href="/billing"], a[href="/accounting"], a[href="/driver-pay"]')).toHaveCount(
    0,
  );

  await page.goto(`/loads/${load.id}`);
  await page.getByRole("link", { name: invoiceNumber }).click();
  await expect(page).toHaveURL(new RegExp(`/billing/invoices/${id}$`));
  await expect(page.getByText("Past records are read-only.")).toBeVisible();
  await heading(page, "$900.00 owed");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Void" })).toBeVisible();

  await page.goto("/billing/invoices/new");
  await expect(page.getByText("Turned off for your company.")).toBeVisible();
  await page.goto("/billing/all");
  await page.getByRole("button", { name: "View past records" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Billing" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Record payment" })).toHaveCount(0);
});

test("with permits off, Compliance still watches licenses and registrations", async ({ page }) => {
  await without(page, "compliance");
  await signIn(page, await someone("owner"), "/compliance");
  await heading(page, "Compliance");
  await expect(page.getByRole("heading", { name: "Expirations, next 12 months" })).toBeVisible();
  await expect(page.getByRole("link", { name: "All records" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add record" })).toHaveCount(0);
});

test("a write that is refused because its feature went off is followed by the app", async ({ page }) => {
  await signIn(page, await someone("owner"), "/expenses");
  await heading(page, "Expenses");
  await without(page, "expenses", "ifta");
  await page.route("**/v1/expenses", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 403,
          contentType: "application/problem+json",
          headers: { "access-control-allow-origin": "*" },
          json: {
            type: "https://olliefms.org/problems/feature-off",
            title: "Feature Off",
            status: 403,
            detail: "Your company has switched expenses off.",
          },
        })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "Add expense" }).first().click();
  await sheet(page).getByLabel("Category").selectOption("parking");
  await sheet(page).getByLabel("Amount, $").fill("12");
  await sheet(page).getByRole("button", { name: "Record" }).click();
  await expect(page.getByText("Turned off for your company.")).toBeVisible();
  await expect(page.locator('a[href="/expenses"]')).toHaveCount(0);
});

/** An invoice for one load, and who it is for. */
async function billed() {
  const tag = crypto.randomUUID().slice(0, 6);
  const customer = await meanwhile("POST", "customers", { name: `Billed ${tag}`, paymentTermsDays: 30 });
  const load = await meanwhile("POST", "loads", {
    loadNumber: `B-${tag}`,
    customerId: customer.id,
    kind: "administrative",
    rateItems: [{ type: "linehaul", amount: 900 }],
  });
  return meanwhile("POST", "invoices", { loadId: load.id });
}

test("with receivables off an invoice is marked paid, and what was paid can be taken back", async ({
  page,
}) => {
  const { id, invoiceNumber } = await billed();
  await without(page, "receivables", "factoring");
  await signIn(page, await someone("owner"), `/billing/invoices/${id}`);
  await heading(page, "$900.00 owed");
  await expect(page.getByRole("link", { name: "Record payment" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Payments" })).toHaveCount(0);
  await page.getByRole("button", { name: "Mark paid" }).click();
  await sheet(page).getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${invoiceNumber} marked paid.` })).toBeVisible();
  expect((await meanwhile("GET", `invoices/${id}`)).status).toBe("paid");
  // The payment it made is on the invoice, and is voided there.
  const payments = page.locator("section").filter({ has: page.getByRole("heading", { name: "Payments" }) });
  await payments.getByRole("link").first().click();
  await expect(page.getByText("Past records are read-only.")).toBeVisible();
  await page.getByRole("button", { name: "Void" }).click();
  await sheet(page).getByLabel("Reason").fill("Not paid after all");
  await sheet(page).getByRole("button", { name: "Void" }).click();
  await expect.poll(async () => (await meanwhile("GET", `invoices/${id}`)).status).toBe("issued");
});

test("with factoring off a factor can still be taken off an invoice", async ({ page }) => {
  const factor = await meanwhile("POST", "factors", {
    name: `Factor ${crypto.randomUUID().slice(0, 6)}`,
    remitTo: { line1: "1 Bank St", city: "Dallas", state: "TX" },
    advanceRate: 90,
    feePercent: 3,
    reservePercent: 7,
    recourseDays: 90,
  });
  const { id } = await billed();
  await meanwhile("PUT", `invoices/${id}/factoring`, { factorId: factor.id });
  await without(page, "factoring");
  await signIn(page, await someone("owner"), `/billing/invoices/${id}`);
  await page.getByRole("button", { name: "Don't sell" }).click();
  await sheet(page).getByRole("button", { name: "Collect directly" }).click();
  await expect.poll(async () => (await meanwhile("GET", `invoices/${id}`)).factorId).toBeNull();
  await expect(page.getByRole("heading", { name: "Factoring" })).toHaveCount(0);
});

test("Settings leads to the past records of a feature that is off", async ({ page }) => {
  await without(page, "driver_pay");
  await page.route("**/v1/settings/features", async (route) => {
    const answer = await route.fetch();
    const { features } = await answer.json();
    await route.fulfill({
      response: answer,
      json: {
        features: features.map((one: { name: string }) =>
          one.name === "driver_pay" ? { ...one, on: false, offSince: "2026-01-05T00:00:00.000Z" } : one,
        ),
      },
    });
  });
  await signIn(page, await someone("owner"), "/settings/features");
  await page.getByRole("link", { name: "Past records of Driver pay" }).click();
  await expect(page.getByText("Past records are read-only.")).toBeVisible();
  await page.getByRole("link", { name: "Rates" }).click();
  await expect(page.getByRole("button", { name: /Edit schedule|Edit rates/ })).toHaveCount(0);
});
