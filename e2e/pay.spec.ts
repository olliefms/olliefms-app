import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { BY_THE_MILE, drove, terminal } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const statementOf = async (driverId: string) =>
  (await meanwhile("GET", `settlements?driverId=${driverId}`)).items[0];
/** A draft for one driver, made here or by the test that starts everyone's at once. */
const draftFor = async (driverId: string) =>
  (await statementOf(driverId)) ??
  meanwhile("POST", "settlements", { driverId }).catch(
    async (e) => (await statementOf(driverId)) ?? Promise.reject(e),
  );
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const inSheet = (page: Page) => page.getByRole("dialog");

test("a statement is started, checked, approved and recorded as paid", async ({ page }) => {
  const { driver, trip } = await drove(BY_THE_MILE);
  await signIn(page, await someone("billing"), "/driver-pay");
  await heading(page, "Driver pay");
  await press(page, "Start statements");
  await press(page, /^Start$/);
  // A run works through every driver the other tests made too.
  await expect(page.getByRole("dialog", { name: "Start statements" })).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => statementOf(driver.id)).toBeTruthy();
  if (await inSheet(page).count()) await press(page, "Done");

  await page.getByRole("link", { name: driver.name }).first().click();
  await heading(page, "Needs approval");
  const trips = card(page, "Trips");
  await expect(trips).toContainText(trip.tripNumber);
  await expect(trips).toContainText("453 loaded miles at $0.60");
  await expect(card(page, "Total")).toContainText("To pay$271.80");

  await press(page, "Add adjustment");
  await inSheet(page).getByRole("combobox", { name: "Type" }).selectOption({ label: "Advance repayment" });
  await inSheet(page).getByLabel("Amount, $").fill("100");
  await inSheet(page)
    .getByLabel(/^Reason \(visible/)
    .fill("Fuel money");
  await press(page, "Add");
  await expect(card(page, "Deductions")).toContainText("Fuel money");
  await expect(card(page, "Total")).toContainText("To pay$171.80");

  await press(page, "Approve");
  await expect(inSheet(page)).toContainText("$171.80");
  await press(page, "Approve");
  await expect(page.getByRole("status").filter({ hasText: "approved." })).toBeFocused();
  await heading(page, "Pay date today");
  const file = page.waitForEvent("download");
  await press(page, "Download PDF");
  expect((await file).suggestedFilename()).toMatch(/^ST-\d{4}-\d{4}\.pdf$/);

  await press(page, "Record payment");
  await inSheet(page).getByLabel("Method").selectOption({ label: "ACH" });
  await inSheet(page).getByLabel("Check or trace number").fill("T-9");
  await press(page, "Record");
  await heading(page, /^Paid .*ACH$/);
  expect(await statementOf(driver.id)).toMatchObject({
    status: "paid",
    payment: { method: "ach", reference: "T-9" },
  });
  await expect(page.getByRole("button", { name: /Reopen|Dates|Delete/ })).toHaveCount(0);
});

test("a trip whose rate is missing holds approval up until it is filled in", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "Pay incomplete for 1 trip");
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await press(page, /Complete pay details/);
  await inSheet(page).getByLabel("Per loaded mile, $").fill("0.7");
  await inSheet(page).getByLabel("Free time before detention, minutes").fill("120");
  await inSheet(page)
    .getByLabel(/^Late arrival grace/)
    .fill("15");
  await inSheet(page).getByLabel("Detention, per hour, $").fill("20");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: /^Pay for .* saved/ })).toBeFocused();
  await heading(page, "Needs approval");
  await expect(card(page, "Total")).toContainText("$317.10");
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("completed");
});

/** Opens the sheet that fills in a trip's rates, and fills it. */
async function fill(page: Page, rate: string) {
  await press(page, /Complete pay details/);
  await inSheet(page).getByLabel("Per loaded mile, $").fill(rate);
  await inSheet(page).getByLabel("Free time before detention, minutes").fill("120");
  await inSheet(page)
    .getByLabel(/^Late arrival grace/)
    .fill("15");
  await inSheet(page).getByLabel("Detention, per hour, $").fill("20");
}

