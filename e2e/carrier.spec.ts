import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { name }) });
const sheet = (page: Page) => page.getByRole("dialog");
const wide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** A carrier this company is leased to, and a way to make loads for it. */
async function leasedTo() {
  const tag = crypto.randomUUID().slice(0, 6);
  const customer = await meanwhile("POST", "customers", { name: `Carrier ${tag}` });
  const load = async (number: string, amount: number, invoiced = true) => {
    const made = await meanwhile("POST", "loads", {
      loadNumber: `C-${number}-${tag}`,
      customerRef: `FB${number}${tag}`,
      customerId: customer.id,
      kind: "administrative",
      rateItems: [{ type: "linehaul", amount }],
    });
    const invoice = invoiced ? await meanwhile("POST", "invoices", { loadId: made.id }) : undefined;
    return { ...made, ref: `FB${number}${tag}`, invoice };
  };
  return { tag, id: customer.id as string, name: `Carrier ${tag}`, load };
}
const newFor = ({ id, name }: { id: string; name: string }) =>
  `/billing/carrier/new?${new URLSearchParams({ customer: id, name })}`;

test("a pasted statement is matched to its loads, put right and recorded", async ({ page }) => {
  const own = await leasedTo();
  const full = await own.load("1", 1000);
  const short = await own.load("2", 800);
  const fuel = await meanwhile("POST", "expenses", {
    category: "fuel",
    amount: 300,
    paidBy: "company",
    incurredOn: day(-3),
    vendor: "Pilot",
  });
  await meanwhile("POST", `expenses/${fuel.id}/review`, { decision: "approve" });
  await signIn(page, await someone("billing"), "/billing");
  await page.getByRole("link", { name: "Carrier statements" }).click();
  await page.getByRole("link", { name: "Enter statement" }).click();
  await heading(page, "Enter carrier statement");
  await page.getByRole("combobox", { name: "Carrier" }).fill(own.name);
  await page.getByRole("option", { name: own.name }).click();
  await page.getByLabel("Period end").fill(day(-1));
  await page.getByLabel("Net pay, $").fill("1375");
  await button(page, "Paste lines").click();
  await sheet(page)
    .getByLabel("Table")
    .fill(
      [
        "Date\tDescription\tFreight bill\tAmount",
        `${day(-3)}\tLine haul one\t${full.ref}\t1,000.00`,
        `${day(-3)}\tLine haul two\t${short.ref}\t750.00`,
        `${day(-2)}\tFuel purchase\t\t-300.00`,
        `${day(-2)}\tZzyx charge\t\t-75.00`,
      ].join("\n"),
    );
  await sheet(page).getByRole("button", { name: "Add lines" }).click();
  const lines = page.locator(".carrier-line");
  await expect(lines).toHaveCount(4);
  await expect(page.getByText("Adds up.")).toBeVisible();
  // A date on every line doesn't open them all.
  await expect(lines.getByRole("button", { name: /^Less/ })).toHaveCount(0);
  await lines.nth(0).getByRole("button", { name: /^More/ }).click();
  await expect(lines.nth(0).getByLabel("Date")).toHaveValue(day(-3));
  await lines.nth(0).getByRole("button", { name: /^Less/ }).click();
  // What the server makes of them shows before anything is saved.
  await expect(lines.nth(0).getByRole("combobox", { name: "Load" })).toHaveAttribute(
    "placeholder",
    full.loadNumber,
  );
  await expect(lines.nth(2).getByLabel("Category").locator("option").first()).toHaveText("Fuel (suggested)");
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await button(page, "Save draft").click();

  await heading(page, new RegExp(own.name));
  await expect(card(page, "1 to fix before recording")).toContainText("“Zzyx charge”: choose a category.");
  await button(page, "Record", true).click();
  await expect(sheet(page)).toContainText("This statement can't be recorded yet");
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await button(page, /^Set category/).click();
  await sheet(page).getByLabel("Category").selectOption("deduction:insurance");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  const checks = card(page, "Checks");
  await expect(checks).toContainText(`${short.loadNumber} is $50.00 short.`);
  await expect(card(page, "Recording will create")).toContainText("Pays invoices$1,750.00");

  // The expense entered before is the same money, so only the insurance is a new one.
  await checks.getByRole("button", { name: /^Match expenses/ }).click();
  await expect(sheet(page).getByRole("checkbox", { name: /Pilot/ }).first()).toBeVisible();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page, "Recording will create")).toContainText("Expenses entered before$300.00");
  await expect(card(page, "Recording will create")).toContainText("New expenses$75.00");

  await checks.getByRole("button", { name: new RegExp(`Change handling.*${short.loadNumber}`) }).click();
  await sheet(page)
    .getByRole("radio", { name: /write off/ })
    .check();
  await sheet(page).getByLabel("Reason").selectOption("late_delivery");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page, "Recording will create")).toContainText("Written off as short pay$50.00");
  expect(await wide(page)).toBeLessThanOrEqual(0);

  await button(page, "Record", true).click();
  await expect(sheet(page)).toContainText("Pays invoices");
  // The shortage has been decided on.
  await expect(sheet(page)).not.toContainText("to look at first");
  await sheet(page).getByRole("button", { name: "Record" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("Not paid")).toBeVisible();
  expect(await meanwhile("GET", `invoices/${short.invoice.id}`)).toMatchObject({
    status: "paid",
    balance: 0,
  });

  await button(page, "Mark paid", true).click();
  await sheet(page).getByRole("button", { name: "Mark paid" }).click();
  await expect(page.getByText(/^Paid /)).toBeVisible();

  // The payment it made is taken back with the statement, not by itself.
  await page.getByRole("link", { name: "View payment" }).click();
  await button(page, "Void", true).click();
  await sheet(page).getByRole("link", { name: "Void the statement" }).click();
  await heading(page, new RegExp(own.name));
  await button(page, "Void", true).click();
  await sheet(page).getByLabel("Reason").fill("Entered twice");
  await sheet(page).getByRole("button", { name: "Void" }).click();
  await expect(page.getByText("Entered twice")).toBeVisible();
  expect(await meanwhile("GET", `invoices/${full.invoice.id}`)).toMatchObject({ status: "issued" });
});

