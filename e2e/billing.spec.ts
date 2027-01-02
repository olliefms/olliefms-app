import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld } from "./world.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const group = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });

/** A customer of its own, with a way to make loads that can be billed at once. */
async function company(more: object = {}) {
  const tag = crypto.randomUUID().slice(0, 6);
  const customer = await meanwhile("POST", "customers", {
    name: `Bills ${tag}`,
    paymentTermsDays: 30,
    ...more,
  });
  const load = (number: string, amount: number) =>
    meanwhile("POST", "loads", {
      loadNumber: `B-${number}-${tag}`,
      customerId: customer.id,
      kind: "administrative",
      rateItems: [{ type: "linehaul", amount }],
    });
  const invoice = async (number: string, amount: number, dates: object = {}) =>
    meanwhile("POST", "invoices", { loadId: (await load(number, amount)).id, ...dates });
  return { tag, name: `Bills ${tag}`, id: customer.id as string, load, invoice };
}
const late = { invoicedOn: day(-50), dueOn: day(-20) };

test("a load is billed from the list, sent, and corrected", async ({ page }) => {
  const own = await company();
  const { loadNumber } = await own.load("1", 1500.5);
  await signIn(page, await someone("billing"), "/billing");
  await heading(page, "Billing");
  const need = page.getByRole("listitem").filter({ hasText: `${loadNumber} ready to invoice, $1,500.50` });
  await need.getByRole("button", { name: "Create invoice" }).click();
  await expect(page.getByRole("dialog")).toContainText("$1,500.50");
  await page.getByRole("dialog").getByLabel("Invoice notes").fill("Thank you");
  await page.getByRole("dialog").getByRole("button", { name: "Create invoice" }).click();
  await heading(page, "$1,500.50 owed");
  await expect(page.getByText("Not sent.")).toBeVisible();

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Method" })).toHaveValue("portal");
  await page.getByLabel("Confirmation or tracking number").fill("UP-77");
  await page.getByRole("button", { name: "Record", exact: true }).click();
  await expect(group(page, "Sent").getByRole("listitem")).toContainText("UP-77");
  await expect(page.getByRole("button", { name: "Resend" })).toBeVisible();

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await saved).suggestedFilename()).toMatch(/^INV-.*\.pdf$/);

  await page.getByRole("button", { name: "Correct" }).click();
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByRole("dialog").getByLabel("Due").fill(day(60));
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  expect((await sent).postDataJSON()).toEqual({ dueOn: day(60) });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await button(page, "Void", true).click();
  await page.getByLabel("Reason").fill("Wrong rate");
  await button(page, "Void", true).click();
  await expect(page.getByText("Wrong rate")).toBeVisible();
  await expect(page.getByRole("button", { name: "Void" })).toHaveCount(0);
});