test("a trip's pay is filled in once, though the answer is lost", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await fill(page, "0.7");
  const lost = (url: URL) => url.pathname.endsWith(`/trips/${trip.id}/pay`);
  await page.route(lost, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await press(page, "Save");
  await expect(inSheet(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll();
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: /^Pay for .* saved/ })).toBeVisible();
  await expect(card(page, "Total")).toContainText("$317.10");
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("completed");
});

test("a rate somebody else filled in meanwhile stays", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await fill(page, "0.7");
  await meanwhile("PATCH", `trips/${trip.id}/pay`, {
    payRates: { loadedRatePerMile: 0.8 },
    was: { payRates: { loadedRatePerMile: null } },
  });
  await press(page, "Save");
  await expect(inSheet(page).getByRole("alert")).toContainText("was updated by someone else");
  const now = await meanwhile("GET", `trips/${trip.id}`);
  expect(now).toMatchObject({ status: "completed", payRates: { loadedRatePerMile: 0.8 } });
});

test("a team's drivers can be paid at different rates for one trip", async ({ page }) => {
  const second = (await equipment({ driver: { payRates: { ...BY_THE_MILE, loadedRatePerMile: 0.65 } } }))
    .driver;
  const { driver, trip } = await drove(undefined, { team: second.id });
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await fill(page, "0.6");
  await expect(inSheet(page)).toContainText("this driver");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: /^Pay for .* saved/ })).toBeVisible();
  const { pay } = await meanwhile("GET", `trips/${trip.id}`);
  const paid = (id: string) =>
    pay.find((one: { driverId: string }) => one.driverId === id).rates.loadedRatePerMile.value;
  expect([paid(driver.id), paid(second.id)]).toEqual([0.6, 0.65]);
});

test("a cancelled trip's pay is filled in without bringing it back", async ({ page }) => {
  const { driver, truck, load } = await drove(BY_THE_MILE);
  const tag = crypto.randomUUID().slice(0, 6);
  const again = await meanwhile("POST", "loads", {
    loadNumber: `LD-${tag}`,
    customerId: load.customer.id,
    stops: load.stops.map((stop: { type: string; facility: { id: string } }, i: number) => ({
      type: stop.type,
      facilityId: stop.facility.id,
      appointmentKind: "appointment",
      appointmentStart: `${day(1)}T0${5 + i}:00`,
    })),
  });
  const trip = await meanwhile("POST", "trips", {
    tripNumber: `TR-${tag}`,
    truckId: truck.id,
    driverId: driver.id,
    loadedMiles: 0,
    deadheadMiles: 30,
    stops: again.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  await meanwhile("PUT", `trips/${trip.id}/dispatch`);
  await meanwhile("PUT", `trips/${trip.id}/cancellation`, { reason: "tonu" });
  const draft = await meanwhile("POST", "settlements", {
    driverId: driver.id,
    periodStart: day(-4),
    periodEnd: day(1),
    payDate: day(2),
  });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await press(page, /Complete pay details/);
  await inSheet(page).getByLabel(/^TONU/).fill("150");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: /^Pay for .* saved/ })).toBeVisible();
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("cancelled");
});

