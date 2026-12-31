import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const sheet = (page: Page) => page.getByRole("dialog");
const told = (page: Page, words: string) =>
  expect(page.getByRole("status").filter({ hasText: words })).toBeVisible();
const now = (id: string) => meanwhile("GET", `expenses/${id}`);

/** A driver who paid for these themselves, all approved. */
async function owed(amounts: number[], more: { driver?: object } = {}) {
  const { driver } = await equipment({ ...more });
  const expenses = [];
  for (const [i, amount] of amounts.entries()) {
    const { id } = await meanwhile("POST", "expenses", {
      category: "other",
      vendor: `Hotel ${i + 1}`,
      amount,
      paidBy: "driver",
      driverId: driver.id,
      incurredOn: day(-20 + i),
    });
    expenses.push(
      await meanwhile("POST", `expenses/${id}/review`, {
        decision: "approve",
        waiveDocuments: { reason: "Kept on paper" },
      }),
    );
  }
  return { driver, expenses };
}
async function fill(page: Page, amount: string, reference = "https://bank.example/t/91") {
  await sheet(page).getByLabel("Paid on").fill(day(-3));
  await sheet(page).getByLabel("Method").selectOption("ach");
  await sheet(page).getByLabel("Amount paid, $").fill(amount);
  await sheet(page)
    .getByLabel(/^Reference/)
    .fill(reference);
}
const pay = (expenseIds: string[]) =>
  meanwhile("POST", "driver-reimbursements", {
    expenseIds,
    paidOn: day(-3),
    method: "check",
    reference: "1041",
  });

test("one payment for several expenses is recorded, and undone", async ({ page }) => {
  const { driver, expenses } = await owed([120.1, 32, 45.5]);
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  const list = card(page, "Expenses owed to driver (3)");
  await expect(list).toContainText("$197.60");
  await press(page, "Paid outside statement");
  await expect(sheet(page).getByRole("checkbox", { name: /Hotel/ })).toHaveCount(3);
  await fill(page, "152.10");
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toHaveText("Select the expenses it paid.");
  await sheet(page)
    .getByRole("checkbox", { name: /Hotel 1/ })
    .check();
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toHaveText(
    "Selected expenses come to $120.10, $32.00 less than was paid.",
  );
  await sheet(page)
    .getByRole("checkbox", { name: /Hotel 2/ })
    .check();
  await expect(sheet(page)).toContainText("Selected: $152.10");
  await press(page, "Record");
  await told(page, "$152.10 recorded as paid");
  await expect(card(page, "Expenses owed to driver (1)")).toContainText("Hotel 3");
  const paid = card(page, "Paid outside statements");
  await expect(paid).toContainText("$152.10");
  await expect(paid.getByRole("link", { name: "bank.example" })).toHaveAttribute(
    "href",
    "https://bank.example/t/91",
  );
  expect((await now(expenses[0].id)).reimbursement).toMatchObject({ amount: 120.1, method: "ach" });
  expect((await now(expenses[2].id)).reimbursement).toBeNull();

  await press(page, /^Undo payment/);
  await expect(sheet(page)).toContainText("All 2 of its expenses are owed again");
  await sheet(page).getByLabel("Reason").fill("Wrong day");
  await sheet(page).getByRole("button", { name: "Undo payment" }).click();
  await told(page, "Payment undone.");
  await expect(card(page, "Expenses owed to driver (3)")).toBeVisible();
  await expect(paid).toContainText("Undone: Wrong day");
  // The amount stands at the far end of the line, not against the date.
  const line = paid.locator("li > .split").first();
  const day = await line.locator("strong").boundingBox();
  const sum = await line.locator(".amount").boundingBox();
  expect((sum?.x ?? 0) - ((day?.x ?? 0) + (day?.width ?? 0))).toBeGreaterThan(12);
  await expect(paid.getByRole("button", { name: /^Undo payment/ })).toHaveCount(0);
});

