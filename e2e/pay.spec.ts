import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { BY_THE_MILE, drove, terminal } from "./pay.js";
import { heading, meanwhile, signIn, someone } from "./people.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const statementOf = async (driverId: string) =>
  (await meanwhile("GET", `settlements?driverId=${driverId}`)).items[0];
const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).click();
const inSheet = (page: Page) => page.getByRole("dialog");

test("a statement is started, checked, approved and recorded as paid", async ({ page }) => {
  const { driver, trip } = await drove(BY_THE_MILE);
  await signIn(page, await someone("billing"), "/driver-pay");
  await heading(page, "Driver pay");
  await press(page, "Start statements");
  await press(page, "Start them");
  await expect(page.getByRole("dialog", { name: "Start statements" })).toHaveCount(0);
  await expect.poll(() => statementOf(driver.id)).toBeTruthy();
  if (await inSheet(page).count()) await press(page, "Done");

  await page.getByRole("link", { name: driver.name }).first().click();
  await heading(page, "To check and approve");
  const trips = card(page, "Trips");
  await expect(trips).toContainText(trip.tripNumber);
  await expect(trips).toContainText("453 loaded miles at $0.60");
  await expect(card(page, "In all")).toContainText("To pay$271.80");

  await press(page, "Add to it");
  await inSheet(page).getByLabel("What for").selectOption({ label: "Advance, taken back" });
  await inSheet(page).getByLabel("Amount, $").fill("100");
  await inSheet(page).getByLabel(/^Why/).fill("Fuel money");
  await press(page, "Add it");
  await expect(card(page, "Taken off")).toContainText("Fuel money");
  await expect(card(page, "In all")).toContainText("To pay$171.80");

  await press(page, "Approve");
  await expect(inSheet(page)).toContainText("$171.80");
  await press(page, "Approve it");
  await expect(page.getByRole("status").filter({ hasText: "is approved." })).toBeFocused();
  await heading(page, "To be paid today");
  const file = page.waitForEvent("download");
  await press(page, "Download PDF");
  expect((await file).suggestedFilename()).toMatch(/^ST-\d{4}-\d{4}\.pdf$/);

  await press(page, "Record payment");
  await inSheet(page).getByLabel("How").selectOption({ label: "ACH" });
  await inSheet(page).getByLabel("Check or trace number").fill("T-9");
  await press(page, "Record it");
  await heading(page, /^Paid .*ACH$/);
  expect(await statementOf(driver.id)).toMatchObject({
    status: "paid",
    payment: { method: "ach", reference: "T-9" },
  });
  await expect(page.getByRole("button", { name: /Open again|Dates|Delete/ })).toHaveCount(0);
});

test("a trip whose rate is missing holds approval up until it is filled in", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "1 trip's pay isn't known");
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  await press(page, /Fill in what is missing/);
  await inSheet(page).getByLabel("Per loaded mile, $").fill("0.7");
  await inSheet(page).getByLabel("Free time before detention, minutes").fill("120");
  await inSheet(page)
    .getByLabel(/^Late by this/)
    .fill("15");
  await inSheet(page).getByLabel("Detention, per hour, $").fill("20");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: "is filled in." })).toBeFocused();
  await heading(page, "To check and approve");
  await expect(card(page, "In all")).toContainText("$317.10");
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("completed");
});

/** Opens the sheet that fills in a trip's rates, and fills it. */
async function fill(page: Page, rate: string) {
  await press(page, /Fill in what is missing/);
  await inSheet(page).getByLabel("Per loaded mile, $").fill(rate);
  await inSheet(page).getByLabel("Free time before detention, minutes").fill("120");
  await inSheet(page)
    .getByLabel(/^Late by this/)
    .fill("15");
  await inSheet(page).getByLabel("Detention, per hour, $").fill("20");
}

test("a trip's pay is filled in once, though the answer is lost", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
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
  await expect(page.getByRole("status").filter({ hasText: "is filled in." })).toBeVisible();
  await expect(card(page, "In all")).toContainText("$317.10");
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("completed");
});

test("a rate somebody else filled in meanwhile stays", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await fill(page, "0.7");
  await meanwhile("PATCH", `trips/${trip.id}/pay`, {
    payRates: { loadedRatePerMile: 0.8 },
    was: { payRates: { loadedRatePerMile: null } },
  });
  await press(page, "Save");
  await expect(inSheet(page).getByRole("alert")).toContainText("was filled in while this was open");
  const now = await meanwhile("GET", `trips/${trip.id}`);
  expect(now).toMatchObject({ status: "completed", payRates: { loadedRatePerMile: 0.8 } });
});

