import { expect, type Page, test } from "@playwright/test";
import { day } from "./fleet.js";
import { BY_THE_MILE, drove } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const inSheet = (page: Page) => page.getByRole("dialog");
/** A driver paid $271.80 for one day's trip, and guaranteed some more. */
async function guaranteed(terms: object, driver: object = {}) {
  const made = await drove(BY_THE_MILE, { driver });
  await meanwhile("PUT", `drivers/${made.driver.id}/minimum-pay`, { startsOn: day(-10), ...terms });
  return { ...made, draft: await meanwhile("POST", "settlements", { driverId: made.driver.id }) };
}

test("the company's minimum is set, changed and taken away", async ({ page }) => {
  // Kept from the server: it would pay every other test's drivers a minimum.
  let own: Record<string, unknown> | null = null;
  const sent: unknown[] = [];
  await page.route(/\/v1\/settings\/minimum-pay$/, async (route) => {
    const method = route.request().method();
    if (method !== "GET") {
      const body = method === "PUT" ? route.request().postDataJSON() : null;
      sent.push(body ?? method);
      own = body && { amount: null, miles: null, ratePerMile: null, startsOn: day(0), ...body };
    }
    return route.fulfill({ json: { own, effective: own && { ...own, from: "company" } } });
  });
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  const company = card(page, "Company minimum pay");
  await expect(company).toContainText("Company minimum payNone");
  await company.getByRole("button", { name: /^Edit/ }).click();
  await inSheet(page)
    .getByRole("combobox", { name: "Minimum", exact: true })
    .selectOption({ label: "Dollars" });
  await inSheet(page).getByLabel("At least, $").fill("1200");
  await inSheet(page).getByText("More", { exact: true }).click();
  await inSheet(page).getByLabel("Days missed").selectOption({ label: "No minimum that period" });
  await inSheet(page).getByLabel("Bonuses count").check();
  await press(page, "Save changes");
  await expect(page.getByRole("status").filter({ hasText: "Minimum pay saved." })).toBeFocused();
  await expect(company).toContainText("$1,200.00 per week");
  await expect(company).toContainText("other pay, bonuses");
  expect(sent[0]).toEqual({
    basis: "pay",
    amount: 1200,
    per: "week",
    daysPerWeek: 5,
    whenMissed: "lose",
    countsEmptyMiles: true,
    countsStopPay: true,
    countsOtherPay: true,
    countsBonuses: true,
    creditsLaterTrips: true,
  });

  await company.getByRole("button", { name: /^Edit/ }).click();
  await inSheet(page)
    .getByRole("combobox", { name: "Minimum", exact: true })
    .selectOption({ label: "Miles" });
  await inSheet(page).getByLabel("At least, miles").fill("2500");
  await press(page, "Save changes");
  await expect(company).toContainText("2,500 mi per week");
  await expect(company).toContainText("Per missing mileDriver's loaded rate");
  expect(sent[1]).toMatchObject({ basis: "miles", miles: 2500, ratePerMile: null, whenMissed: "lose" });

  await company.getByRole("button", { name: /^Edit/ }).click();
  await inSheet(page).getByRole("combobox", { name: "Minimum", exact: true }).selectOption({ label: "None" });
  await press(page, "Save changes");
  await expect(company).toContainText("Company minimum payNone");
  expect(sent[2]).toMatchObject({ basis: "none", whenMissed: "lose", countsBonuses: true });
});

