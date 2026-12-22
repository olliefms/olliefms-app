import { expect, type Page, test } from "@playwright/test";
import { day } from "./fleet.js";
import { heading, meanwhile, signIn, someone } from "./people.js";

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).click();
const sheet = (page: Page) => page.getByRole("dialog");
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const row = (page: Page, words: string | RegExp) => page.getByRole("listitem").filter({ hasText: words });
const tag = () => crypto.randomUUID().slice(0, 6).toUpperCase();

/** The books are opened once for a whole company, three whole months back. */
const START = (() => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 3, 1)).toISOString().slice(0, 10);
})();
test.beforeAll(async () => {
  await expect(async () => {
    // Two workers can open them at the same moment, and one of them is refused.
    await meanwhile("POST", "accounting/books", { startsOn: START }).catch(() => {});
    await meanwhile("GET", "accounting/books");
  }).toPass({ timeout: 30_000 });
});

const accounts = async () =>
  (await meanwhile("GET", "accounting/accounts")).items as { id: string; number: string; name: string }[];
const numbered = async (number: string) => {
  const found = (await accounts()).find((account) => account.number === number);
  if (!found) throw new Error(`no account ${number}`);
  return found.id;
};
const vendor = (name: string, more: object = {}) =>
  meanwhile("POST", "accounting/vendors", { name, termsDays: 30, ...more });