test("old statements are entered one after another, and say what each load was paid", async ({ page }) => {
  const own = await leasedTo();
  const load = await own.load("1", 900, false);
  const missing = await own.load("2", 400, false);
  await signIn(page, await someone("billing"), newFor(own));
  await page.getByLabel("Period end").fill("2026-06-05");
  await page.getByLabel("Net pay, $").fill("800");
  await page.getByLabel("Closing balance, $").fill("-20");
  await page.getByRole("checkbox", { name: /History only/ }).check();
  const line = page.locator(".carrier-line").first();
  await line.getByLabel("Description").fill("Line haul");
  await line.getByLabel("Freight bill").fill(load.ref);
  await line.getByLabel("Amount, $").fill("780");
  await button(page, "Record and enter next").click();
  await expect(page).toHaveURL(/after=/);
  await expect(page.getByLabel("Period end")).toHaveValue("2026-06-12");
  await expect(page.getByLabel("Opening balance, $")).toHaveValue("-20");
  await expect(page.getByRole("checkbox", { name: /History only/ })).toBeChecked();
  await expect(page.getByLabel("Net pay, $")).toHaveValue("");

  await page.goto(`/billing/carrier/loads?q=${load.loadNumber}`);
  const row = page.getByRole("row").filter({ hasText: load.loadNumber });
  await expect(row).toContainText("Short");
  await expect(row).toContainText("-$120.00");
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await page.goto(`/billing/carrier/loads?q=${missing.loadNumber}`);
  await expect(page.getByRole("row").filter({ hasText: missing.loadNumber })).toContainText("due by");
  await page.goto(`/billing/carrier/loads?q=${load.loadNumber}`);
  await row.getByRole("link", { name: "View" }).click();
  await expect(page.getByText("History only: no payments or expenses.")).toBeVisible();
});

test("a draft is changed and deleted, and one line's details are kept", async ({ page }) => {
  const own = await leasedTo();
  const made = await meanwhile("POST", "carrier-statements", {
    customerId: own.id,
    periodEnd: day(-2),
    netPay: 600,
    lines: [
      { description: "Haul", amount: 650, category: "linehaul", gross: 1000, percent: 65 },
      { description: "Trailer rent", amount: -50, category: "other" },
    ],
  });
  await signIn(page, await someone("fleet_manager"), `/billing/carrier/${made.id}`);
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Net pay, $").fill("590");
  const second = page.locator(".carrier-line").nth(1);
  await expect(second.getByLabel("Category")).toHaveValue("deduction:other");
  await second.getByLabel("Amount, $").fill("-60");
  await button(page, "Save changes").click();
  await expect(card(page, "Lines (2)")).toContainText("-$60.00");
  expect(await meanwhile("GET", `carrier-statements/${made.id}`)).toMatchObject({
    netPay: 590,
    lines: [{ gross: 1000, percent: 65 }, { amount: -60 }],
  });
  await button(page, "Delete", true).click();
  await sheet(page).getByRole("button", { name: "Delete" }).click();
  await heading(page, "Billing");
});

const draftFor = (id: string, body: object) =>
  meanwhile("POST", "carrier-statements", { customerId: id, periodEnd: day(-2), ...body });

