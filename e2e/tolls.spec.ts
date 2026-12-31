import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const us = (days: number) => {
  const [y, m, d] = day(days).split("-");
  return `${m}/${d}/${y}`;
};
const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { name }) });
const list = (page: Page, name: string | RegExp) =>
  page.locator("section.toll-list").filter({ has: page.getByRole("heading", { name }) });
const sheet = (page: Page) => page.getByRole("dialog");
const wide = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const usd = (amount: number) => amount.toLocaleString("en-US", { style: "currency", currency: "USD" });
const file = (name: string, lines: string[]) => ({
  name,
  mimeType: "text/csv",
  buffer: Buffer.from(lines.join("\n")),
});

/** A toll company of its own, and a truck whose transponder it bills. */
async function billed(known = true) {
  const tag = crypto.randomUUID().slice(0, 6);
  const digits = String(Math.floor(Math.random() * 9e8) + 1e8);
  const truck = await meanwhile("POST", "trucks", { unitNumber: `T${tag}` });
  const account = await meanwhile("POST", "tolls/accounts", { name: `Pass ${tag}` });
  if (known)
    await meanwhile("POST", "tolls/tags", {
      accountId: account.id,
      number: digits,
      vehicles: [{ truckId: truck.id }],
    });
  return { tag, digits, truck, account, unit: `Truck T${tag}` };
}
/** Tolls loaded without the page, each a plaza and what it cost. */
const load = (accountId: string, number: string, charges: [plaza: string, amount: number][]) =>
  meanwhile("POST", `tolls/accounts/${accountId}/imports`, {
    name: "statement.csv",
    lines: charges.map(([exitPlaza, amount]) => ({
      amount,
      exitPlaza,
      occurredOn: day(-4),
      tagNumber: number,
      agency: "PTC",
    })),
  });

test("a statement is loaded, its new transponder named, and its tolls become expenses", async ({ page }) => {
  const own = await billed(false);
  // The page makes expenses of every toll that is ready, which would take those of the tests beside this one.
  await page.route("**/v1/tolls/book", (route) =>
    route.continue({
      postData: JSON.stringify({ ...route.request().postDataJSON(), accountId: own.account.id }),
    }),
  );
  await signIn(page, await someone("dispatcher"), "/expenses");
  await page.getByRole("link", { name: "Tolls", exact: true }).click();
  await page.getByRole("link", { name: "Load statement" }).click();
  await heading(page, "Load toll statement");
  await page.getByRole("combobox", { name: "Account" }).selectOption({ label: own.account.name });
  await page
    .getByLabel("File (CSV)")
    .setInputFiles(
      file("dec.csv", [
        "Transaction Date,Tag/Plate Number,Agency,Exit Time,Exit Plaza,Toll Amount",
        `${us(-4)},00${own.digits},PTC,08:05,Carlisle ${own.tag},62.40`,
        `${us(-3)},00${own.digits},NJTP,09:10,Interchange 7A,21.05`,
      ]),
    );
  await expect(page.getByRole("status").filter({ hasText: "2 charges, $83.45" })).toBeVisible();
  await expect(page.getByRole("table", { name: "Tolls in the file" })).toContainText(`Carlisle ${own.tag}`);
  await page.getByLabel("Amount due, $").fill("85");
  await expect(page.getByText("$1.55 less than the amount due")).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await button(page, "Load statement").click();

  // One truck named is enough for all the tolls of its transponder.
  const row = list(page, /^No truck/)
    .getByRole("row")
    .filter({ hasText: `Carlisle ${own.tag}` });
  await expect(row).toContainText(`Transponder 00${own.digits}`);
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await row.getByRole("button", { name: /^Set truck/ }).click();
  await sheet(page).getByRole("combobox", { name: "Truck or trailer" }).fill(own.truck.unitNumber);
  await page.getByRole("option", { name: own.unit }).click();
  await expect(sheet(page).getByRole("checkbox", { name: `Transponder 00${own.digits}` })).toBeChecked();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(row).toHaveCount(0);

  await page.getByRole("link", { name: "Create expenses" }).click();
  await heading(page, "Create toll expenses");
  const made = page.getByRole("row").filter({ hasText: own.unit });
  await expect(made).toContainText("$83.45");
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await button(page, "Create 1 expense").click();
  await expect(page.getByText("1 expense created, $83.45. Pending review.")).toBeVisible();

  // The truck names its transponder, and the way from there leads to its account.
  await page.goto(`/fleet/trucks/${own.truck.id}`);
  await page.getByRole("link", { name: `00${own.digits} (${own.account.name})` }).click();
  await heading(page, own.account.name);
  await expect(card(page, "Transponders")).toContainText(own.unit);
  await expect(card(page, "Statements")).toContainText("$1.55 off");
  await page.getByRole("link", { name: "dec.csv" }).click();
  await expect(page.getByRole("row").filter({ hasText: "Interchange 7A" })).toContainText("In expense");
  await page
    .getByRole("row")
    .filter({ hasText: "Interchange 7A" })
    .getByRole("link", { name: "In expense" })
    .click();
  await expect(card(page, "Tolls (2)")).toContainText(`Carlisle ${own.tag}`);
  await button(page, "Edit", true).click();
  await expect(sheet(page)).toContainText("Made from tolls.");
  await expect(sheet(page).getByLabel("Amount, $")).toHaveCount(0);
  await sheet(page).getByLabel("Notes").fill("Checked");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("Checked")).toBeVisible();
});