/** The day bank accounts start on, in a month that no test closes. */
const OPENED = day(-40);
/** A bank account of its own, with this much in the books from the first. */
async function bank(opening: number, kind: "bank" | "card" = "bank") {
  const name = `${kind === "bank" ? "Checking" : "Visa"} ${tag()}`;
  const account = await meanwhile("POST", "accounting/accounts", {
    number: `9${tag()}`,
    name,
    type: kind === "bank" ? "asset" : "liability",
  });
  await meanwhile("POST", "accounting/entries", {
    entryOn: OPENED,
    memo: `Opening ${name}`,
    lines: [
      { accountId: account.id, [opening < 0 ? "credit" : "debit"]: Math.abs(opening) },
      { accountId: await numbered("3900"), [opening < 0 ? "debit" : "credit"]: Math.abs(opening) },
    ],
  });
  const { id } = await meanwhile("POST", "accounting/bank-accounts", { accountId: account.id, kind });
  return { id, name, accountId: account.id as string };
}
const paidFrom = async (from: string, amount: number, reference: string) => {
  const { id: vendorId, name } = await vendor(`Shop ${tag()}`);
  const bill = await meanwhile("POST", "accounting/bills", {
    vendorId,
    billNumber: tag(),
    billedOn: day(-20),
    lines: [{ accountId: await numbered("5200"), amount }],
  });
  await meanwhile("POST", "accounting/bill-payments", {
    vendorId,
    paidOn: day(-10),
    method: "check",
    accountId: from,
    reference,
    applications: [{ billId: bill.id }],
  });
  return name as string;
};
const us = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8)}/${iso.slice(0, 4)}`;

test("the books are opened from the app", async ({ page }) => {
  let sent: unknown;
  const username = await someone("billing");
  // Every other test needs them open, so here the server is made to say that they aren't.
  await page.route("**/v1/accounting/books", async (route) => {
    if (route.request().method() === "POST") {
      sent = route.request().postDataJSON();
      await route.fulfill({
        status: 409,
        json: { status: 409, detail: "Stopped here", type: "x/accounting-state" },
      });
    } else
      await route.fulfill({
        status: 409,
        contentType: "application/problem+json",
        json: {
          status: 409,
          title: "Conflict",
          detail: "x",
          type: "https://olliefms.org/problems/books-not-open",
        },
      });
  });
  await signIn(page, username, "/accounting/bills");
  await expect(page.getByRole("heading", { name: "The books aren't open yet" })).toBeVisible();
  await press(page, "Open the books");
  await sheet(page).getByLabel("The first day the books cover").fill(START);
  await sheet(page).getByLabel("The fiscal year starts in").selectOption("July");
  await sheet(page).getByLabel("Driver pay earned").uncheck();
  await sheet(page).getByRole("button", { name: "Open the books" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Stopped here");
  expect(sent).toEqual({
    startsOn: START,
    fiscalYearStartMonth: 7,
    basis: "accrual",
    accrueRevenue: true,
    accrueDriverPay: false,
  });
});

test("a vendor is added, and its bill entered with an expense, paid in part and then in full", async ({
  page,
}) => {
  const name = `Delta Repair ${tag()}`;
  const expense = await meanwhile("POST", "expenses", {
    category: "repair",
    amount: 240.1,
    paidBy: "company",
    incurredOn: day(-5),
    vendor: name,
  });
  await meanwhile("POST", `expenses/${expense.id}/review`, { decision: "approve" });
  const username = await someone("billing");
  await signIn(page, username, "/accounting/bills/vendors");
  await press(page, "Add a vendor");
  await sheet(page).getByLabel("Name").fill(name);
  await sheet(page).getByLabel("What its bills are usually for").selectOption({ label: "5200 Repairs" });
  await sheet(page).getByLabel("Days until a bill is due").fill("10");
  await sheet(page).getByLabel("Form 1099").selectOption("Services (1099-NEC)");
  await sheet(page).getByRole("button", { name: "Add the vendor" }).click();
  await said(page, `${name} is added.`);
  await page.getByRole("link", { name }).click();
  await heading(page, name);
  await expect(page.getByText("Missing")).toBeVisible();
  await page.getByRole("link", { name: "Enter a bill" }).click();
  const number = `D-${tag()}`;
  await page.getByLabel("Bill number").fill(number);
  await expect(page.getByText(/Left empty, it is due/)).toBeVisible();
  await page.getByLabel("Amount, $").fill("60.20");
  await page.getByLabel("What for").fill("Lights");
  await page.getByRole("checkbox", { name: /240\.10/ }).check();
  await expect(page.getByText("The bill comes to $300.30")).toBeVisible();
  await press(page, "Enter the bill");
  await said(page, `Bill ${number} is entered, $300.30.`);
  await heading(page, `Bill ${number} from ${name}`);
  await expect(page.getByText("5200 Repairs, Lights")).toBeVisible();

  await page.getByRole("link", { name: "Record a payment" }).click();
  const box = page.getByLabel(`Bill ${number}, $`);
  await expect(box).toHaveValue("300.30");
  await box.fill("100");
  await page.getByLabel("Check number or reference").fill("2201");
  await press(page, "Record the payment");
  await said(page, `$100.00 to ${name} is recorded.`);
  await page.getByRole("link", { name: `Bill ${number}` }).click();
  await expect(page.getByText(/\$200\.30 left/)).toBeVisible();
  // What was paid was paid for these lines.
  await page.getByRole("link", { name: "Change" }).click();
  await expect(page.getByText(/can't change once something was paid/)).toBeVisible();
  await page.getByRole("link", { name: "Cancel" }).click();

  await page.getByRole("link", { name: "Record a payment" }).click();
  await expect(box).toHaveValue("200.30");
  await press(page, "Record the payment");
  await said(page, "$200.30");
  await press(page, "Void");
  await sheet(page).getByLabel("Why").fill("Lost check");
  await sheet(page).getByRole("button", { name: "Void the payment" }).click();
  await said(page, "its bills are owed again");
  await page.getByRole("link", { name: `Bill ${number}` }).click();
  await expect(page.getByText(/\$200\.30 left/)).toBeVisible();
  // It is found by who sent it too, wherever it is looked for.
  await page.goto("/accounting/bills?status=all");
  await page.getByLabel("Search").fill(name);
  await expect(page.getByRole("link", { name: new RegExp(number) }).first()).toBeVisible();
});

test("a bill's lines stay after its payment is void, and an expense unticked can be ticked again", async ({
  page,
}) => {
  const { id: vendorId, name } = await vendor(`Wash Bay ${tag()}`);
  const expense = await meanwhile("POST", "expenses", {
    category: "wash",
    amount: 45,
    paidBy: "company",
    incurredOn: day(-5),
    vendor: name,
  });
  await meanwhile("POST", `expenses/${expense.id}/review`, { decision: "approve" });
  const bill = await meanwhile("POST", "accounting/bills", {
    vendorId,
    billNumber: tag(),
    billedOn: day(-3),
    lines: [{ accountId: await numbered("5900"), amount: 80 }, { expenseId: expense.id }],
  });
  const username = await someone("billing");
  await signIn(page, username, `/accounting/bills/${bill.id}/edit`);
  const box = page.getByRole("checkbox", { name: /45\.00/ });
  await box.uncheck();
  await expect(page.getByText("The bill comes to $80.00")).toBeVisible();
  await box.check();
  await expect(page.getByText("The bill comes to $125.00")).toBeVisible();
  const payment = await meanwhile("POST", "accounting/bill-payments", {
    vendorId,
    paidOn: day(0),
    method: "check",
    applications: [{ billId: bill.id }],
  });
  await meanwhile("POST", `accounting/bill-payments/${payment.id}/void`, { reason: "Lost" });
  await page.goto(`/accounting/bills/${bill.id}/edit`);
  await expect(page.getByText(/can't change once something was paid/)).toBeVisible();
});

test("a payment whose answer is lost is recorded once", async ({ page }) => {
  const { id: vendorId, name } = await vendor(`Lost Wire ${tag()}`);
  const bill = await meanwhile("POST", "accounting/bills", {
    vendorId,
    billNumber: tag(),
    billedOn: day(-3),
    lines: [{ accountId: await numbered("5900"), amount: 80 }],
  });
  const username = await someone("billing");
  await signIn(page, username, `/accounting/bills/pay?bill=${bill.id}`);
  let losing = true;
  await page.route("**/v1/accounting/bill-payments", async (route) => {
    if (route.request().method() !== "POST" || !losing) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await page.getByLabel(`Bill ${bill.billNumber}, $`).fill("50");
  await press(page, "Record the payment");
  await expect(page.getByRole("alert")).toContainText("may be saved already", { timeout: 20_000 });
  losing = false;
  await press(page, "Record the payment");
  await said(page, `$50.00 to ${name} is recorded.`);
  const { items } = await meanwhile("GET", `accounting/bill-payments?vendorId=${vendorId}`);
  expect(items).toHaveLength(1);
});

test("a statement is loaded, matched, and proved", async ({ page }) => {
  const { id, name, accountId } = await bank(1000);
  const check = String(Math.floor(Math.random() * 9e5) + 1e5);
  await paidFrom(accountId, 250.4, check);
  const username = await someone("billing");
  await signIn(page, username, `/accounting/bank/${id}`);
  await heading(page, name);
  await press(page, "Load a statement");
  // The bank's own headings mean nothing, so the columns have to be named.
  await sheet(page)
    .getByLabel("The file")
    .setInputFiles({
      name: "bank.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        `When,Words,Sum\n${us(OPENED)},OPENING DEPOSIT,1000.00\n${us(day(-9))},CHECK ${check},-250.40\n${us(day(-8))},SERVICE FEE,-12.00\n${us(day(-8))},SERVICE FEE TWICE,-12.00\n`,
      ),
    });
  await expect(sheet(page).getByRole("alert")).toBeVisible();
  await sheet(page).getByRole("combobox", { name: "Date", exact: true }).selectOption("1. When");
  await sheet(page).getByLabel("Description").selectOption("2. Words");
  await sheet(page).getByLabel("Amount, if there is one column").selectOption("3. Sum");
  await expect(sheet(page).getByText("$274.40")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Load 4 lines" }).click();
  await said(page, "4 lines are loaded");

  // What is sure is ticked already.
  await expect(row(page, `CHECK ${check}`).getByRole("checkbox")).toBeChecked();
  await press(page, /^Match the \d ticked$/);
  await said(page, /matched/);
  await expect(row(page, `CHECK ${check}`)).toHaveCount(0);
  await row(page, "SERVICE FEE TWICE")
    .getByRole("button", { name: /^Leave out/ })
    .click();
  await sheet(page).getByLabel("Why").fill("The bank sent it twice");
  await sheet(page).getByRole("button", { name: "Leave it out" }).click();
  await said(page, "The line is left out.");
  await expect(row(page, "SERVICE FEE TWICE")).toHaveCount(0);
  await row(page, "SERVICE FEE")
    .getByRole("button", { name: /^Match/ })
    .click();
  await sheet(page).getByLabel("What it was for").selectOption({ label: "6000 Office and administration" });
  await sheet(page).getByRole("button", { name: "Match it" }).click();
  await said(page, "The line is matched.");
  await expect(page.getByRole("heading", { name: "Every line is matched" })).toBeVisible();

  await page.getByRole("link", { name: "Reconcile" }).click();
  await page.getByLabel("Its last day").fill(day(-1));
  await page.getByLabel("Its closing balance, $").fill("730.60");
  await expect(page.getByText("-$7.00")).toBeVisible();
  await expect(page.getByRole("button", { name: "Reconcile it" })).toBeDisabled();
  await page.getByLabel("Its closing balance, $").fill("737.60");
  await expect(page.getByText("It comes out exactly.")).toBeVisible();
  await press(page, "Reconcile it");
  await said(page, "Its books and the bank agree");

  await page.getByRole("link", { name: "All lines" }).click();
  await expect(row(page, `CHECK ${check}`)).toContainText("reconciled");
  await expect(row(page, `CHECK ${check}`).getByRole("button", { name: /^Undo/ })).toHaveCount(0);
  await page.getByRole("link", { name: "History" }).click();
  await page.getByRole("link", { name: /^Through/ }).click();
  await press(page, "Open it again");
  await sheet(page).getByLabel("Why").fill("Wrong day");
  await sheet(page).getByRole("button", { name: "Open it again" }).click();
  await said(page, "The statement is open again.");
  await expect(page.getByText(/Wrong day/)).toBeVisible();
});

test("part of a check is matched, and a card's balance is what is owed", async ({ page }) => {
  const checking = await bank(500);
  await meanwhile("POST", `accounting/bank-accounts/${checking.id}/imports`, {
    lines: [{ postedOn: day(-2), amount: 200, description: "HALF OF IT" }],
  });
  const username = await someone("billing");
  await signIn(page, username, `/accounting/bank/${checking.id}`);
  await row(page, "HALF OF IT")
    .getByRole("button", { name: /^Match it/ })
    .click();
  await sheet(page)
    .getByRole("checkbox", { name: /^Opening/ })
    .check();
  await expect(sheet(page).getByText("$300.00 of it stays outstanding")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Match it" }).click();
  await said(page, "The line is matched.");
  await page.getByRole("link", { name: "Reconcile" }).click();
  await page.getByLabel("Its last day").fill(day(-1));
  await expect(row(page, `Opening ${checking.name}`)).toContainText("The bank had $200.00 of it");

  const card = await bank(-90, "card");
  await page.goto(`/accounting/bank/${card.id}/reconcile`);
  await page.getByLabel("Its last day").fill(day(-1));
  await page.getByLabel("What it says you owe, $").fill("90");
  await page.getByRole("checkbox", { name: /^Opening/ }).check();
  await press(page, "Tick off 1");
  await sheet(page).getByRole("button", { name: "The bank had them" }).click();
  await expect(page.getByText("It comes out exactly.")).toBeVisible();
  await press(page, "Reconcile it");
  await said(page, "agree");
  const [done] = (await meanwhile("GET", `accounting/bank-accounts/${card.id}/reconciliations`)).items;
  expect(done.statementBalance).toBe(-90);
});

test("lines are found by day, passed over, and what the bank had later isn't ticked off", async ({
  page,
}) => {
  const { id, name, accountId } = await bank(500);
  await paidFrom(accountId, 61.25, `9${tag()}`);
  const found = (
    await meanwhile("GET", `accounting/bank-accounts/${id}/worksheet?through=${day(0)}`)
  ).outstanding.find(({ left }: { left: number }) => left === -61.25);
  await meanwhile("POST", `accounting/bank-accounts/${id}/imports`, {
    lines: [
      ...Array.from({ length: 51 }, (_, i) => ({
        postedOn: day(-30),
        amount: 1 + i / 100,
        description: "OLD",
      })),
      { postedOn: day(-2), amount: -61.25, description: "LATE CHECK" },
      { postedOn: day(-1), amount: 7, description: "NEWEST" },
    ],
  });
  const username = await someone("billing");
  await signIn(page, username, `/accounting/bank/${id}`);
  await press(page, "Pass over these");
  await expect(row(page, "NEWEST")).toBeVisible();
  await page.goto(`/accounting/bank/${id}/lines`);
  await expect(row(page, "OLD").first()).toBeVisible();
  await page.getByLabel("From", { exact: true }).fill(day(-3));
  await expect(row(page, "OLD")).toHaveCount(0);
  await row(page, "LATE CHECK")
    .getByRole("button", { name: /^Match it/ })
    .click();
  await sheet(page)
    .getByRole("checkbox", { name: /61\.25/ })
    .check();
  await sheet(page).getByRole("button", { name: "Match it" }).click();
  await said(page, "The line is matched.");

  await page.goto(`/accounting/bank/${id}/reconcile`);
  await page.getByLabel("Its last day").fill(day(-5));
  await expect(row(page, found.memo)).toContainText("The bank had it later");
  await press(page, "Tick all");
  await press(page, "Tick off 1");
  await sheet(page).getByRole("button", { name: "The bank had them" }).click();
  await said(page, "1 is ticked off.");

  await meanwhile("PATCH", `accounting/bank-accounts/${id}`, { archived: true });
  await page.goto(`/accounting/bank/${id}`);
  await heading(page, name);
  await expect(row(page, "OLD").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Match/ })).toHaveCount(0);
});

test("an entry is written, seen in its account, and reversed", async ({ page }) => {
  const words = `Truck loan ${tag()}`;
  const username = await someone("billing");
  await signIn(page, username, "/accounting/books/entries/new");
  await page.getByLabel("What it is").fill(words);
  const line = (n: number) => page.getByRole("group", { name: `Line ${n}` });
  await line(1).getByLabel("Account").selectOption({ label: "1500 Trucks" });
  await line(1).getByLabel("Debit, $").fill("5000");
  await line(2).getByLabel("Account").selectOption({ label: "2500 Equipment loans" });
  await line(2).getByLabel("Credit, $").fill("4000");
  await press(page, "Write the entry");
  await expect(page.getByRole("alert")).toContainText("$1,000.00 more");
  await line(2).getByLabel("Credit, $").fill("5000");
  await press(page, "Write the entry");
  await said(page, /Entry \d+ is written/);
  await page.getByRole("link", { name: "2500 Equipment loans" }).click();
  await heading(page, "2500 Equipment loans");
  await page.getByRole("link", { name: words }).click();
  await press(page, "Reverse it");
  await sheet(page).getByRole("button", { name: "Reverse it" }).click();
  await said(page, "The entry is reversed");
  await expect(page.getByRole("link", { name: "See what reversed it" })).toBeVisible();
});

test("an entry whose answer is lost is written once, and can't be changed meanwhile", async ({ page }) => {
  const words = `Depreciation ${tag()}`;
  const username = await someone("billing");
  await signIn(page, username, "/accounting/books/entries/new");
  let losing = true;
  await page.route("**/v1/accounting/entries", async (route) => {
    if (route.request().method() !== "POST" || !losing) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await page.getByLabel("What it is").fill(words);
  const line = (n: number) => page.getByRole("group", { name: `Line ${n}` });
  await line(1).getByLabel("Account").selectOption({ label: "6400 Depreciation" });
  await line(1).getByLabel("Debit, $").fill("90");
  await line(2).getByLabel("Account").selectOption({ label: "1590 Accumulated depreciation" });
  await line(2).getByLabel("Credit, $").fill("90");
  await press(page, "Write the entry");
  await expect(page.getByRole("alert")).toContainText("may be written already", { timeout: 20_000 });
  await expect(page.getByLabel("What it is")).toBeDisabled();
  losing = false;
  await press(page, "Write the entry");
  await said(page, /Entry \d+ is written/);
  const { items } = await meanwhile("GET", `accounting/entries?q=${encodeURIComponent(words)}`);
  expect(items).toHaveLength(1);
});

test("the days of an account can be put right after they are the wrong way round", async ({ page }) => {
  const username = await someone("billing");
  await signIn(page, username, `/accounting/books/accounts/${await numbered("1500")}`);
  await heading(page, "1500 Trucks");
  const to = page.getByLabel("To", { exact: true });
  await to.fill("2020-01-31");
  await expect(page.getByText("The first day is after the last.")).toBeVisible();
  await page.getByLabel("From", { exact: true }).fill("2020-01-01");
  await expect(page.getByText("Nothing went through it in those days.")).toBeVisible();
  // A year is typed digit by digit, and the box keeps what is typed so far.
  await to.focus();
  await page.keyboard.type("02152021");
  await expect(to).toHaveValue("2021-02-15");
});

test("reports show the same money by account, truck and vendor", async ({ page }) => {
  const { truck, unit } = await (async () => {
    const unit = `T${tag()}`;
    return { unit, truck: await meanwhile("POST", "trucks", { unitNumber: unit }) };
  })();
  const { id: vendorId, name } = await vendor(`Tire Barn ${tag()}`, { form1099: "rents" });
  await meanwhile("POST", "accounting/bills", {
    vendorId,
    billNumber: tag(),
    billedOn: day(0),
    dueOn: day(0),
    lines: [{ accountId: await numbered("5210"), amount: 412.5, truckId: truck.id }],
  });
  const username = await someone("owner");
  await signIn(page, username, "/accounting/reports");
  await page.getByLabel("Show").selectOption("By truck");
  await expect(page.getByRole("row", { name: new RegExp(unit) })).toContainText("$412.50");
  // Days of one's own start from the ones that were shown.
  await page.getByLabel("Days").selectOption("This month");
  await page.getByLabel("Days").selectOption("Days of your own");
  await expect(page.getByLabel("From")).toHaveValue(`${day(0).slice(0, 8)}01`);
  await page.getByLabel("From").fill(day(0));
  await expect(page.getByRole("row", { name: new RegExp(unit) })).toContainText("-$412.50");
  await page.getByLabel("Report").selectOption("What you owe vendors");
  await expect(page.getByRole("row", { name: new RegExp(name) })).toContainText("$412.50");
  await page.getByLabel("Report").selectOption("Balance sheet");
  await expect(page.getByRole("row", { name: /2000 Accounts payable/ })).toBeVisible();
  await page.getByLabel("Report").selectOption("Trial balance");
  const total = page.getByRole("row", { name: /^In all/ }).getByRole("cell");
  await expect(total).toHaveCount(2);
  expect(await total.nth(0).textContent()).toBe(await total.nth(1).textContent());
  for (const report of ["Books against records", "Form 1099 totals"]) {
    await page.getByLabel("Report").selectOption(report);
    await expect(page.getByRole("table")).toBeVisible();
  }
});

test("a month is closed and opened again, and a file is made for another program", async ({ page }) => {
  // One company has one next month to close, so only one of the two runs can close it.
  test.skip(test.info().project.name === "phone", "one set of books");
  const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${START}T12:00:00Z`),
  );
  const username = await someone("billing");
  await meanwhile("POST", "accounting/entries", {
    entryOn: START,
    memo: "Owner's money",
    lines: [
      { accountId: await numbered("1000"), debit: 10 },
      { accountId: await numbered("3000"), credit: 10 },
    ],
  });
  await signIn(page, username, "/accounting");
  await press(page, `Close ${month}`);
  await sheet(page).getByRole("button", { name: "Close the month" }).click();
  await said(page, `${month} is closed.`);
  await page.getByRole("link", { name: "Books", exact: true }).click();
  await page.getByRole("link", { name: "Closed months" }).click();
  await press(page, "Make a file");
  await sheet(page).getByRole("button", { name: "Make the file" }).click();
  await said(page, /File \d+ is made/);
  const file = page.waitForEvent("download");
  await page
    .getByRole("button", { name: /^Download/ })
    .first()
    .click();
  expect((await file).suggestedFilename()).toMatch(/^journal-\d+-.*\.csv$/);
  await press(page, /^Open again/);
  await sheet(page).getByLabel("Why").fill("A late bill");
  await sheet(page).getByRole("button", { name: "Open it again" }).click();
  await said(page, `${month} is open again.`);
  await expect(page.getByText(/A late bill/)).toBeVisible();
});

