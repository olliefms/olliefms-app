import { expect, type Page, test } from "@playwright/test";
import { day } from "./fleet.js";
import { BY_THE_MILE, drove, terminal } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const inSheet = (page: Page) => page.getByRole("dialog");

const FLAT = {
  payMethod: "flat",
  flatPerTrip: 500,
  extraStopFee: 0,
  detentionRatePerHour: 0,
  freeDwellMinutes: 120,
  lateGraceMinutes: 15,
};

/** Where a terminal is, far from the docks the trips here go to. */
const home = () =>
  meanwhile("POST", "facilities", {
    name: `Home yard ${crypto.randomUUID().slice(0, 6)}`,
    address: { line1: "1 Yard Road", city: "Denver", state: "CO" },
    timezone: "Etc/UTC",
    lat: 39.74,
    lng: -104.99,
  });
/** A driver back from three nights out that only the trip's own times tell of. */
async function away(
  terms: object = { method: "per_day", dailyAmount: 80, leavingShare: 50 },
  driver: object = {},
  rates: object = BY_THE_MILE,
  trip: object = {},
) {
  const { id: facilityId } = await home();
  const made = await drove(rates, { nights: 3, terminal: { facilityId }, driver, trip });
  await meanwhile("PUT", `terminals/${made.terminalId}/per-diem`, { ...terms, startsOn: day(-9) });
  return made;
}

test("a terminal's per diem is set, and a driver's own amount beside it", async ({ page }) => {
  const { id: facilityId } = await home();
  const base = await terminal({ facilityId });
  const driver = await meanwhile("POST", "drivers", {
    name: `Pat ${base.name}`,
    terminalId: base.id,
    classification: "company",
  });
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  await heading(page, "Driver pay");
  await expect(card(page, "Company per diem")).toContainText("Not paid");
  await press(page, `Edit per diem of ${base.name}`);
  await expect(inSheet(page).getByRole("combobox", { name: "Paid" })).toContainText("Default: not paid");
  await inSheet(page).getByRole("combobox", { name: "Paid" }).selectOption({ label: "Per day" });
  await inSheet(page).getByLabel("Full day, $").fill("80");
  await inSheet(page).getByLabel("Day out").selectOption({ label: "50%" });
  await inSheet(page).getByLabel("Day home").selectOption({ label: "50%" });
  await press(page, "Save changes");
  await expect(
    page.getByRole("status").filter({ hasText: `Per diem saved for ${base.name}.` }),
  ).toBeFocused();
  await expect(card(page, base.name)).toContainText("$80.00 per day");
  expect((await meanwhile("GET", `terminals/${base.id}/per-diem`)).own).toMatchObject({
    method: "per_day",
    dailyAmount: 80,
    leavingShare: 50,
    returningShare: 50,
  });

  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Per diem")).toContainText("$80.00 per day (default)");
  await press(page, "Edit per diem");
  await inSheet(page).getByLabel("Full day, $").fill("70");
  await press(page, "Save changes");
  await expect(card(page, "Per diem")).toContainText("$70.00 per day");
  const theirs = await meanwhile("GET", `drivers/${driver.id}/per-diem`);
  expect(theirs.own).toMatchObject({ method: null, dailyAmount: 70 });
  expect(theirs.effective).toMatchObject({ method: "per_day", leavingShare: 50 });
});

