import { expect, type Page, test } from "@playwright/test";
import { day } from "./fleet.js";
import { BY_THE_MILE, drove, terminal } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const inSheet = (page: Page) => page.getByRole("dialog");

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
async function away(terms: object = { method: "per_day", dailyAmount: 80, leavingShare: 50 }) {
  const { id: facilityId } = await home();
  const made = await drove(BY_THE_MILE, { nights: 3, terminal: { facilityId } });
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
  await inSheet(page).getByLabel("Day out").selectOption({ label: "Half a day" });
  await inSheet(page).getByLabel("Day home").selectOption({ label: "Half a day" });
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
  let sent: unknown;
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
  await expect(paid).toContainText("Tax-free. IRS limit $");
  await paid.getByText("Days", { exact: true }).click();
  await expect(paid).toContainText("day out at 50%");
  await expect(card(page, "Total")).toContainText(`Tax-free per diem in it$${perDiem.taxFree.toFixed(2)}`);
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
