import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { filed, heading, meanwhile, signIn, someone } from "./people.js";

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).click();
const sheet = (page: Page) => page.getByRole("dialog");
const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words })).toBeFocused();
/** The same, where the page it leads to takes the keyboard. */
const told = (page: Page, words: string) =>
  expect(page.getByRole("status").filter({ hasText: words })).toBeVisible();
const PAPER = { name: "receipt.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };
const spent = (more: object) =>
  meanwhile("POST", "expenses", { category: "repair", amount: 86.4, paidBy: "driver", ...more });
const now = (id: string) => meanwhile("GET", `expenses/${id}`);
/** A driver with a sign-in of their own. */
async function atTheWheel() {
  const made = await equipment();
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${made.driver.id}`, { principalId }),
  );
  return { ...made, username };
}

test("an expense is recorded with its receipt, and approved in part", async ({ page }) => {
  const { driver, truck } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/expenses");
  await heading(page, "Expenses");
  await press(page, "Record an expense");
  await sheet(page).getByLabel("What for").selectOption("fuel");
  await sheet(page).getByLabel("Amount, $").fill("412.20");
  await sheet(page).getByLabel("Who paid").selectOption("driver");
  await sheet(page).getByLabel("Where it was paid").fill("Pilot 0412");
  await sheet(page).getByLabel("Quantity").fill("11");
  await sheet(page).getByLabel("Price for each, $").fill("3.749");
  await expect(sheet(page)).toContainText("comes to $41.24, not $412.20");
  await sheet(page).getByLabel("Quantity").fill("110");
  await expect(sheet(page)).not.toContainText("comes to");
  await sheet(page).getByRole("combobox", { name: "Driver" }).fill(driver.name);
  await page.getByRole("option", { name: driver.name }).click();
  await sheet(page).getByRole("combobox", { name: "Truck" }).fill(truck.unitNumber);
  await page.getByRole("option", { name: truck.unitNumber }).click();
  await sheet(page).getByLabel("Receipt").setInputFiles(PAPER);
  await press(page, "Record it");
  await told(page, "Fuel, $412.20 is recorded and waits for review.");
  await page.waitForURL(/\/expenses\/\w+/);
  await heading(page, "Fuel, $412.20");
  await expect(card(page, "Documents")).toContainText("Fuel receipt");
  await expect(card(page, "What it belongs to")).toContainText(truck.unitNumber);
  const id = page.url().split("/").pop() ?? "";

  await press(page, "Review");
  await expect(sheet(page)).toContainText(`${driver.name} is paid back $412.20 on their next statement.`);
  await sheet(page).getByLabel("Approve part of it").check();
  await sheet(page).getByLabel("Approved amount, $").fill("400");
  await sheet(page)
    .getByLabel(/^Why, as/)
    .fill("The coffee is yours");
  await expect(sheet(page)).toContainText(`${driver.name} is paid back $400.00`);
  await press(page, "Approve it");
  await said(page, "$400.00 of it approved.");
  await expect(card(page, "The decision")).toContainText("The coffee is yours");
  expect(await now(id)).toMatchObject({
    status: "approved",
    approvedAmount: 400,
    unit: "gal",
    quantity: 110,
    payEffect: { kind: "reimburse", amount: 400 },
  });

  await press(page, "Change");
  await expect(sheet(page)).toContainText("sends it back for review");
  await sheet(page).getByLabel("Amount, $").fill("400");
  await press(page, "Save it");
  await said(page, "waits for review again");
  expect(await now(id)).toMatchObject({ status: "submitted", amount: 400, approvedAmount: null });
});

test("without a receipt, a change to a driver's pay asks for a reason", async ({ page }) => {
  const { driver } = await equipment();
  const { id } = await spent({ driverId: driver.id });
  await signIn(page, await someone("dispatcher"), "/expenses");
  await page
    .getByRole("button", { name: new RegExp(`Review.*${driver.name}`) })
    .first()
    .click();
  await expect(sheet(page)).toContainText("No receipt is on file.");
  // Nothing is paid back to somebody who carries the cost, so nothing needs a receipt.
  await sheet(page).getByLabel("Who carries the cost").selectOption("driver");
  await expect(sheet(page)).toContainText("pay doesn't change");
  await expect(sheet(page).getByLabel("Why there is no receipt")).toHaveCount(0);
  await sheet(page).getByLabel("Who carries the cost").selectOption("fleet");
  await sheet(page).getByLabel("Why there is no receipt").fill("The printer was broken");
  await press(page, "Approve it");
  await said(page, "Repair, $86.40: approved.");
  expect(await now(id)).toMatchObject({
    status: "approved",
    documentsWaived: { reason: "The printer was broken" },
  });
});

test("what may be entered twice is pointed out", async ({ page }) => {
  const { driver } = await equipment();
  const [one, two] = [
    await spent({ driverId: driver.id, incurredOn: day(-3) }),
    await spent({ driverId: driver.id, incurredOn: day(-2) }),
  ];
  await meanwhile("POST", `expenses/${one.id}/review`, {
    decision: "approve",
    waiveDocuments: { reason: "Known" },
  });
  await signIn(page, await someone("fleet_manager"), "/expenses");
  const row = page.getByRole("listitem").filter({ hasText: driver.name });
  await expect(row.first()).toContainText("It may be entered twice.");
  await row
    .first()
    .getByRole("button", { name: /Review/ })
    .click();
  await expect(sheet(page)).toContainText("Another expense looks the same: Repair, $86.40");
  await press(page, "Not yet");
  await page.goto(`/expenses/${two.id}`);
  await page.getByRole("link", { name: /^Repair, \$86\.40, / }).click();
  await page.waitForURL(`**/expenses/${one.id}`);
  await press(page, "Void");
  await sheet(page).getByLabel("Why", { exact: true }).fill("Entered twice");
  await press(page, "Void it");
  await said(page, "It is voided.");
  await expect(page.getByRole("button", { name: /Review|Change|Void|receipt/ })).toHaveCount(0);
  expect(await now(one.id)).toMatchObject({ status: "voided", voided: { reason: "Entered twice" } });
});

test("a decision isn't made on what somebody changed meanwhile, nor twice when its answer is lost", async ({
  page,
}) => {
  const { driver } = await equipment();
  const receipt = await filed({ type: "receipt" });
  const { id } = await spent({ driverId: driver.id, documentIds: [receipt.id] });
  await signIn(page, await someone("fleet_manager"), `/expenses/${id}`);
  await press(page, "Review");
  await expect(sheet(page)).toContainText("is paid back $86.40");
  await meanwhile("PATCH", `expenses/${id}`, { amount: 860.4 });
  await press(page, "Approve it");
  await expect(sheet(page).getByRole("alert")).toContainText("Nothing is saved");
  expect((await now(id)).status).toBe("submitted");
  await press(page, "Not yet");

  await press(page, "Review");
  await expect(sheet(page)).toContainText("is paid back $860.40");
  // Every answer is lost, however often it is asked again before it gives up.
  await page.route("**/review", async (route) => {
    if (route.request().method() === "POST") await route.fetch();
    return route.abort();
  });
  await press(page, "Approve it");
  await expect(sheet(page).getByRole("alert")).toBeVisible({ timeout: 25_000 });
  const once = (await now(id)).review.reviewedAt;
  await page.unrouteAll({ behavior: "wait" });
  await press(page, "Approve it");
  await said(page, "Repair, $860.40: approved.");
  expect(await now(id)).toMatchObject({
    status: "approved",
    approvedAmount: 860.4,
    review: { reviewedAt: once },
  });
});

test("somebody else's decision isn't taken for one's own", async ({ page }) => {
  const { driver } = await equipment();
  const receipt = await filed({ type: "receipt" });
  const { id } = await spent({ driverId: driver.id, documentIds: [receipt.id] });
  await signIn(page, await someone("fleet_manager"), `/expenses/${id}`);
  await press(page, "Review");
  await expect(sheet(page)).toContainText("is paid back $86.40");
  await meanwhile("POST", `expenses/${id}/review`, { decision: "approve", chargeTo: "driver" });
  await press(page, "Approve it");
  await expect(sheet(page).getByRole("alert")).toContainText("Nothing is saved");
  await press(page, "Not yet");
  await meanwhile("POST", `expenses/${id}/review`, { decision: "approve", chargeTo: "fleet" });
  await press(page, "Review again");
  await sheet(page).getByLabel("Reject it").check();
  await expect(sheet(page)).toContainText("is no longer paid back $86.40");
});

test("a rejected expense is sent again with its receipt, and the reviewer sees what was said", async ({
  page,
}) => {
  const { driver, username } = await atTheWheel();
  const { id } = await spent({ driverId: driver.id });
  await meanwhile("POST", `expenses/${id}/review`, { decision: "reject", note: "Where is the receipt?" });
  await signIn(page, username, `/expenses/${id}`);
  await press(page, "Send it again");
  await sheet(page).getByRole("button", { name: "Send it again" }).click();
  await expect(sheet(page).getByRole("alert")).toContainText("Add what was missing");
  await sheet(page)
    .getByLabel(/^A receipt/)
    .setInputFiles(PAPER);
  await sheet(page).getByLabel("What to tell whoever reviews it").fill("It was in the other truck");
  await sheet(page).getByRole("button", { name: "Send it again" }).click();
  await said(page, "waits for review again");
  const sent = await now(id);
  expect(sent).toMatchObject({ status: "submitted", resubmission: { note: "It was in the other truck" } });
  expect(sent.documentIds).toHaveLength(1);
  await expect(page.getByText(/after it was rejected: Where is the receipt\?/)).toBeVisible();
  // It was reviewed once, so the record of it stays.
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

  await meanwhile("POST", `expenses/${id}/review`, { decision: "reject", note: "It can't be read" });
  await page.reload();
  await press(page, "Change");
  await sheet(page).getByLabel("Notes").fill("Repair of the left mirror");
  await sheet(page).getByRole("button", { name: "Send it again" }).click();
  await said(page, "waits for review again");
  expect(await now(id)).toMatchObject({ status: "submitted", notes: "Repair of the left mirror" });
});

test("whoever reviews an expense sent again is told so", async ({ page }) => {
  const { driver } = await equipment();
  const { id } = await spent({ driverId: driver.id });
  await meanwhile("POST", `expenses/${id}/review`, { decision: "reject", note: "Too much" });
  await meanwhile("POST", `expenses/${id}/resubmit`, { note: "That is what the shop charges" });
  await signIn(page, await someone("owner"), `/expenses/${id}`);
  await press(page, "Review");
  await expect(sheet(page)).toContainText("after it was rejected: Too much");
  await expect(sheet(page)).toContainText("That is what the shop charges");
});

test("who can't delete an expense entered twice can void it", async ({ page }) => {
  const { driver } = await equipment();
  const { id } = await spent({ driverId: driver.id });
  await signIn(page, await someone("dispatcher"), `/expenses/${id}`);
  await heading(page, "Repair, $86.40");
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await press(page, "Void");
  await sheet(page).getByLabel("Why", { exact: true }).fill("Entered twice");
  await press(page, "Void it");
  await said(page, "It is voided.");
  expect((await now(id)).status).toBe("voided");
});

test("who bills and also drives changes only their own", async ({ page }) => {
  const [{ driver }, other] = [await equipment(), await equipment()];
  const [mine, theirs] = [await spent({ driverId: driver.id }), await spent({ driverId: other.driver.id })];
  const both = await someone(["expenses:read"], async (principalId) => {
    await meanwhile("PATCH", `drivers/${driver.id}`, { principalId });
  });
  await signIn(page, both, `/expenses/${mine.id}`);
  await expect(page.getByRole("button", { name: "Change" })).toBeVisible();
  await page.goto(`/expenses/${theirs.id}`);
  await heading(page, "Repair, $86.40");
  await expect(page.getByRole("button", { name: /Change|receipt|Delete/ })).toHaveCount(0);
});

test("a driver adds an expense, and sends it again after it was rejected", async ({ page }) => {
  const { driver, truck, username } = await atTheWheel();
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await signIn(page, username, "/expenses");
  await heading(page, "Your expenses");
  await press(page, "Add an expense");
  await sheet(page).getByLabel("What for").selectOption("parking");
  await sheet(page).getByLabel("Amount, $").fill("22");
  await expect(sheet(page).getByLabel(/Who carries|Driver$|Load/)).toHaveCount(0);
  await expect(sheet(page).getByLabel(/Approve/)).toHaveCount(0);
  await sheet(page).getByLabel("Receipt").setInputFiles(PAPER);
  await press(page, "Record it");
  await told(page, "Parking, $22.00 is recorded and waits for review.");
  await heading(page, "Parking, $22.00");
  await expect(card(page, "Documents")).toContainText("Parking receipt");
  const id = page.url().split("/").pop() ?? "";
  expect(await now(id)).toMatchObject({ driverId: driver.id, truckId: truck.id, paidBy: "driver" });

  await meanwhile("POST", `expenses/${id}/review`, { decision: "reject", note: "It says 12 dollars" });
  await page.goto("/expenses");
  const sentBack = card(page, /^Rejected/);
  await expect(sentBack).toContainText("It says 12 dollars");
  await sentBack.getByRole("button", { name: /^Change it/ }).click();
  await sheet(page).getByLabel("Amount, $").fill("12");
  await press(page, "Send it again");
  await said(page, "waits for review again");
  await expect(card(page, /^Waiting for the office/)).toContainText("$12.00");
  expect(await now(id)).toMatchObject({ status: "submitted", amount: 12 });

  await meanwhile("POST", `expenses/${id}/review`, { decision: "approve" });
  await page.goto(`/expenses/${id}`);
  await expect(card(page, "The decision")).toContainText("You are paid back $12.00");
  await expect(page.getByRole("button", { name: "Change" })).toHaveCount(0);
  await press(page, "Add a receipt");
  await sheet(page)
    .getByLabel(/^One PDF/)
    .setInputFiles({ ...PAPER, name: "second.pdf" });
  await press(page, "Add it");
  await said(page, "The receipt is on file.");
  await expect(card(page, "Documents").getByRole("listitem")).toHaveCount(2);
  expect((await now(id)).status).toBe("approved");
  await page.goto("/expenses/all");
  await expect(page.getByRole("navigation", { name: "What to look at" })).toHaveCount(0);
});

test("expenses are found, narrowed and added up", async ({ page }) => {
  const { truck, tag } = await equipment();
  const { id } = await spent({ paidBy: "company", truckId: truck.id, vendor: `Shop ${tag}`, amount: 512.35 });
  await spent({ paidBy: "company", truckId: truck.id, category: "parts", amount: 9 });
  await meanwhile("POST", `expenses/${id}/review`, { decision: "approve" });
  await signIn(page, await someone("fleet_manager"), "/expenses/totals?by=truck");
  const row = page.getByRole("row", { name: new RegExp(truck.unitNumber) });
  await expect(row).toContainText("$512.35");
  await row.getByRole("link").click();
  await expect(page.getByText(`Only for Truck ${truck.unitNumber}.`)).toBeVisible();
  const shown = card(page, /^Expenses shown/);
  await expect(shown.getByRole("listitem")).toHaveCount(2);
  await page.getByLabel("Status").selectOption("approved");
  await expect(shown.getByRole("listitem")).toHaveCount(1);
  await press(page, "Show everybody's");
  await page.getByLabel("Search").fill(tag);
  await expect(shown.getByRole("listitem")).toHaveCount(1);
  await expect(shown).toContainText(`Shop ${tag}`);
});

test("who bills reads expenses, and decides on none", async ({ page }) => {
  const { id } = await spent({ vendor: "Dock 9" });
  await signIn(page, await someone("billing"), "/expenses/totals");
  await expect(page.getByRole("columnheader", { name: "What for" })).toBeVisible();
  // They aren't told what trucks are called, so can't add up by them.
  await expect(page.getByLabel("Added up by").getByRole("option")).toHaveText(["What for", "Driver"]);
  await page.goto(`/expenses/${id}`);
  await heading(page, "Repair, $86.40");
  await expect(page.getByRole("button", { name: /Record|Review|Change|Void|Delete|receipt/ })).toHaveCount(0);
});

test("approving as it is entered says what that does to the driver's pay", async ({ page }) => {
  const { driver } = await equipment({ driver: { classification: "owner_operator" } });
  await signIn(page, await someone("fleet_manager"), "/expenses");
  await press(page, "Record an expense");
  await sheet(page).getByLabel("What for").selectOption("parts");
  await sheet(page).getByLabel("Amount, $").fill("75");
  await sheet(page).getByRole("combobox", { name: "Driver" }).fill(driver.name);
  await page.getByRole("option", { name: driver.name }).click();
  await sheet(page).getByLabel("Receipt").setInputFiles(PAPER);
  await sheet(page)
    .getByLabel(/^Approve it now/)
    .check();
  await sheet(page).getByLabel("Who carries the cost").selectOption("driver");
  await expect(sheet(page)).toContainText(`$75.00 is taken off ${driver.name}'s next statement.`);
  await press(page, "Record it");
  await told(page, `and approved. $75.00 is taken off ${driver.name}'s next statement.`);
  await expect(card(page, "Documents")).toContainText("Receipt");
});

test("what a job cost is recorded from the job", async ({ page }) => {
  const { truck } = await equipment();
  const job = await meanwhile("POST", "maintenance", {
    truckId: truck.id,
    category: "tires",
    description: "Two drive tires",
    vendor: "Tire Barn",
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/jobs/${job.id}`);
  await press(page, "Record what it cost");
  await expect(sheet(page).getByLabel("Where it was paid")).toHaveValue("Tire Barn");
  await sheet(page).getByLabel("Amount, $").fill("940");
  await sheet(page)
    .getByLabel(/^Approve it now/)
    .check();
  await press(page, "Record it");
  await said(page, "Repair, $940.00 is recorded and approved.");
  await expect(card(page, "What it cost")).toContainText("Approved$940.00");
  await page.getByRole("link", { name: "The expense" }).click();
  await heading(page, "Repair, $940.00");
  await expect(card(page, "What it belongs to")).toContainText(truck.unitNumber);
  await page.getByRole("link", { name: "The work it pays for" }).click();
  await heading(page, "Two drive tires");
});