test("a driver has a minimum of their own, none, or the default", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE, { driver: { classification: "company" } });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/drivers/${driver.id}`);
  const theirs = card(page, "Minimum pay");
  const own = async () => (await meanwhile("GET", `drivers/${driver.id}/minimum-pay`)).own;
  await expect(theirs).toContainText("None (default)");
  await press(page, "Edit minimum pay");
  await inSheet(page)
    .getByRole("combobox", { name: "Minimum", exact: true })
    .selectOption({ label: "Miles" });
  await inSheet(page).getByLabel("At least, miles").fill("2000");
  await inSheet(page).getByLabel("Per missing mile, $").fill("0.55");
  await press(page, "Save changes");
  await expect(theirs).toContainText("2,000 mi per week");
  await expect(theirs).toContainText("$0.55");
  expect(await own()).toMatchObject({ basis: "miles", miles: 2000, ratePerMile: 0.55, startsOn: day(0) });

  await press(page, "Edit minimum pay");
  await inSheet(page).getByRole("combobox", { name: "Minimum", exact: true }).selectOption({ label: "None" });
  await press(page, "Save changes");
  await expect(theirs).not.toContainText("2,000 mi");
  expect(await own()).toMatchObject({ basis: "none" });

  await press(page, "Edit minimum pay");
  await inSheet(page)
    .getByRole("combobox", { name: "Minimum", exact: true })
    .selectOption({ label: "Default: none" });
  await press(page, "Save changes");
  await expect(theirs).toContainText("None (default)");
  expect(await own()).toBeNull();
});

test("a draft waits for the days missed, and they lower the minimum", async ({ page }) => {
  const { draft } = await guaranteed({ basis: "pay", amount: 1000 });
  expect(draft.minimumPay).toMatchObject({ short: 728.2, needsReview: true });
  await signIn(page, await someone("billing"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "Days missed not entered");
  await expect(button(page, "Approve")).toHaveCount(0);
  const workings = card(page, "Minimum pay");
  await expect(workings).toContainText("Minimum$1,000.00Counted$271.80Short$728.20");
  await expect(card(page, "Total")).toContainText("Pending");
  await press(page, "Set days missed");
  await inSheet(page)
    .getByLabel(/Of 5 work days/)
    .fill("2");
  await press(page, "Save");
  await heading(page, "Needs approval");
  await expect(workings).toContainText("Minimum$600.00Counted$271.80Short$328.20Days missed2 of 5");
  await expect(card(page, "Additions")).toContainText("Minimum pay top-up$328.20");
  await press(page, "Approve");
  await press(page, "Approve");
  await heading(page, "Pay date today");
  await expect(card(page, "Additions")).toContainText("$328.20");
  await expect(workings).toHaveCount(0);
});

test("missing miles without a rate hold a draft up", async ({ page }) => {
  const { driver, draft } = await guaranteed({ basis: "miles", miles: 2000 });
  expect(draft.minimumPay).toMatchObject({ rateMissing: false, ratePerMile: 0.6 });
  // The rest of the draft as it is, but for a driver nobody set a rate for.
  await page.route(new RegExp(`/v1/settlements/${draft.id}$`), async (route) => {
    const answer = await route.fetch();
    const now = await answer.json();
    return route.fulfill({
      response: answer,
      json: { ...now, minimumPay: { ...now.minimumPay, rateMissing: true, ratePerMile: null } },
    });
  });
  await signIn(page, await someone("fleet_manager"), `/driver-pay/statements/${draft.id}`);
  await heading(page, "Minimum pay: no rate for missing miles");
  const workings = card(page, "Minimum pay");
  await expect(workings).toContainText("Minimum2,000 miCounted453 miShort1,547 mi");
  await workings.getByRole("link", { name: "Set a rate per missing mile" }).click();
  await expect(page).toHaveURL(new RegExp(`/driver-pay/drivers/${driver.id}$`));
});

test("a server from before minimum pay shows none of it", async ({ page }) => {
  const { driver } = await drove(BY_THE_MILE);
  const draft = await meanwhile("POST", "settlements", { driverId: driver.id });
  await page.route(/\/v1\/.*minimum-pay/, (route) =>
    route.fulfill({ status: 404, json: { type: "not-found", title: "Not Found", status: 404 } }),
  );
  await page.route(new RegExp(`/v1/settlements/${draft.id}$`), async (route) => {
    const answer = await route.fetch();
    const { minimumPay: _, minimumPayDaysMissed: __, ...old } = await answer.json();
    return route.fulfill({ response: answer, json: old });
  });
  await signIn(page, await someone("fleet_manager"), "/driver-pay/rates");
  await expect(card(page, "Company per diem")).toBeVisible();
  await expect(page.getByText(/minimum pay/i)).toHaveCount(0);
  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Per diem")).toBeVisible();
  await expect(page.getByText(/minimum pay/i)).toHaveCount(0);
  await page.goto(`/driver-pay/statements/${draft.id}`);
  await heading(page, "Needs approval");
  await expect(page.getByText(/minimum/i)).toHaveCount(0);
});