test("an approval tried again looks again at what it approves", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await press(page, "Approve");
  const lost = (url: URL) => url.pathname.endsWith(`/settlements/${draft.id}/approve`);
  await page.route(lost, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await press(page, "Approve");
  await expect(inSheet(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll();
  await meanwhile("POST", "pay-adjustments", {
    driverId: driver.id,
    kind: "advance",
    amount: 90,
    note: "Cash",
    settlementId: draft.id,
  });
  await press(page, "Approve");
  await expect(inSheet(page).getByRole("alert")).toContainText("Someone else changed");
  expect((await statementOf(driver.id)).status).toBe("draft");
});

test("a statement can be started for days of one's own, with its pay date", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Start statement");
  await inSheet(page).getByLabel("Pay period").selectOption({ label: "Custom dates" });
  await inSheet(page).getByLabel("First day").fill(day(-4));
  await inSheet(page).getByLabel("Last day").fill(day(-1));
  await inSheet(page).getByLabel("Pay date").fill(day(3));
  await press(page, /^Start$/);
  await heading(page, "Needs approval");
  expect(await statementOf(driver.id)).toMatchObject({
    periodStart: day(-4),
    periodEnd: day(-1),
    payDate: day(3),
  });
});

test("somebody who has left can still be given a last statement", async ({ page }) => {
  const { driver } = await equipment();
  await meanwhile("PATCH", `drivers/${driver.id}`, { archived: true });
  await signIn(page, await someone("owner"), "/driver-pay/drivers");
  await page.getByLabel("Search").fill(driver.name);
  await page.getByRole("link", { name: `${driver.name} (archived)` }).click();
  await expect(page.getByRole("button", { name: "Start statement" })).toBeVisible();
});

test("somebody who keeps no rates holds the trip over instead", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await expect(page.getByRole("button", { name: /Hold for next statement/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Complete pay details/ })).toHaveCount(0);
  await press(page, /Hold for next statement/);
  await expect(card(page, "Held for next statement")).toContainText(trip.tripNumber);
  await press(page, /Include now/);
  await expect(card(page, "Trips")).toContainText(trip.tripNumber);
});

test("a statement that changed since it was shown isn't approved", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await draftFor(driver.id);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await press(page, "Approve");
  await meanwhile("POST", "pay-adjustments", {
    driverId: driver.id,
    kind: "bonus",
    amount: 5000,
    note: "Typed one zero too many",
    settlementId: draft.id,
  });
  await press(page, "Approve");
  await expect(inSheet(page).getByRole("alert")).toContainText("Someone else changed");
  expect((await statementOf(driver.id)).status).toBe("draft");
});

test("a pay day is recorded at once, but for a statement somebody changed", async ({ page }) => {
  const people = await Promise.all([drove(BY_THE_MILE), drove(BY_THE_MILE)]);
  const made = [];
  for (const { driver } of people) {
    const { id } = await draftFor(driver.id);
    made.push(await meanwhile("POST", `settlements/${id}/approve`));
  }
  const [first, second] = made;
  await signIn(page, await someone("billing"), "/driver-pay");
  await card(page, /Due today/)
    .getByRole("button", { name: /Record/ })
    .click();
  await expect(inSheet(page).getByLabel(new RegExp(second.number))).toBeChecked();
  // Other tests pay their drivers today too.
  for (const box of await inSheet(page).getByRole("checkbox").all()) await box.uncheck();
  await inSheet(page).getByLabel(new RegExp(first.number)).check();
  await inSheet(page).getByLabel(new RegExp(second.number)).check();
  await inSheet(page).getByLabel("Method").selectOption({ label: "Check" });
  await meanwhile("POST", `settlements/${second.id}/reopen`);
  await press(page, "Record 2 as paid");
  const said = page.getByRole("status").filter({ hasText: "Not recorded" });
  await expect(said).toContainText("1 statement marked paid.");
  await expect(said).toContainText(second.number);
  expect((await meanwhile("GET", `settlements/${first.id}`)).status).toBe("paid");
  expect((await meanwhile("GET", `settlements/${second.id}`)).status).toBe("draft");
});

test("a driver's rates, regular deductions and escrow are kept on one page", async ({ page }) => {
  const { driver } = await equipment({ driver: { classification: "owner_operator" } });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Edit rates");
  await inSheet(page)
    .getByRole("combobox", { name: "Paid", exact: true })
    .selectOption({ label: "Percentage of load" });
  await inSheet(page).getByLabel("% of line haul, %").fill("72.5");
  await press(page, "Save changes");
  await expect(card(page, "Rates")).toContainText("% of line haul72.5%");

  await press(page, "Open account");
  await inSheet(page).getByLabel("Target, $").fill("2000");
  await press(page, /^Open$/);
  await expect(card(page, "Escrow")).toContainText("Target $2,000.00");
  await press(page, /Add interest or opening balance/);
  await inSheet(page).getByLabel("Type").selectOption({ label: "Opening balance" });
  await inSheet(page).getByLabel("Amount, $").fill("650");
  await press(page, "Add");
  await expect(card(page, "Escrow")).toContainText("$650.00");

  await press(page, "Add deduction");
  await inSheet(page).getByRole("combobox", { name: "Type" }).selectOption({ label: "Escrow deposit" });
  await inSheet(page).getByLabel("Escrow account").selectOption({ label: "Escrow, $650.00" });
  await inSheet(page).getByLabel("Amount, $").fill("50");
  await press(page, "Set up");
  const taken = card(page, "Recurring deductions");
  await expect(taken).toContainText("$50.00");
  await press(page, /^Edit\s*,? ?Escrow deposit/);
  await inSheet(page).getByLabel("Amount, $").fill("75");
  await press(page, "Save changes");
  await expect(taken).toContainText("$75.00");
  await press(page, /^Stop/);
  await expect(taken).toContainText("Stopped.");
});