test("the company's terms are sent whole, and nothing of a first day nobody chose", async ({ page }) => {
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  let sent: Record<string, unknown> = {};
  // Kept from the server: it would pay every other test's drivers per diem.
  await page.route(/\/v1\/settings\/per-diem$/, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    sent = route.request().postDataJSON();
    const terms = await meanwhile("GET", "settings/per-diem");
    return route.fulfill({ json: terms });
  });
  await card(page, "Company per diem").getByRole("button", { name: "Edit" }).click();
  await inSheet(page).getByRole("combobox", { name: "Paid" }).selectOption({ label: "Per mile" });
  await inSheet(page).getByLabel("Per mile, loaded or empty, $").fill("0.105");
  await press(page, "Save changes");
  await expect(page.getByRole("status").filter({ hasText: "Per diem saved." })).toBeFocused();
  expect(sent).toEqual({
    method: "per_mile",
    dailyAmount: null,
    amountPerMile: 0.105,
    homeMiles: null,
    leavingShare: 75,
    returningShare: 75,
  });

  await card(page, "Company per diem").getByRole("button", { name: "Edit" }).click();
  const sheet = inSheet(page);
  await expect(sheet.getByLabel("Trip pay")).toHaveCount(0);
  await sheet.getByRole("combobox", { name: "Paid", exact: true }).selectOption({ label: "Per day" });
  await sheet.getByLabel("Full day, $").fill("80");
  await sheet.getByLabel("Trip pay").selectOption({ label: "Same total, part per diem" });
  await expect(sheet).toContainText("The IRS can treat all of this per diem as wages");
  await sheet.getByLabel("Paid to").selectOption({ label: "Only drivers who join" });
  sent = {};
  await press(page, "Save changes");
  // Nothing goes out until the risk is accepted.
  await expect(sheet).toBeVisible();
  expect(sent).toEqual({});
  await sheet.getByLabel("The company accepts this tax risk").check();
  await press(page, "Save changes");
  await expect(sheet).toHaveCount(0);
  expect(sent).toMatchObject({ funding: "from_total", acceptTaxRisk: true, driversChoose: true });

  await card(page, "Company per diem").getByRole("button", { name: "Edit" }).click();
  await sheet.getByRole("combobox", { name: "Paid", exact: true }).selectOption({ label: "Per day" });
  await sheet.getByLabel("Full day, $").fill("80");
  await sheet.getByLabel("Trip pay").selectOption({ label: "Same total, part per diem" });
  await sheet.getByLabel("The company accepts this tax risk").check();
  await sheet.getByLabel("Trip pay").selectOption({ label: "Lower rates, per diem on top" });
  await sheet.getByLabel("Trips pay, % of rates").fill("80");
  await expect(sheet).toContainText("$0.60 a mile becomes $0.48");
  await press(page, "Save changes");
  await expect(sheet).toHaveCount(0);
  expect(sent).toMatchObject({ funding: "lower_rate", wagePercent: 80 });
  expect(sent).not.toHaveProperty("acceptTaxRisk");
  expect(sent).not.toHaveProperty("driversChoose");
});

test("a server that pays per diem only on top of pay offers no other way", async ({ page }) => {
  await page.route(/\/v1\/settings\/per-diem$/, async (route) => {
    const answer = await route.fetch();
    const { own, effective } = await answer.json();
    for (const terms of [own, effective])
      for (const name of ["funding", "wagePercent", "driversChoose", "joined"]) delete terms[name];
    return route.fulfill({ response: answer, json: { own, effective: { ...effective, method: "per_day" } } });
  });
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  await expect(card(page, "Company per diem")).toContainText("Per day, no amount set");
  await expect(card(page, "Company per diem")).not.toContainText("Trip pay");
  await card(page, "Company per diem").getByRole("button", { name: "Edit" }).click();
  await inSheet(page).getByRole("combobox", { name: "Paid" }).selectOption({ label: "Per day" });
  await expect(inSheet(page).getByLabel("Home radius, miles")).toBeVisible();
  await expect(inSheet(page).getByLabel(/^(Trip pay|Paid to)$/)).toHaveCount(0);
});

test("a driver joins per diem where drivers choose, and leaves it again", async ({ page }) => {
  const { id: facilityId } = await home();
  const base = await terminal({ facilityId });
  await meanwhile("PUT", `terminals/${base.id}/per-diem`, {
    method: "per_day",
    dailyAmount: 80,
    driversChoose: true,
  });
  const driver = await meanwhile("POST", "drivers", {
    name: `Kim ${base.name}`,
    terminalId: base.id,
    classification: "company",
  });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  const theirs = card(page, "Per diem");
  await expect(theirs).toContainText("Not joined");
  await press(page, "Edit per diem");
  await expect(inSheet(page).getByLabel("Full day, $")).toHaveCount(0);
  await inSheet(page).getByLabel("Joined per diem").check();
  await expect(inSheet(page).getByLabel("Full day, $")).toBeVisible();
  await press(page, "Save changes");
  await expect(theirs).toContainText("$80.00 per day (default)");
  expect((await meanwhile("GET", `drivers/${driver.id}/per-diem`)).effective).toMatchObject({
    method: "per_day",
    startsOn: day(0),
  });
  await press(page, "Edit per diem");
  // What was typed before leaving isn't saved unseen.
  await inSheet(page)
    .getByRole("combobox", { name: "Paid", exact: true })
    .selectOption({ label: "Per mile" });
  await inSheet(page).getByLabel("Joined per diem").uncheck();
  await expect(inSheet(page)).toContainText("Per diem not on an approved statement won't be paid.");
  await press(page, "Save changes");
  await expect(theirs).toContainText("Not joined");
  expect((await meanwhile("GET", `drivers/${driver.id}/per-diem`)).own).toMatchObject({
    joined: false,
    method: null,
  });
});