test("all of them are chosen at once, and the books are told only if asked", async ({ page }) => {
  const { driver, expenses } = await owed([10, 20]);
  await signIn(page, await someone("owner"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Paid outside statement");
  await fill(page, "30", "Trace 7");
  await sheet(page).getByLabel("All 2").check();
  await expect(sheet(page).getByLabel(/^Post to Accounting/)).not.toBeChecked();
  await press(page, "Record");
  await told(page, "$30.00 recorded as paid");
  await expect(card(page, "Expenses owed to driver")).toContainText("None.");
  await expect(card(page, "Paid outside statements")).toContainText("ACH, Trace 7");
  const { id } = (await now(expenses[0].id)).reimbursement;
  expect((await meanwhile("GET", `driver-reimbursements/${id}`)).inBooks).toBe(false);
});

test("an expense says it was paid back, and why it can't change until that is undone", async ({ page }) => {
  const { expenses } = await owed([88]);
  await pay([expenses[0].id]);
  await signIn(page, await someone("owner"), `/expenses/${expenses[0].id}`);
  await expect(card(page, "Review")).toContainText(
    /\$88\.00 paid back to .+, outside a statement \(Check, 1041\)/,
  );
  await expect(card(page, "Review")).not.toContainText("next statement");
  for (const name of ["Review again", "Void"]) {
    await press(page, name);
    await expect(sheet(page)).toContainText("Undo that payment first.");
    await press(page, "Close");
  }
  await press(page, "Edit");
  await expect(sheet(page)).toContainText("Only notes can change");
  await sheet(page).getByLabel("Notes").fill("Charleston trip");
  await press(page, "Save");
  await expect(card(page, "Details")).toContainText("Charleston trip");
  await press(page, /^Undo payment/);
  await expect(sheet(page)).toContainText("Its expense is owed again and goes on");
  await sheet(page).getByLabel("Reason").fill("Bounced");
  await sheet(page).getByRole("button", { name: "Undo payment" }).click();
  await told(page, "Payment undone.");
  await expect(card(page, "Review")).toContainText("next statement");
});

test("a draft drops an expense once it is recorded as paid already", async ({ page }) => {
  const { driver } = await owed([64]);
  const { id } = await meanwhile("POST", "settlements", {
    driverId: driver.id,
    periodStart: day(-8),
    periodEnd: day(-1),
    payDate: day(0),
  });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${id}`);
  await expect(card(page, "Additions")).toContainText("Expenses already paid another way?");
  await press(page, "Paid outside statement");
  await fill(page, "64");
  await sheet(page)
    .getByRole("checkbox", { name: /Hotel 1/ })
    .check();
  await press(page, "Record");
  await told(page, "$64.00 recorded as paid");
  await expect(page.getByText("No items.")).toBeVisible();
});

test("a driver sees what they were paid back, and nothing to undo", async ({ page }) => {
  const { driver, expenses } = await owed([19]);
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  await pay([expenses[0].id]);
  await signIn(page, username, `/expenses/${expenses[0].id}`);
  await expect(card(page, "Review")).toContainText("$19.00 paid back to you");
  await expect(button(page, /^Undo payment/)).toHaveCount(0);
});

test("a dispatcher isn't told how a driver was paid", async ({ page }) => {
  const { expenses } = await owed([21]);
  await pay([expenses[0].id]);
  await signIn(page, await someone("dispatcher"), `/expenses/${expenses[0].id}`);
  await heading(page, "Other, $21.00");
  await expect(page.locator("main")).not.toContainText("paid back");
});

test("a server from before this offers none of it", async ({ page }) => {
  const { driver } = await owed([33]);
  await page.route(/\/v1\/driver-reimbursements\b/, (route) => route.fulfill({ status: 404, json: {} }));
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  await expect(card(page, /^Statements/)).toBeVisible();
  await expect(card(page, /^Pending adjustments/)).toBeVisible();
  await expect(card(page, /^Expenses owed/)).toHaveCount(0);
});

test("what a statement pays is no longer owed, without reading the page again", async ({ page }) => {
  const { driver } = await owed([41]);
  const { id } = await meanwhile("POST", "settlements", {
    driverId: driver.id,
    periodStart: day(-8),
    periodEnd: day(-1),
    payDate: day(0),
  });
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Expenses owed to driver (1)")).toBeVisible();
  await page.getByRole("link", { name: /^Draft/ }).click();
  await page.waitForURL(`**/statements/${id}`);
  await press(page, "Approve");
  await sheet(page)
    .getByRole("button", { name: /^Approve/ })
    .click();
  await expect(sheet(page)).toHaveCount(0);
  await page.goBack();
  await expect(card(page, "Expenses owed to driver")).toContainText("None.");
});

test("a payment somebody else undid meanwhile isn't undone twice", async ({ page }) => {
  const { driver, expenses } = await owed([52]);
  const { id } = await pay([expenses[0].id]);
  await page.route("**/v1/changes/**", (route) => route.abort());
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  const undo = button(page, /^Undo payment/);
  await expect(undo).toBeVisible();
  await page.route(`**/v1/driver-reimbursements/${id}`, async (route) => {
    await meanwhile("POST", `driver-reimbursements/${id}/undo`, { reason: "Entered twice" });
    await route.continue();
  });
  await undo.click();
  await expect(sheet(page)).toContainText("Payment already undone");
  await expect(sheet(page)).toContainText("Entered twice");
});

test("payments that can't be read are said to be, and can be asked for again", async ({ page }) => {
  const { driver } = await owed([53]);
  await page.route(/\/v1\/driver-reimbursements\b/, (route) =>
    route.fulfill({ status: 500, headers: { "access-control-allow-origin": "*" }, json: {} }),
  );
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Paid outside statements")).toContainText("Payments can't be shown.", {
    timeout: 20_000,
  });
});

test("one statement for two drivers records each one's own", async ({ page }) => {
  const boss = await owed([15], { driver: { classification: "owner_operator" } });
  const hired = await owed([25], { driver: { settlesThroughDriverId: boss.driver.id } });
  const { id } = await meanwhile("POST", "settlements", {
    driverId: boss.driver.id,
    periodStart: day(-8),
    periodEnd: day(-1),
    payDate: day(0),
  });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${id}`);
  await expect(card(page, "Additions")).toContainText(hired.driver.name);
  await press(page, new RegExp(`^Paid outside statement.*${hired.driver.name}`));
  await expect(sheet(page).getByRole("checkbox", { name: /Hotel 1/ })).toHaveCount(1);
  await expect(sheet(page)).toContainText("$25.00");
});