test("a line saved without a load stays so until its load is chosen", async ({ page }) => {
  const own = await leasedTo();
  const load = await own.load("1", 1000);
  const made = await draftFor(own.id, {
    netPay: 1100,
    lines: [
      { description: "Line haul", amount: 1000, freightBill: load.ref },
      { description: "Bonus", amount: 100, freightBill: load.ref, loadId: null, category: "other" },
    ],
  });
  const loads = async () =>
    (await meanwhile("GET", `carrier-statements/${made.id}`)).lines.map(
      (line: { loadId: string | null }) => line.loadId,
    );
  await signIn(page, await someone("billing"), `/billing/carrier/${made.id}/edit`);
  const lines = page.locator(".carrier-line");
  await lines.nth(0).getByLabel("Description").fill("Line haul west");
  await expect(lines.nth(1)).toContainText(`${load.loadNumber} has this freight bill.`);
  await button(page, "Save changes").click();
  await expect(card(page, "Lines (2)")).toContainText("Line haul west");
  expect(await loads()).toEqual([load.id, null]);
  await page.getByRole("link", { name: "Edit" }).click();
  await button(page, `Use ${load.loadNumber}`).click();
  await button(page, "Save changes").click();
  await expect(card(page, "Loads (1)")).toContainText("$1,100.00");
  expect(await loads()).toEqual([load.id, load.id]);
});

test("a statement changed meanwhile isn't recorded as it was shown", async ({ page }) => {
  const own = await leasedTo();
  const line = (amount: number) => [{ description: "Bonus", amount, category: "other" }];
  const made = await draftFor(own.id, { netPay: 200, lines: line(200) });
  await signIn(page, await someone("billing"), `/billing/carrier/${made.id}`);
  await button(page, "Record", true).click();
  await expect(sheet(page)).toContainText("$200.00");
  await meanwhile("PATCH", `carrier-statements/${made.id}`, { netPay: 600, lines: line(600) });
  await sheet(page).getByRole("button", { name: "Record" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Someone else changed this statement");
  expect((await meanwhile("GET", `carrier-statements/${made.id}`)).status).toBe("draft");
});

test("after a lost answer the same draft is saved, not a second one", async ({ page }) => {
  const own = await leasedTo();
  await signIn(page, await someone("billing"), newFor(own));
  await page.getByLabel("Period end").fill(day(-1));
  await page.getByLabel("Net pay, $").fill("50");
  let losing = true;
  await page.route("**/v1/carrier-statements", async (route) => {
    if (route.request().method() !== "POST" || !losing) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await button(page, "Save draft").click();
  await expect(page.getByRole("alert")).toContainText("may already be saved", { timeout: 15_000 });
  losing = false;
  await expect(page.getByLabel("Net pay, $")).toBeDisabled();
  await button(page, "Save draft").click();
  await heading(page, new RegExp(own.name));
  const { items } = await meanwhile("GET", `carrier-statements?customerId=${own.id}`);
  expect(items).toHaveLength(1);
});

test("checks are settled one after another, and a voided one is entered again", async ({ page }) => {
  const own = await leasedTo();
  const made = await draftFor(own.id, {
    netPay: 70,
    statementNumber: "W-9",
    lines: [
      { description: "Bonus", amount: 100, category: "other" },
      { description: "Zzyx one", amount: -10 },
      { description: "Zzyx two", amount: -20 },
    ],
  });
  // Slow to read again, as on a phone.
  await page.route(`**/v1/carrier-statements/${made.id}`, async (route) => {
    if (route.request().method() === "GET") await new Promise((done) => setTimeout(done, 700));
    await route.fallback();
  });
  await signIn(page, await someone("billing"), `/billing/carrier/${made.id}`);
  for (const [name, left] of [
    ["one", "1 to fix before recording"],
    ["two", /^(Checks|No problems found)$/],
  ] as const) {
    await button(page, new RegExp(`Set category.*Zzyx ${name}`)).click();
    await sheet(page).getByLabel("Category").selectOption("deduction:insurance");
    await sheet(page).getByRole("button", { name: "Save" }).click();
    await expect(sheet(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: left })).toBeVisible();
  }
  await button(page, "Record", true).click();
  await sheet(page).getByRole("button", { name: "Record" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await button(page, "Void", true).click();
  await sheet(page).getByLabel("Reason").fill("Wrong insurance");
  await sheet(page).getByRole("button", { name: "Void" }).click();
  await page.getByRole("link", { name: "Enter again" }).click();
  await expect(page.getByLabel("Statement number")).toHaveValue("W-9");
  await expect(page.getByLabel("Period end")).toHaveValue(day(-2));
  await expect(page.locator(".carrier-line")).toHaveCount(3);
  await button(page, "Save draft").click();
  await expect(page.getByText("Draft", { exact: true })).toBeVisible();
  await expect(card(page, "Lines (3)")).toContainText("-$20.00");
});

test("an older server, or the feature off, leaves no way to them", async ({ page }) => {
  await page.route("**/v1/me", async (route) => {
    const answer = await route.fetch();
    const me = await answer.json();
    const features = me.features.filter((one: string) => one !== "carrier_statements");
    await route.fulfill({ response: answer, json: { ...me, features } });
  });
  await signIn(page, await someone("billing"), "/billing");
  await heading(page, "Billing");
  await expect(page.getByRole("link", { name: "Payments" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Carrier statements" })).toHaveCount(0);
});