/** A driver back from three nights out on a trip sent under these terms, every day away confirmed. */
async function sentUnder(perDiem: object) {
  const { id: facilityId } = await home();
  const made = await drove(BY_THE_MILE, {
    nights: 3,
    terminal: { facilityId },
    perDiem: { method: "per_day", dailyAmount: 40, startsOn: day(-9), ...perDiem },
  });
  const draft = await meanwhile("POST", "settlements", { driverId: made.driver.id });
  const waiting: string[] = draft.perDiem.daysToReview;
  await meanwhile("POST", `drivers/${made.driver.id}/days-away/corrections`, {
    from: waiting[0],
    to: waiting.at(-1),
    counts: "as_found",
  });
  return meanwhile("GET", `settlements/${draft.id}`);
}

test("per diem out of a fixed total comes off the trips' pay and is added back", async ({ page }) => {
  const draft = await sentUnder({ funding: "from_total", acceptTaxRisk: true });
  const { fromPay } = draft.perDiem;
  expect(fromPay).toBeGreaterThan(0);
  expect(draft.netPay).toBe(271.8);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "Needs approval");
  const trips = card(page, "Trips");
  await expect(trips).toContainText("Less per diem");
  await expect(trips).toContainText(`-$${fromPay.toFixed(2)}`);
  await expect(trips).toContainText(`Taxable trip pay$${(271.8 - fromPay).toFixed(2)}`);
  await expect(card(page, "Additions")).toContainText(`$${fromPay.toFixed(2)}`);
  await expect(card(page, "Deductions")).toHaveCount(0);
  await expect(button(page, /^Hold for next statement.*er diem/)).toHaveCount(1);
  const sent = page.waitForRequest(/\/approve$/);
  await press(page, "Approve");
  await press(page, "Approve");
  expect((await sent).postDataJSON()).toMatchObject({ perDiemTaxFree: fromPay });
  await heading(page, "Pay date today");
  await expect(trips).toContainText("Taxable trip pay");
});

test("a trip sent at a lower rate says what part of the rate it pays", async ({ page }) => {
  const draft = await sentUnder({ funding: "lower_rate", wagePercent: 80 });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "Needs approval");
  await expect(card(page, "Trips")).toContainText("453 loaded miles at $0.60 × 80%$217.44");
  await expect(card(page, "Additions")).toContainText("Per diem, ");
});

test("unclear days away hold a statement up until they are confirmed or corrected", async ({ page }) => {
  const { driver } = await away();
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  const waiting: string[] = draft.perDiem.daysToReview;
  expect(waiting.length).toBeGreaterThan(2);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await heading(page, `${waiting.length} days away to review`);
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);
  const review = card(page, /^Days away to review/);
  await expect(review.getByRole("listitem")).toHaveCount(waiting.length);

  await review
    .getByRole("listitem")
    .last()
    .getByRole("button", { name: /^Correct/ })
    .click();
  await inSheet(page).getByLabel("Counts as").selectOption({ label: "Not away" });
  await inSheet(page).getByLabel("Reason").fill("Flew home");
  await press(page, "Save");
  await heading(page, `${waiting.length - 1} days away to review`);
  await press(page, "Confirm all");
  await heading(page, "Needs approval");
  await expect(review).toHaveCount(0);

  const { perDiem } = await meanwhile("GET", `settlements/${draft.id}`);
  const paid = card(page, "Additions");
  await expect(paid).toContainText("Per diem, ");
  await expect(paid).toContainText("Tax-free.");
  await paid.getByText("Days", { exact: true }).click();
  await expect(paid).toContainText("day out at 50%");
  await expect(card(page, "Total")).toContainText(`Tax-free per diem$${perDiem.taxFree.toFixed(2)}`);
  await press(page, "Approve");
  await press(page, "Approve");
  await heading(page, "Pay date today");

  await page.goto(`/driver-pay/drivers/${driver.id}`);
  const days = card(page, "Days away");
  await days.locator("summary").first().click();
  await expect(days).toContainText("Corrected: Flew home");
  await expect(days.getByRole("link", { name: /^Statement/ }).first()).toBeVisible();
  const file = page.waitForEvent("download");
  await press(page, /^Download \d{4} PDF/);
  expect((await file).suggestedFilename()).toMatch(/days-away-\d{4}\.pdf$/);
});

test("per diem by the mile over the IRS limit shows its taxable part apart", async ({ page }) => {
  const { driver, trip } = await away({ method: "per_mile", amountPerMile: 2 });
  const { perDiem } = await meanwhile("POST", "settlements", { driverId: driver.id });
  await meanwhile("POST", `drivers/${driver.id}/days-away/corrections`, {
    from: perDiem.daysToReview[0],
    to: perDiem.daysToReview.at(-1),
    counts: "as_found",
  });
  const { items } = await meanwhile("GET", `settlements?driverId=${driver.id}`);
  await signIn(page, await someone("billing"), `/driver-pay/statements/${items[0].id}`);
  await heading(page, "Needs approval");
  const paid = card(page, "Additions");
  await expect(paid.getByRole("listitem").filter({ hasText: "taxable" })).toHaveCount(1);
  await paid.getByText("Trips and days").click();
  await expect(paid).toContainText(`${trip.tripNumber}453 mi`);
});