test("columns are named where the file's headings aren't known", async ({ page }) => {
  const own = await billed();
  await signIn(page, await someone(), `/expenses/tolls/load?account=${own.account.id}`);
  await page
    .getByLabel("File (CSV)")
    .setInputFiles(file("odd.csv", ["Dt,Device,Where,Amt", `${us(-2)},${own.digits},Gate 4,-5.25`]));
  // The server doesn't know these headings, so it is told what they look like.
  await expect(page.getByText("Matched by similar headings. Check them.")).toBeVisible();
  await expect(page.getByLabel("Exit plaza")).toHaveValue("");
  await page.getByLabel("Exit plaza").selectOption({ label: "Where (Gate 4)" });
  await expect(page.getByLabel("Transponder")).toHaveValue("1");
  await page.getByLabel("Transponder").selectOption("Not in file");
  await expect(page.getByText(/^Choose the columns that hold/)).toBeVisible();
  await page.getByLabel("Transponder").selectOption({ label: `Device (${own.digits})` });
  // One line below zero may be a toll or money back.
  await expect(page.getByRole("alert")).toContainText("Some amounts are below zero");
  await page.getByLabel("Below zero is").selectOption("A toll");
  await expect(page.getByRole("status").filter({ hasText: "1 charge, $5.25" })).toBeVisible();
  await button(page, "Load statement").click();
  await expect(page.getByText(/^Statement loaded/)).toBeVisible();

  // The next one is read the same way, and one that is all there already adds nothing.
  await page.goto(`/expenses/tolls/load?account=${own.account.id}`);
  await page
    .getByLabel("File (CSV)")
    .setInputFiles(file("odd.csv", ["Dt,Device,Where,Amt", `${us(-2)},${own.digits},Gate 4,-5.25`]));
  await expect(page.getByText("Everything in this file is already loaded.")).toBeVisible();
  await expect(button(page, "Load statement")).toBeDisabled();
  await page.getByLabel("File (CSV)").setInputFiles(file("statement.xlsx", ["PK"]));
  await expect(page.getByRole("alert")).toContainText("Choose a CSV file");
});