test("a chargeback to an owner-operator asks for its paper, or why there is none", async ({ page }) => {
  const { driver } = await equipment({ driver: { classification: "owner_operator" } });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Add adjustment");
  await inSheet(page).getByRole("combobox", { name: "Type" }).selectOption({ label: "Chargeback" });
  await inSheet(page).getByLabel("Amount, $").fill("80");
  await inSheet(page)
    .getByLabel(/^Reason \(visible/)
    .fill("Lost straps");
  await press(page, "Add");
  await expect(inSheet(page).getByRole("alert")).toBeVisible();
  await inSheet(page)
    .getByLabel("Supporting document")
    .setInputFiles({
      name: "straps.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
    });
  await press(page, "Add");
  const waiting = card(page, /Pending adjustments/);
  await expect(waiting).toContainText("Lost straps");
  await expect(waiting).toContainText("-$80.00");
  const [one] = (await meanwhile("GET", `pay-adjustments?driverId=${driver.id}`)).items;
  expect(one.documentId).toBeTruthy();
  await press(page, /^Void/);
  await inSheet(page).getByLabel("Reason").fill("They were found");
  await press(page, "Void");
  await expect(waiting).toContainText("None pending.");
});

test("a terminal can be paid on a schedule of its own", async ({ page }) => {
  const yard = await terminal();
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await expect(card(page, yard.name)).toContainText("Company schedule");
  await press(page, `Edit schedule of ${yard.name}`);
  await inSheet(page).getByLabel("Frequency").selectOption({ label: "Monthly" });
  await inSheet(page)
    .getByLabel(/^Days from period end/)
    .fill("5");
  await press(page, "Save changes");
  await expect(card(page, yard.name)).toContainText("Monthly, paid 5 days after it ends.");
});

test("a driver sees approved statements of their own and nothing to change", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const other = await drove(BY_THE_MILE);
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  for (const person of [driver, other.driver]) {
    const { id } = await meanwhile("POST", "settlements", {
      driverId: person.id,
      internalNotes: "For the office alone",
    });
    await meanwhile("POST", `settlements/${id}/approve`);
  }
  const statement = await statementOf(driver.id);
  await signIn(page, username, "/driver-pay");
  await heading(page, "Your pay");
  await expect(page.getByRole("link", { name: /^ST-/ })).toHaveCount(1);
  await expect(card(page, "Recurring deductions")).toContainText("None.");
  await page.getByRole("link", { name: /^ST-/ }).click();
  await expect(page.locator("main")).toContainText("453 loaded miles at $0.60");
  await expect(page.locator("main")).not.toContainText("For the office alone");
  await expect(page.locator("main").getByRole("button")).toHaveText(["View PDF", "Download PDF"]);
  expect(statement.status).toBe("approved");
});

test("a dispatcher is shown no pay", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/driver-pay");
  await heading(page, "No access");
});

test("a server from before pay plans pays by terminal, and offers no switch", async ({ page }) => {
  const yard = await terminal();
  await page.route("**/v1/pay-plans?**", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/problem+json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ type: "not-found", title: "Not found", status: 404 }),
    }),
  );
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await expect(page.getByRole("heading", { name: yard.name })).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch to pay plans" })).toHaveCount(0);
});