test("a server from before per diem shows none of it", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  const failed: string[] = [];
  page.on("pageerror", (e) => failed.push(String(e)));
  await page.route(/\/v1\/.*(per-diem|days-away)/, (route) =>
    route.fulfill({ status: 404, json: { type: "not-found", title: "Not Found", status: 404 } }),
  );
  await page.route(new RegExp(`/v1/settlements/${draft.id}$`), async (route) => {
    const answer = await route.fetch();
    const { perDiem: _, ...old } = await answer.json();
    return route.fulfill({ response: answer, json: old });
  });
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  await expect(card(page, "Company pay schedule")).toBeVisible();
  await expect(page.getByText(/per diem/i)).toHaveCount(0);
  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Rates")).toBeVisible();
  await expect(page.getByText(/per diem|days away/i)).toHaveCount(0);
  await page.goto(`/driver-pay/statements/${draft.id}`);
  await heading(page, "Needs approval");
  await expect(button(page, "Approve")).toBeVisible();
  expect(failed).toEqual([]);
});

test("an owner-operator is paid none, and their days are still looked at and counted from home", async ({
  page,
}) => {
  const { driver, tag } = await away(undefined, { classification: "owner_operator" });
  const place = await meanwhile("POST", "facilities", {
    name: `Own house ${tag}`,
    address: { line1: "9 Home Road", city: "Pueblo", state: "CO" },
    timezone: "Etc/UTC",
    lat: 38.25,
    lng: -104.61,
  });
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  const { earnings, deductions, netPay, carriedOut } = draft;
  await meanwhile("POST", `settlements/${draft.id}/approve`, { earnings, deductions, netPay, carriedOut });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Per diem")).toContainText("Not paid: only company drivers get per diem.");
  await press(page, "Edit home location");
  await inSheet(page).getByLabel("Keeps truck at, if not at the terminal").fill(place.name);
  await inSheet(page).getByRole("option", { name: place.name }).click();
  await press(page, "Save changes");
  await expect(card(page, "Per diem")).toContainText(place.name);
  expect((await meanwhile("GET", `drivers/${driver.id}/per-diem`)).own).toMatchObject({
    method: null,
    homeFacilityId: place.id,
  });
  const days = card(page, "Days away");
  await expect(days).toContainText("to review");
  await press(page, "Confirm all");
  await expect(page.getByRole("status").filter({ hasText: "away confirmed." })).toBeVisible();
  await expect(days).not.toContainText("to review");
});

test("a driver sees their own days away, and can't change them", async ({ page }) => {
  const { driver } = await away();
  await meanwhile("POST", "settlements", { driverId: driver.id });
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  await signIn(page, username, "/driver-pay");
  await heading(page, "Your pay");
  await expect(card(page, "Days away")).toContainText("Day out");
  await expect(card(page, "Days away").getByRole("button", { name: /Confirm|Correct/ })).toHaveCount(0);
  await expect(button(page, /^View \d{4} PDF/)).toBeVisible();
  // The server looks back 35 days, so most of last year says nothing.
  const year = Number(day(0).slice(0, 4)) - 1;
  await card(page, "Days away").getByLabel("Days away in").selectOption(String(year));
  await expect(card(page, "Days away")).toContainText(
    new RegExp(`Days may be missing: \\w+, Jan 1 ${year} to`),
  );
});

test("a statement says that there is no home to count days from, and which trip has no miles", async ({
  page,
}) => {
  const homeless = await drove(BY_THE_MILE);
  await meanwhile("PUT", `terminals/${homeless.terminalId}/per-diem`, { method: "per_day", dailyAmount: 80 });
  const first = await meanwhile("POST", "settlements", { driverId: homeless.driver.id });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${first.id}`);
  await heading(page, "Per diem: no home location");
  await expect(page.getByText("no home location on the map")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve" })).toHaveCount(0);

  const { driver, trip } = await away({ method: "per_mile", amountPerMile: 0.1 }, {}, FLAT, {
    deadheadMiles: null,
  });
  const { id } = await meanwhile("POST", "settlements", { driverId: driver.id });
  await page.goto(`/driver-pay/statements/${id}`);
  await expect(page.getByText("miles missing on")).toContainText(trip.tripNumber);
});