test("a toll that looks wrong is approved, disputed or given another truck", async ({ page }) => {
  const own = await billed();
  const other = await meanwhile("POST", "trucks", { unitNumber: `U${own.tag}` });
  const at = `${day(-4)}T15:00:00Z`;
  const line = (exitPlaza: string, minutes: number) => ({
    amount: 12.5,
    exitPlaza,
    occurredAt: new Date(Date.parse(at) + minutes * 60_000).toISOString(),
    tagNumber: own.digits,
  });
  await meanwhile("POST", `tolls/accounts/${own.account.id}/imports`, {
    lines: [
      line(`East ${own.tag}`, 0),
      line(`East ${own.tag}`, 3),
      line(`West ${own.tag}`, 60),
      line(`West ${own.tag}`, 63),
    ],
  });
  await signIn(page, await someone(), "/expenses/tolls");
  const check = list(page, /^To check/);
  const east = check.getByRole("row").filter({ hasText: `East ${own.tag}` });
  const west = check.getByRole("row").filter({ hasText: `West ${own.tag}` });
  await expect(east.first()).toContainText("Duplicate");
  const doubles = await east.count();
  await east
    .first()
    .getByRole("button", { name: /^Dispute/ })
    .click();
  await sheet(page).getByLabel("Note").fill("Billed twice");
  await sheet(page).getByRole("button", { name: "Mark disputed" }).click();
  await expect(east).toHaveCount(doubles - 1);
  const disputed = list(page, /^Disputed/)
    .getByRole("row")
    .filter({ hasText: `East ${own.tag}` });
  await expect(disputed).toContainText("Billed twice");
  await disputed.getByRole("button", { name: /^Mark settled/ }).click();
  await expect(disputed).toHaveCount(0);
  const wests = await west.count();
  await west
    .first()
    .getByRole("button", { name: /^Approve/ })
    .click();
  await expect(west).toHaveCount(wests - 1);

  await page.goto(`/expenses/tolls/all?q=West ${own.tag}`);
  await page
    .getByRole("row")
    .filter({ hasText: `West ${own.tag}` })
    .first()
    .getByRole("button", { name: /^Edit/ })
    .click();
  const unit = sheet(page).getByRole("combobox", { name: "Truck or trailer" });
  await expect(unit).toHaveValue(own.unit);
  await unit.fill(other.unitNumber);
  await page.getByRole("option", { name: `Truck U${own.tag}` }).click();
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("row").filter({ hasText: `Truck U${own.tag}` })).toHaveCount(1);
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await page.goto(`/expenses/tolls/totals?by=plaza&account=${own.account.id}`);
  await expect(page.getByRole("row").filter({ hasText: `West ${own.tag}` })).toContainText("$25.00");
  await page.getByRole("combobox", { name: "By" }).selectOption("Truck");
  await expect(page.getByRole("row").filter({ hasText: `Truck U${own.tag}` })).toContainText("$12.50");
  expect(await wide(page)).toBeLessThanOrEqual(0);
});