test("a load without its papers is billed only with a reason", async ({ page }) => {
  const { loads } = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  await signIn(page, await someone("billing"), `/loads/${loads.delivered}`);
  await page.getByRole("button", { name: "Create invoice" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create invoice" }).click();
  await expect(dialog.getByRole("alert")).toContainText("pod");
  await dialog.getByLabel("Reason to invoice without them").fill("The customer has it");
  await dialog.getByRole("button", { name: "Create invoice" }).click();
  await heading(page, "$2,345.00 owed");
  await expect(page.getByText("The customer has it")).toBeVisible();
});

test("a late invoice is chased, and leaves the list until the day it was promised", async ({ page }) => {
  const own = await company();
  const { invoiceNumber } = await own.invoice("LATE", 700, late);
  await signIn(page, await someone("billing"), "/billing");
  const need = page.getByRole("listitem").filter({ hasText: `${invoiceNumber} is` });
  await expect(need).toContainText("days late, $700.00");
  await need.getByRole("button", { name: "Log contact" }).click();
  await page.getByLabel("Notes").fill("The check goes out Friday");
  await page.getByLabel("Promised payment date").fill(day(5));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(need).toHaveCount(0);
  await page.goto(`/billing/all?q=${invoiceNumber}`);
  await page.getByRole("link", { name: invoiceNumber }).click();
  await expect(page.getByText("The check goes out Friday")).toBeVisible();
});

test("one check pays several invoices, and a rest that won't be paid is taken off", async ({ page }) => {
  const own = await company();
  const first = await own.invoice("A", 100.1, late);
  const second = await own.invoice("B", 200.2);
  await signIn(page, await someone("billing"), `/billing/invoices/${second.id}`);
  await page.getByRole("link", { name: "Record payment" }).click();
  await heading(page, "Record payment");
  await page.getByLabel("Amount, $").fill("300.30");
  await page.getByLabel("Check number or reference").fill(`CK-${own.tag}`);
  const line = (number: string) => page.getByRole("group", { name: new RegExp(number) });
  await expect(line(second.invoiceNumber).getByLabel("Pays, $")).toHaveValue("200.20");
  await expect(line(first.invoiceNumber).getByLabel("Pays, $")).toHaveValue("100.10");
  await line(first.invoiceNumber).getByLabel("Pays, $").fill("90");
  await line(first.invoiceNumber).getByLabel("Difference $10.10").selectOption("lumper_not_reimbursed");
  await expect(page.getByText("$10.10 unapplied.")).toBeVisible();
  await line(second.invoiceNumber).getByLabel("Pays, $").fill("250");
  await expect(page.getByText("Over by $39.70.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save payment" })).toBeDisabled();
  await line(second.invoiceNumber).getByLabel("Pays, $").fill("200.20");
  await page.getByRole("button", { name: "Save payment" }).click();
  await heading(page, `$300.30 from ${own.name}`);
  await expect(group(page, "Applied to")).toContainText("won't be paid. Short pay, lumper not reimbursed");
  await page.getByRole("link", { name: first.invoiceNumber }).click();
  await expect(page.getByText(/^Paid /).first()).toBeVisible();

  // What is left on account pays the next one.
  const third = await own.invoice("C", 10.1);
  await page.goto("/billing");
  await group(page, /^Unapplied payments/)
    .getByRole("link", { name: own.name })
    .click();
  await page.getByRole("link", { name: "Apply payment" }).click();
  await expect(line(third.invoiceNumber).getByLabel("Pays, $")).toHaveValue("10.10");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(group(page, "Applied to")).toContainText(third.invoiceNumber);

  await button(page, "Void", true).click();
  await page.getByLabel("Reason").fill("It bounced");
  await button(page, "Void", true).click();
  await expect(page.getByText("It bounced")).toBeVisible();
  expect((await meanwhile("GET", `invoices/${second.id}`)).balance).toBe(200.2);
});

test("a short payment can be written off, and added charges billed", async ({ page }) => {
  const own = await company();
  const invoice = await own.invoice("SHORT", 500);
  await meanwhile("POST", "payments", {
    customerId: own.id,
    method: "ach",
    receivedOn: day(0),
    amount: 450,
    applications: [{ invoiceId: invoice.id, amount: 450 }],
  });
  await signIn(page, await someone("billing"), "/billing");
  const need = page.getByRole("listitem").filter({ hasText: `${invoice.invoiceNumber} was paid short` });
  await need.getByRole("button", { name: "Write off balance" }).click();
  await expect(page.getByRole("dialog").getByLabel("Amount, $")).toHaveValue("50.00");
  await page.getByRole("dialog").getByLabel("Reason").selectOption("rate_dispute");
  await page.getByRole("button", { name: "Reduce balance" }).click();
  await expect(need).toHaveCount(0);

  const load = invoice.load.id;
  const { rateItems } = await meanwhile("GET", `loads/${load}`);
  await meanwhile("PATCH", `loads/${load}`, {
    rateItems: [{ id: rateItems[0].id }, { type: "detention", amount: 75 }],
  });
  await page.goto(`/loads/${load}`);
  await page.getByRole("button", { name: "Bill additions" }).click();
  await expect(page.getByRole("dialog")).not.toContainText("$500.00");
  await page.getByRole("button", { name: "Create invoice" }).click();
  await heading(page, "$75.00 owed");
  await expect(page.getByRole("link", { name: invoice.invoiceNumber, exact: true })).toBeVisible();
});

test("the month shows what is due by week, and what came in", async ({ page }) => {
  const own = await company();
  const { invoiceNumber } = await own.invoice("MONTH", 320, { invoicedOn: day(0), dueOn: day(0) });
  await signIn(page, await someone("billing"), "/billing/month");
  await expect(group(page, /^Due /).getByRole("listitem").filter({ hasText: invoiceNumber })).toContainText(
    "$320.00",
  );
  await page.getByRole("link", { name: "Later" }).click();
  await expect(page.getByRole("link", { name: "This month" })).toBeVisible();
  await expect(
    group(page, /^Due before/)
      .getByRole("listitem")
      .filter({ hasText: invoiceNumber }),
  ).toBeVisible();
});

test("a payment whose answer is lost is recorded once", async ({ page }) => {
  const own = await company();
  const invoice = await own.invoice("LOST", 100);
  await signIn(page, await someone("billing"), `/billing/invoices/${invoice.id}`);
  await page.getByRole("link", { name: "Record payment" }).click();
  await page.getByLabel("Amount, $").fill("100");
  await expect(page.getByLabel("Pays, $")).toHaveValue("100.00");
  // A wheel over the box scrolls the page, and leaves the sum alone.
  await page.getByLabel("Amount, $").hover();
  if (test.info().project.name === "desktop") await page.mouse.wheel(0, 200);
  await expect(page.getByLabel("Amount, $")).toHaveValue("100");
  await page.route("**/v1/payments", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByRole("alert")).toContainText("won't be duplicated", { timeout: 30_000 });
  // The invoice is settled by now, and other pages would show it.
  await expect
    .poll(async () => (await meanwhile("GET", `invoices/${invoice.id}`)).status, { timeout: 10_000 })
    .toBe("paid");
  await page.waitForTimeout(3_000);
  await expect(page.getByLabel("Pays, $")).toHaveValue("100.00");
  await page.unroute("**/v1/payments");
  await page.getByRole("button", { name: "Save payment" }).click();
  await heading(page, `$100.00 from ${own.name}`);
  const { items } = await meanwhile("GET", `payments?customerId=${own.id}`);
  expect(items).toHaveLength(1);
  expect(items[0].unapplied).toBe(0);
});

test("an invoice sheet follows charges that others change, and stays until it has saved", async ({
  page,
}) => {
  const own = await company();
  const load = await own.load("LIVE", 1000);
  await signIn(page, await someone("billing"), `/loads/${load.id}`);
  await page.getByRole("button", { name: "Create invoice" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("$1,000.00");
  await meanwhile("PATCH", `loads/${load.id}`, { rateItems: [{ type: "linehaul", amount: 2500 }] });
  await expect(dialog).toContainText("The charges changed", { timeout: 15_000 });
  await expect(dialog.locator(".total")).toContainText("$2,500.00");
  await page.route("**/v1/invoices", async (route) => {
    await new Promise((done) => setTimeout(done, 1_500));
    await route.continue();
  });
  await dialog.getByRole("button", { name: "Create invoice" }).click();
  await expect(dialog.getByRole("button", { name: "Saving…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await heading(page, "$2,500.00 owed");
});

test("a customer who is sent no invoices isn't emailed by default, and a void one isn't owed", async ({
  page,
}) => {
  const own = await company({
    invoiceEmails: ["ap@example.com"],
    invoiceDelivery: { method: "none" },
  });
  const invoice = await own.invoice("NONE", 777);
  await signIn(page, await someone("billing"), "/billing");
  await expect(group(page, /^\d+ needs? attention$|^Nothing needs attention$/)).toBeVisible();
  await expect(page.getByRole("main").getByText(own.name)).toHaveCount(0);
  await page.goto(`/billing/invoices/${invoice.id}`);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByText("This customer isn't sent invoices.")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Method" })).toHaveValue("");
  await page.getByRole("button", { name: "Cancel" }).click();
  await meanwhile("POST", `invoices/${invoice.id}/void`, { reason: "Test" });
  await page.goto(`/billing/all?q=${invoice.invoiceNumber}`);
  const row = page.getByRole("row").filter({ hasText: invoice.invoiceNumber });
  await expect(row).toContainText("Void");
  await expect(row.getByRole("cell").last()).toHaveText("$0.00");
});

test("payments that can't be read say so, and a day can be typed", async ({ page }) => {
  await signIn(page, await someone("billing"), "/billing/payments");
  await page.getByLabel("Received from").focus();
  await page.keyboard.type("03152026");
  await expect(page).toHaveURL(/since=2026-03-15/);
  await expect(page.getByLabel("Received from")).toHaveValue("2026-03-15");
  await page.route("**/v1/payments?*", (route) => route.fulfill({ status: 403, body: "{}" }));
  await page.goto("/billing/month");
  await expect(page.getByRole("alert")).toContainText("Payments can't be shown", { timeout: 30_000 });
});

test("a dispatcher bills loads, and sees no payments", async ({ page }) => {
  const own = await company();
  const { id } = await own.load("DISP", 640);
  await signIn(page, await someone("dispatcher"), "/billing");
  await heading(page, "Billing");
  await expect(page.getByRole("link", { name: "Payments" })).toHaveCount(0);
  await page.goto(`/loads/${id}`);
  await button(page, "Create invoice").click();
  await page.getByRole("dialog").getByRole("button", { name: "Create invoice" }).click();
  await heading(page, "$640.00 owed");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Record payment" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Payments" })).toHaveCount(0);
});