test("a team's drivers can be paid at different rates for one trip", async ({ page }) => {
  const second = (await equipment({ driver: { payRates: { ...BY_THE_MILE, loadedRatePerMile: 0.65 } } }))
    .driver;
  const { driver, trip } = await drove(undefined, { team: second.id });
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await fill(page, "0.6");
  await expect(inSheet(page)).toContainText("for this driver alone");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: "is filled in." })).toBeVisible();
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
  await press(page, /Fill in what is missing/);
  await inSheet(page)
    .getByLabel(/^Truck ordered, not used/)
    .fill("150");
  await press(page, "Save");
  await expect(page.getByRole("status").filter({ hasText: "is filled in." })).toBeVisible();
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("cancelled");
});

test("an approval tried again looks again at what it approves", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await press(page, "Approve");
  const lost = (url: URL) => url.pathname.endsWith(`/settlements/${draft.id}/approve`);
  await page.route(lost, (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await press(page, "Approve it");
  await expect(inSheet(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll();
  await meanwhile("POST", "pay-adjustments", {
    driverId: driver.id,
    kind: "advance",
    amount: 90,
    note: "Cash",
    settlementId: draft.id,
  });
  await press(page, "Approve it");
  await expect(inSheet(page).getByRole("alert")).toContainText("Somebody else changed");
  expect((await statementOf(driver.id)).status).toBe("draft");
});

test("a statement can be started for days of one's own, with its pay date", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  await signIn(page, await someone("billing"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Start a statement");
  await inSheet(page).getByLabel("For").selectOption({ label: "Days I choose myself" });
  await inSheet(page).getByLabel("First day").fill(day(-4));
  await inSheet(page).getByLabel("Last day").fill(day(-1));
  await inSheet(page).getByLabel("To be paid").fill(day(3));
  await press(page, "Start it");
  await heading(page, "To check and approve");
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
  await expect(page.getByRole("button", { name: "Start a statement" })).toBeVisible();
});

test("somebody who keeps no rates holds the trip over instead", async ({ page }) => {
  const { driver, trip } = await drove();
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await expect(page.getByRole("button", { name: /Hold for the next one/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Fill in/ })).toHaveCount(0);
  await press(page, /Hold for the next one/);
  await expect(card(page, "Held for the next statement")).toContainText(trip.tripNumber);
  await press(page, /Count it now/);
  await expect(card(page, "Trips")).toContainText(trip.tripNumber);
});

test("a statement that changed since it was shown isn't approved", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await press(page, "Approve");
  await meanwhile("POST", "pay-adjustments", {
    driverId: driver.id,
    kind: "bonus",
    amount: 5000,
    note: "Typed one zero too many",
    settlementId: draft.id,
  });
  await press(page, "Approve it");
  await expect(inSheet(page).getByRole("alert")).toContainText("Somebody else changed");
  expect((await statementOf(driver.id)).status).toBe("draft");
});

test("a pay day is recorded at once, but for a statement somebody changed", async ({ page }) => {
  const people = await Promise.all([drove(BY_THE_MILE), drove(BY_THE_MILE)]);
  const made = [];
  for (const { driver } of people) {
    const { id } = await meanwhile("POST", "settlements", { driverId: driver.id });
    made.push(await meanwhile("POST", `settlements/${id}/approve`));
  }
  const [first, second] = made;
  await signIn(page, await someone("billing"), "/driver-pay");
  await card(page, /To pay today/)
    .getByRole("button", { name: /Record/ })
    .click();
  // Other tests pay their drivers today too.
  for (const box of await inSheet(page).getByRole("checkbox").all()) await box.uncheck();
  await inSheet(page).getByLabel(new RegExp(first.number)).check();
  await inSheet(page).getByLabel(new RegExp(second.number)).check();
  await inSheet(page).getByLabel("How").selectOption({ label: "Check" });
  await meanwhile("POST", `settlements/${second.id}/reopen`);
  await press(page, "Record 2 as paid");
  const said = page.getByRole("status").filter({ hasText: "Not recorded" });
  await expect(said).toContainText("1 statement is recorded as paid.");
  await expect(said).toContainText(second.number);
  expect((await meanwhile("GET", `settlements/${first.id}`)).status).toBe("paid");
  expect((await meanwhile("GET", `settlements/${second.id}`)).status).toBe("draft");
});

test("a driver's rates, regular deductions and escrow are kept on one page", async ({ page }) => {
  const { driver } = await equipment({ driver: { classification: "owner_operator" } });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Change rates");
  await inSheet(page)
    .getByRole("combobox", { name: "Paid", exact: true })
    .selectOption({ label: "A percentage of the load" });
  await inSheet(page).getByLabel("Of the line haul, %").fill("72.5");
  await press(page, "Save changes");
  await expect(card(page, "Rates")).toContainText("Of the line haul72.5%");

  await press(page, "Open an account");
  await inSheet(page).getByLabel("Target, $").fill("2000");
  await press(page, "Open it");
  await expect(card(page, "Escrow")).toContainText("Target $2,000.00");
  await press(page, /Add interest or a balance/);
  await inSheet(page)
    .getByLabel("What it is")
    .selectOption({ label: "What it held before it was kept here" });
  await inSheet(page).getByLabel("Amount, $").fill("650");
  await press(page, "Add it");
  await expect(card(page, "Escrow")).toContainText("$650.00");

  await press(page, "Take something regularly");
  await inSheet(page).getByLabel("What for").selectOption({ label: "Escrow deposit" });
  await inSheet(page).getByLabel("Escrow account").selectOption({ label: "Escrow, $650.00" });
  await inSheet(page).getByLabel("Amount each time, $").fill("50");
  await press(page, "Set it up");
  const taken = card(page, "Taken regularly");
  await expect(taken).toContainText("$50.00");
  await press(page, "Change , Escrow deposit");
  await inSheet(page).getByLabel("Amount each time, $").fill("75");
  await press(page, "Save changes");
  await expect(taken).toContainText("$75.00");
  await press(page, /^Stop/);
  await expect(taken).toContainText("Stopped.");
});

test("a chargeback to an owner-operator asks for its paper, or why there is none", async ({ page }) => {
  const { driver } = await equipment({ driver: { classification: "owner_operator" } });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  await press(page, "Add an adjustment");
  await inSheet(page).getByLabel("What for").selectOption({ label: "Chargeback" });
  await inSheet(page).getByLabel("Amount, $").fill("80");
  await inSheet(page)
    .getByLabel(/^Why, as/)
    .fill("Lost straps");
  await press(page, "Add it");
  await expect(inSheet(page).getByRole("alert")).toBeVisible();
  await inSheet(page)
    .getByLabel("The paper behind it")
    .setInputFiles({
      name: "straps.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
    });
  await press(page, "Add it");
  const waiting = card(page, /Adjustments waiting/);
  await expect(waiting).toContainText("Lost straps");
  await expect(waiting).toContainText("-$80.00");
  const [one] = (await meanwhile("GET", `pay-adjustments?driverId=${driver.id}`)).items;
  expect(one.documentId).toBeTruthy();
  await press(page, /^Void/);
  await inSheet(page).getByLabel("Why?").fill("They were found");
  await press(page, "Void it");
  await expect(waiting).toContainText("None wait for a statement.");
});

test("a terminal can be paid on a schedule of its own", async ({ page }) => {
  const yard = await terminal();
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await expect(card(page, yard.name)).toContainText("company's");
  await press(page, `Change schedule of ${yard.name}`);
  await inSheet(page).getByLabel("Statements are made").selectOption({ label: "Every month" });
  await inSheet(page)
    .getByLabel(/^Paid this many days/)
    .fill("5");
  await press(page, "Save changes");
  await expect(card(page, yard.name)).toContainText("Every month, paid 5 days after it ends.");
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
  await expect(card(page, "Taken regularly")).toContainText("Nothing is.");
  await page.getByRole("link", { name: /^ST-/ }).click();
  await expect(page.locator("main")).toContainText("453 loaded miles at $0.60");
  await expect(page.locator("main")).not.toContainText("For the office alone");
  await expect(page.locator("main").getByRole("button")).toHaveText(["Download PDF"]);
  expect(statement.status).toBe("approved");
});

test("a dispatcher is shown no pay", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/driver-pay");
  await heading(page, /access to this section/);
});