test("tolls entered as one sum before go under that expense, and can come off it", async ({ page }) => {
  const own = await billed();
  const expense = (amount: number) =>
    meanwhile("POST", "expenses", {
      category: "toll",
      amount,
      paidBy: "company",
      incurredOn: day(-3),
      vendor: own.account.name,
      truckId: own.truck.id,
    });
  // A sum of its own, as the page offers every toll expense that comes to it.
  const sum = Math.round(3000 + Math.random() * 90_000) / 100;
  const before = await expense(sum);
  const wrong = await expense(sum + 1);
  await load(own.account.id, own.digits, [
    [`North ${own.tag}`, 10],
    [`South ${own.tag}`, Math.round(sum * 100 - 1000) / 100],
  ]);
  await signIn(page, await someone(), "/expenses/tolls/book");
  const doubles = card(page, "May already be entered");
  const item = (id: string) =>
    doubles.getByRole("listitem").filter({ has: page.locator(`a[href="/expenses/${id}"]`) });
  await item(wrong.id)
    .getByRole("button", { name: /^Put under an expense/ })
    .click();
  await expect(sheet(page)).toContainText(
    `The expense is ${usd(sum + 1)} and these tolls come to ${usd(sum)}.`,
  );
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await item(before.id)
    .getByRole("button", { name: /^Put under an expense/ })
    .click();
  await sheet(page).getByRole("button", { name: "Put under expense" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("row").filter({ hasText: own.unit })).toHaveCount(0);

  await page.goto(`/expenses/${before.id}`);
  const under = card(page, "Tolls (2)");
  await expect(under).toContainText(`North ${own.tag}`);
  await under.getByRole("button", { name: "Remove tolls" }).click();
  await sheet(page).getByRole("button", { name: "Take off" }).click();
  await expect(under).toHaveCount(0);

  // The whole statement goes the same way from its account.
  await page.goto(`/expenses/tolls/accounts/${own.account.id}`);
  await card(page, "Statements")
    .getByRole("button", { name: /^Put under an expense/ })
    .click();
  await expect(sheet(page).getByRole("radio")).toBeChecked();
  await sheet(page).getByRole("button", { name: "Put under expense" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await card(page, "Statements").getByRole("button", { name: /^Undo/ }).click();
  await sheet(page).getByRole("button", { name: "Undo statement" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("part of an expense");
});

test("a transponder moves to another truck, and a prepaid account keeps its balance", async ({ page }) => {
  const own = await billed();
  const other = await meanwhile("POST", "trucks", { unitNumber: `V${own.tag}` });
  await load(own.account.id, own.digits, [["Plaza", 15]]);
  await signIn(page, await someone(), `/expenses/tolls/accounts/${own.account.id}`);
  const tags = card(page, "Transponders");
  await tags.getByRole("button", { name: /^Edit/ }).click();
  await sheet(page).getByRole("combobox", { name: "Truck or trailer" }).fill(other.unitNumber);
  await page.getByRole("option", { name: `Truck V${own.tag}` }).click();
  await expect(sheet(page).getByLabel("Change")).toHaveValue("moved");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(tags).toContainText(`Truck V${own.tag}`);
  const [tag] = (await meanwhile("GET", `tolls/tags?accountId=${own.account.id}`)).items;
  expect(tag.vehicles.map((v: { truckId: string }) => v.truckId)).toEqual([own.truck.id, other.id]);

  // It moved the day before the toll, not today: then the toll is the other truck's.
  await tags.getByRole("button", { name: /^Edit/ }).click();
  await sheet(page)
    .getByLabel(/^Since/)
    .fill(`${day(-6)}T08:00`);
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  const [put] = (await meanwhile("GET", `tolls/tags?accountId=${own.account.id}`)).items;
  expect(put.vehicles[0].until).toBe(put.vehicles[1].from);
  const [toll] = (await meanwhile("GET", `tolls/charges?accountId=${own.account.id}`)).items;
  expect(toll.truckId).toBe(other.id);

  const payments = card(page, "Payments into the account");
  await payments.getByRole("button", { name: "Add payment" }).click();
  await sheet(page).getByLabel("Amount, $").fill("200");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(payments).toContainText("$200.00");
  await expect(card(page, "Details")).toContainText("Balance$185.00");
  expect(await wide(page)).toBeLessThanOrEqual(0);
});

test("tolls billed by plate find their truck once it has the plate", async ({ page }) => {
  const own = await billed(false);
  const plate = `P${own.tag}`.toUpperCase();
  await meanwhile("POST", `tolls/accounts/${own.account.id}/imports`, {
    lines: [{ amount: 9.5, exitPlaza: `Plate ${own.tag}`, occurredOn: day(-2), plate, plateState: "TN" }],
  });
  await signIn(page, await someone(), "/expenses/tolls");
  const waits = list(page, /^No truck/);
  const row = waits.getByRole("row").filter({ hasText: `Plate ${own.tag}` });
  await expect(row).toContainText(`Plate TN ${plate}`);
  await meanwhile("PATCH", `trucks/${own.truck.id}`, { plate, plateState: "TN" });
  await waits.getByRole("button", { name: "Match again" }).click();
  await expect(row).toHaveCount(0);
});

test("a lost answer creates no expenses twice, and says that they may be there", async ({ page }) => {
  const own = await billed();
  const { id: importId } = await load(own.account.id, own.digits, [[`Lost ${own.tag}`, 44]]);
  // Only this test's own toll goes through, whatever others load meanwhile.
  await page.route("**/v1/tolls/book", async (route) => {
    const body = route.request().postDataJSON();
    const mine = await route.fetch({ postData: JSON.stringify({ ...body, importId }) });
    return body.dryRun ? route.fulfill({ response: mine }) : route.abort();
  });
  await signIn(page, await someone(), "/expenses/tolls/book");
  await expect(page.getByRole("row").filter({ hasText: own.unit })).toContainText("$44.00");
  await button(page, "Create 1 expense").click();
  await expect(page.getByRole("alert")).toContainText("may already be created", { timeout: 20_000 });
  await expect(button(page, /^Create \d/)).toHaveCount(0);
  const { items } = await meanwhile("GET", `expenses?truckId=${own.truck.id}`);
  expect(items).toHaveLength(1);
});

test("a truck's name that comes late still reaches an open form", async ({ page }) => {
  const own = await billed();
  await load(own.account.id, own.digits, [[`Slow ${own.tag}`, 7]]);
  let answer = () => {};
  const asked = new Promise<void>((done) => {
    answer = done;
  });
  await page.route(/\/v1\/trucks\?/, async (route) => {
    await asked;
    await route.continue();
  });
  await signIn(page, await someone(), `/expenses/tolls/all?q=Slow ${own.tag}`);
  await page
    .getByRole("row")
    .filter({ hasText: `Slow ${own.tag}` })
    .getByRole("button", { name: /^Edit/ })
    .click();
  const unit = sheet(page).getByRole("combobox", { name: "Truck or trailer" });
  await expect(unit).toHaveValue("Current");
  answer();
  await expect(unit).toHaveValue(own.unit);
});

test("tolls that change at the last moment are shown again first", async ({ page }) => {
  const own = await billed();
  await load(own.account.id, own.digits, [[`First ${own.tag}`, 44]]);
  let late = false;
  await page.route("**/v1/tolls/book", async (route) => {
    const body = route.request().postDataJSON();
    if (!body.dryRun && !late) {
      late = true;
      await load(own.account.id, own.digits, [[`Late ${own.tag}`, 6]]);
    }
    await route.continue({ postData: JSON.stringify({ ...body, accountId: own.account.id }) });
  });
  await signIn(page, await someone(), "/expenses/tolls/book");
  await button(page, "Create 1 expense").click();
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("The tolls now come to $50.00. Check the list again.");
  await expect(alert).not.toContainText("already be created");
  await expect(page.getByRole("row").filter({ hasText: own.unit })).toContainText("$50.00");
  await button(page, "Create 1 expense").click();
  await expect(page.getByText("1 expense created, $50.00. Pending review.")).toBeVisible();
});

test("an ID column that only numbers the rows is left out", async ({ page }) => {
  const own = await billed();
  await signIn(page, await someone(), `/expenses/tolls/load?account=${own.account.id}`);
  await page
    .getByLabel("File (CSV)")
    .setInputFiles(
      file("rows.csv", [
        "Dt,Device,Where,Amt,Line",
        `${us(-2)},${own.digits},Gate 4,5.25,1`,
        `${us(-2)},${own.digits},Gate 5,6.25,2`,
      ]),
    );
  await expect(page.getByRole("status").filter({ hasText: "2 charges, $11.50" })).toBeVisible();
  await page.getByLabel("Transaction ID").selectOption({ label: "Line (1)" });
  await expect(page.getByRole("alert")).toContainText("only numbers the rows");
  await page.getByLabel("Transaction ID").selectOption("Not in file");
  await expect(page.getByRole("status").filter({ hasText: "2 charges, $11.50" })).toBeVisible();
});

test("whoever only reads expenses changes nothing, and a driver sees the tolls of their own", async ({
  page,
}) => {
  const own = await billed();
  const driver = await meanwhile("POST", "drivers", {
    name: `Toll Driver ${own.tag}`,
    classification: "company",
  });
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  const { id: importId } = await load(own.account.id, own.digits, [[`Seen ${own.tag}`, 15]]);
  const [toll] = (await meanwhile("GET", `tolls/charges?importId=${importId}`)).items;
  await meanwhile("PATCH", `tolls/charges/${toll.id}`, { driverId: driver.id });
  const { groups } = await meanwhile("POST", "tolls/book", { importId });
  await signIn(page, await someone("billing"), `/expenses/tolls/all?account=${own.account.id}`);
  const row = page.getByRole("row").filter({ hasText: `Seen ${own.tag}` });
  await row.getByRole("button", { name: /^View/ }).click();
  await expect(sheet(page)).toContainText(`Transponder ${own.digits}`);
  await sheet(page).getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("link", { name: "Load statement" })).toHaveCount(0);
  await page.goto("/expenses/tolls");
  await heading(page, "Expenses");
  await expect(page.getByRole("link", { name: "Create expenses" })).toHaveCount(0);

  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies();
  await signIn(page, username, `/expenses/${groups[0].expenseId}`);
  await expect(card(page, "Tolls (1)")).toContainText(`Seen ${own.tag}`);
  await expect(page.getByRole("link", { name: "Tolls", exact: true })).toHaveCount(0);
});

test("a server from before it had tolls shows none", async ({ page }) => {
  await page.route("**/v1/tolls/**", (route) => route.fulfill({ status: 404, body: "" }));
  await signIn(page, await someone(), "/expenses");
  await expect(page.getByRole("link", { name: "Totals", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Tolls", exact: true })).toHaveCount(0);
  await page.goto("/expenses/tolls");
  await expect(page.getByText("Your server doesn't have tolls by plaza yet.")).toBeVisible();
  const truck = await meanwhile("POST", "trucks", { unitNumber: `W${crypto.randomUUID().slice(0, 6)}` });
  await page.goto(`/fleet/trucks/${truck.id}`);
  await heading(page, `Truck ${truck.unitNumber}`);
  await expect(page.getByText("Transponder")).toHaveCount(0);
  const expense = await meanwhile("POST", "expenses", {
    category: "toll",
    amount: 12,
    paidBy: "company",
    incurredOn: day(-1),
    truckId: truck.id,
  });
  await page.goto(`/expenses/${expense.id}`);
  await button(page, "Edit", true).click();
  await sheet(page).getByLabel("Amount, $").fill("13");
  await sheet(page).getByRole("button", { name: "Save" }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByText("$13.00").first()).toBeVisible();
});