test("an account is added and archived, and a rule is moved to it", async ({ page }) => {
  const name = `Washes ${tag()}`;
  const username = await someone("billing");
  await signIn(page, username, "/accounting/books");
  await press(page, "Add an account");
  await sheet(page).getByLabel("Number").fill(`52${tag()}`);
  await sheet(page).getByLabel("Name").fill(name);
  await sheet(page).getByLabel("Kind").selectOption("Expense");
  await sheet(page).getByRole("button", { name: "Add it" }).click();
  await said(page, "is added");
  await page.getByRole("link", { name: "What goes where" }).click();
  const button = page.getByRole("button", { name: /^Change where Permits goes/ }).first();
  await button.click();
  const option = sheet(page).getByRole("option", { name: new RegExp(name) });
  await sheet(page)
    .getByLabel("Account")
    .selectOption((await option.getAttribute("value")) ?? "");
  await sheet(page).getByLabel("From").fill(day(0));
  await sheet(page).getByRole("button", { name: "Save changes" }).click();
  await said(page, "The rule is changed");
  await expect(page.getByText(new RegExp(`${name}, from`))).toBeVisible();
  // The same account from an earlier day is a change too.
  await button.click();
  await sheet(page).getByLabel("From").fill(day(-1));
  await sheet(page).getByRole("button", { name: "Save changes" }).click();
  await said(page, "The rule is changed");
  await expect(page.getByText(new RegExp(`${name}, from`))).toHaveCount(2);
});

test("somebody without the books has no such section", async ({ page }) => {
  const username = await someone("dispatcher");
  await signIn(page, username, "/accounting");
  await heading(page, "You don't have access to this section");
});
