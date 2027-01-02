import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { BY_THE_MILE, drove, terminal } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const press = (page: Page, name: string | RegExp) => button(page, name).click();
const inSheet = (page: Page) => page.getByRole("dialog");
const pick = (page: Page, name: string) => page.getByRole("combobox", { name, exact: true });
const said = (page: Page, hasText: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText })).toBeFocused();
/** What the page reads again once the server tells of a change. */
const LIVE = { timeout: 15_000 };
const monthStart = (on: string) => `${on.slice(0, 7)}-01`;

/** A program for these drivers alone, so that no other test's is in it. */
const program = (driverIds: string[], more: object) =>
  meanwhile("POST", "bonus-programs", {
    name: `Bonus ${crypto.randomUUID().slice(0, 6)}`,
    category: "sign_on",
    period: "event",
    startsOn: day(-60),
    ...more,
    rules: { who: { classifications: null, driverIds }, ...(more as { rules?: object }).rules },
  });
/** Two drivers, each with a sign-on bonus of $500 that came due 15 days ago. */
async function due() {
  const { id: terminalId } = await terminal({
    paySchedule: { frequency: "weekly", anchor: day(-7), payDayOffsetDays: 1 },
  });
  const driver = { hiredOn: day(-45), terminalId };
  const [one, two] = await Promise.all([equipment({ driver }), equipment({ driver })]);
  const made = await program([one.driver.id, two.driver.id], {
    rules: { event: { on: "hired", installments: [{ days: 30, amount: 500 }] } },
  });
  return { one: one.driver, two: two.driver, made };
}
/** The review list is the whole company's: only what this test made is shown. */
const only = (page: Page, programId: string) =>
  page.route(/\/v1\/bonus-awards\/review/, async (route) => {
    const answer = await route.fetch();
    const json = await answer.json();
    const items = json.items.filter((one: { programId: string }) => one.programId === programId);
    return route.fulfill({ response: answer, json: { items, total: items.length } });
  });

test("a program is set up, tried on past months, and changed", async ({ page }) => {
  const { driver, tag } = await drove(BY_THE_MILE);
  await signIn(page, await someone("owner"), "/driver-pay/bonuses");
  await page.getByRole("link", { name: "Add program" }).click();
  await heading(page, "New bonus program");
  await page.getByLabel("Name", { exact: true }).fill(`Safe miles ${tag}`);
  await pick(page, "Period").selectOption({ label: "Monthly" });
  await pick(page, "Base").selectOption("per_mile");
  await page.getByLabel(/^Rate/).fill("0.02");
  await press(page, "Add extra");
  await page.getByLabel(/^Goal/).last().fill("100");
  await page.getByLabel(/^Rate/).last().fill("25");
  await pick(page, "Paid as").selectOption("amount");
  await pick(page, "Chosen by name").selectOption({ label: "Yes, only some" });
  await page.getByLabel("Search drivers").fill(tag);
  await page.getByLabel(driver.name).check();
  const trying = page.waitForRequest((r) => r.url().endsWith("/bonus-programs/preview"));
  await press(page, "Try");
  expect((await trying).postDataJSON().rules).toMatchObject({
    who: { driverIds: [driver.id] },
    base: { basis: "per_mile", rate: 0.02 },
  });
  await expect(page.getByText("The rules have changed since.")).toHaveCount(0);
  await expect(card(page, /^Try it on/).getByRole("status")).toContainText(driver.name);
  const sending = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/v1/bonus-programs"));
  await press(page, "Add program");
  expect((await sending).postDataJSON()).toMatchObject({
    name: `Safe miles ${tag}`,
    period: "month",
    rules: {
      who: { driverIds: [driver.id] },
      musts: [{ measure: "preventable_accidents", goal: 0 }],
      base: { basis: "per_mile", rate: 0.02 },
      extras: [{ basis: "amount", steps: [{ goal: 100, rate: 25 }] }],
    },
  });
  await expect(page.getByText("Page not found")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "added." })).toBeVisible();
  await heading(page, `Safe miles ${tag}`);
  await expect(card(page, "Rules")).toContainText(driver.name);

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Name", { exact: true }).fill(`Safer miles ${tag}`);
  const changing = page.waitForRequest((r) => r.method() === "PATCH");
  await press(page, "Save changes");
  expect((await changing).postDataJSON()).toEqual({ name: `Safer miles ${tag}` });
  await heading(page, `Safer miles ${tag}`);
});

test("a bonus each pay period looks back over the safety record", async ({ page }) => {
  const { driver, tag } = await drove(BY_THE_MILE);
  const name = `Weekly safety ${tag}`;
  await signIn(page, await someone("owner"), "/driver-pay/bonuses/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await pick(page, "Period").selectOption({ label: "Each pay period" });
  await page.getByLabel("From", { exact: true }).fill(day(-21));
  await page.getByLabel("Look back, days").fill("90");
  // The same record can be asked again over other days, not over the same.
  await press(page, "Add requirement");
  await pick(page, "Measure").last().selectOption("preventable_accidents");
  await page.getByLabel("Look back, days").last().fill("90");
  await page.getByLabel(/^Goal/).last().fill("1");
  await expect(page.getByText(/required twice over the same days/)).toBeVisible();
  await page.getByLabel("Look back, days").last().fill("365");
  await expect(page.getByText(/required twice/)).toHaveCount(0);
  await expect(pick(page, "Measure").last().getByRole("option", { name: "Fuel economy" })).toHaveCount(0);
  await pick(page, "Base").selectOption("per_mile");
  await page.getByLabel(/^Rate/).fill("0.05");
  await pick(page, "Chosen by name").selectOption({ label: "Yes, only some" });
  await page.getByLabel("Search drivers").fill(tag);
  await page.getByLabel(driver.name).check();
  await press(page, "Try");
  await expect(card(page, /^Try it on/).getByRole("status")).toContainText("$22.65");
  const sending = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/v1/bonus-programs"));
  await press(page, "Add program");
  const musts = [
    { measure: "preventable_accidents", goal: 0, days: 90 },
    { measure: "preventable_accidents", goal: 1, days: 365 },
  ];
  expect((await sending).postDataJSON()).toMatchObject({
    period: "pay_period",
    startsOn: day(-21),
    rules: { musts },
  });
  await heading(page, name);
  await expect(card(page, "Rules")).toContainText("No preventable accidents in 90 days");
  // Today's period began today; the trip was in the one before.
  await expect(card(page, "So far")).toContainText(driver.name);
  await expect(button(page, "Next pay period")).toBeDisabled();
  await press(page, "Previous pay period");
  await expect(card(page, "Results")).toContainText("$22.65");

  // Changing something else keeps how far back it looks.
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel(/^Rate/).fill("0.06");
  const changing = page.waitForRequest((r) => r.method() === "PATCH");
  await press(page, "Save changes");
  expect((await changing).postDataJSON().rules.musts).toEqual(musts);
  await heading(page, name);

  await meanwhile("POST", "safety-records", {
    driverId: driver.id,
    occurredOn: day(-30),
    kind: "accident",
    finding: "preventable",
  });
  await press(page, "Previous pay period");
  await expect(card(page, "Results")).toContainText(
    /No preventable accidents in 90 days: Missed, clear/,
    LIVE,
  );
  await expect(card(page, "Results")).toContainText("$0.00");
});

test("changing a pay schedule reminds of open pay period bonuses", async ({ page }) => {
  await page.route(/\/v1\/bonus-programs$/, async (route) => {
    const answer = await route.fetch();
    const json = await answer.json();
    const [one] = json.items;
    json.items = [{ ...one, period: "pay_period", status: "running" }];
    return route.fulfill({ response: answer, json });
  });
  await program([(await equipment()).driver.id], {
    rules: { event: { on: "anniversary", amount: 100 } },
  });
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await page
    .getByRole("button", { name: /schedule/i })
    .first()
    .click();
  const words = inSheet(page).getByText(/Approve pay period bonuses first/);
  await expect(inSheet(page)).toBeVisible();
  await expect(words).toHaveCount(0);
  await inSheet(page).getByLabel("Frequency").selectOption("monthly");
  await expect(words).toBeVisible();
});

test("a goal that pays no more than an easier one can't be saved", async ({ page }) => {
  await signIn(page, await someone("owner"), "/driver-pay/bonuses/new");
  await press(page, "Add extra");
  await press(page, "Add step");
  for (const [i, [goal, rate]] of (
    [
      ["90", "10"],
      ["95", "10"],
    ] as const
  ).entries()) {
    const extra = page.getByRole("group", { name: /^Extra/ });
    await extra.getByLabel(/^Goal/).nth(i).fill(goal);
    await extra.getByLabel(/^Rate/).nth(i).fill(rate);
  }
  await expect(page.getByText(/a harder goal has to pay more/)).toBeVisible();
  await expect(button(page, "Add program")).toBeDisabled();
});

test("bonuses are approved together, one declined, and undone", async ({ page }) => {
  const { one, two, made } = await due();
  await only(page, made.id);
  await signIn(page, await someone("owner"), "/driver-pay/bonuses");
  const list = card(page, /to review$/);
  await expect(card(page, "2 bonuses to review")).toBeVisible();
  const row = (name: string) => list.getByRole("listitem").filter({ hasText: name });
  await expect(row(one.name)).toContainText("$500.00");
  await row(one.name)
    .getByRole("button", { name: /^Decline/ })
    .click();
  await inSheet(page).getByLabel("Reason, shown to the driver").fill("Paid by hand");
  await press(page, "Decline");
  await said(page, `${one.name}: declined.`);
  await expect(row(one.name)).toHaveCount(0, LIVE);
  await press(page, "Approve chosen (1)");
  await expect(inSheet(page)).toContainText("Approve 1 bonus, $500.00?");
  await press(page, "Approve");
  await said(page, "1 bonus approved.");
  await expect(card(page, "No bonuses to review")).toBeVisible(LIVE);

  await page.goto(`/driver-pay/drivers/${two.id}`);
  const bonuses = card(page, "Bonuses");
  await bonuses.getByText("Decided (1)").click();
  await expect(bonuses).toContainText("approved");
  await bonuses.getByRole("button", { name: /^Undo/ }).click();
  await inSheet(page).getByLabel("Reason, shown to the driver").fill("Too early");
  await press(page, "Undo");
  await expect(bonuses).toContainText("in review", LIVE);
  await expect(bonuses.getByText(/^Decided/)).toHaveCount(0);
});

test("another amount is approved with a reason, and shows on the statement", async ({ page }) => {
  const { one, made } = await due();
  await only(page, made.id);
  await signIn(page, await someone("owner"), "/driver-pay/bonuses");
  const row = card(page, /to review$/)
    .getByRole("listitem")
    .filter({ hasText: one.name });
  await row.getByRole("button", { name: /^Edit amount/ }).click();
  await expect(inSheet(page).getByLabel("Reason, shown to the driver")).toHaveCount(0);
  await inSheet(page).getByLabel("Amount, $").fill("450");
  await inSheet(page).getByLabel("Reason, shown to the driver").fill("Agreed at hiring");
  await press(page, "Approve");
  await said(page, "$450.00 approved.");
  const draft = await meanwhile("POST", "settlements", { driverId: one.id });
  await page.goto(`/driver-pay/statements/${draft.id}`);
  const line = page.getByRole("listitem").filter({ hasText: made.name });
  await expect(line).toContainText("$450.00");
  await line.getByText("Details").click();
  await expect(line).toContainText("$500.00");
  await expect(line).toContainText("Agreed at hiring");
});

test("an ended program opens on its last period, and folded limits say what is wrong", async ({ page }) => {
  const { driver } = await equipment({ driver: { hiredOn: day(-300) } });
  const start = `${day(-100).slice(0, 7)}-01`;
  const made = await program([driver.id], {
    period: "month",
    startsOn: start,
    endsOn: new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0))
      .toISOString()
      .slice(0, 10),
    rules: { base: { basis: "amount", rate: 100 } },
  });
  await signIn(page, await someone("owner"), `/driver-pay/bonuses/${made.id}`);
  await expect(card(page, "Results")).toContainText(driver.name);

  await page.goto("/driver-pay/bonuses/new");
  await page.getByLabel("Name", { exact: true }).fill("Limits");
  await page.getByLabel(/^Rate/).fill("5");
  await page.getByText("Limits", { exact: true }).click();
  const grace = page.getByLabel("Grace period, minutes");
  await grace.fill("2000");
  await page.getByText("Limits", { exact: true }).click();
  await expect(grace).toBeHidden();
  await press(page, "Add program");
  await expect(grace).toBeFocused();
});

test("late paperwork is excused and counted again, and the program deleted", async ({ page }) => {
  const { driver, trip } = await drove(BY_THE_MILE);
  const made = await program([driver.id], {
    category: "performance",
    period: "month",
    startsOn: monthStart(day(-2)),
    rules: {
      musts: [{ measure: "paperwork_percent", goal: 90 }],
      base: { basis: "amount", rate: 100 },
    },
  });
  await signIn(page, await someone("owner"), `/driver-pay/bonuses/${made.id}?on=${monthStart(day(-2))}`);
  const results = card(page, /^(Results|So far)$/);
  await expect(results.locator(".amount").first()).toHaveText("$0.00");
  await results.getByText("Details").click();
  await expect(results).toContainText(/Not yet|Missed/);
  await expect(results).toContainText(trip.tripNumber);
  await results.getByRole("button", { name: /^Excuse/ }).click();
  await inSheet(page).getByLabel("Reason, shown to the driver").fill("Shipper kept it");
  await press(page, "Excuse");
  await said(page, "Excused.");
  await expect(results.locator(".amount").first()).toHaveText("$100.00", LIVE);
  await expect(results).toContainText("Excused: Shipper kept it");
  await results.getByRole("button", { name: /^Count again/ }).click();
  await press(page, "Count again");
  await said(page, "Counted again.");
  await expect(results.locator(".amount").first()).toHaveText("$0.00", LIVE);

  await press(page, "Delete");
  await inSheet(page).getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("status").filter({ hasText: "deleted." })).toBeVisible();
  await expect(page).toHaveURL(/\/driver-pay\/bonuses$/);
  await expect(page.getByRole("link", { name: made.name })).toHaveCount(0, LIVE);
});

test("a driver sees their own bonuses, and nobody decides anything there", async ({ page }) => {
  const { one, made } = await due();
  await signIn(
    page,
    await someone("driver", (principalId) => meanwhile("PATCH", `drivers/${one.id}`, { principalId })),
    "/driver-pay",
  );
  await heading(page, "Your pay");
  const bonuses = card(page, "Bonuses");
  await expect(bonuses).toContainText(made.name);
  await expect(bonuses).toContainText("in review");
  await expect(bonuses.getByRole("button")).toHaveCount(0);
  // Where a notice of a bonus leads.
  await page.goto(`/driver-pay/drivers/${one.id}`);
  await heading(page, "Your pay");
});

test("an accident is recorded, judged and voided", async ({ page }) => {
  const { driver } = await equipment();
  await signIn(page, await someone("owner"), "/compliance/safety");
  await press(page, "Add record");
  await pick(page, "Driver").last().selectOption(driver.id);
  await inSheet(page).getByLabel("Report number").fill("AC-1");
  await press(page, "Add");
  await said(page, "Accident added.");
  const row = page.getByRole("row").filter({ hasText: driver.name });
  await expect(row).toContainText("Undecided", LIVE);
  await row.getByRole("button", { name: /^Edit/ }).click();
  await inSheet(page).getByRole("combobox", { name: "Finding" }).selectOption({ label: "Not preventable" });
  const changing = page.waitForRequest((r) => r.method() === "PATCH");
  await press(page, "Save");
  expect((await changing).postDataJSON()).toEqual({ finding: "not_preventable" });
  await expect(row).toContainText("Not preventable", LIVE);
  await row.getByRole("button", { name: /^Void/ }).click();
  await inSheet(page).getByLabel("Reason").fill("Wrong driver");
  await press(page, "Void");
  await said(page, "Record voided.");
});

test("a month's scores are typed in, and only what changed is sent", async ({ page }) => {
  const { driver } = await equipment();
  await signIn(page, await someone("owner"), "/compliance/scores");
  const box = page.getByLabel(new RegExp(`mpg, ${driver.name}|Fuel.*, ${driver.name}`, "i"));
  await box.fill("7.2");
  const sending = page.waitForRequest((r) => r.method() === "PUT");
  await press(page, "Save");
  expect((await sending).postDataJSON().items).toEqual([
    { driverId: driver.id, measure: "fuel_mpg", value: 7.2 },
  ]);
  await said(page, "Scores saved.");
  await expect(box).toHaveValue("7.2", LIVE);

  // Typed during a save, or against somebody else's: neither is lost or undone unseen.
  const idle = page.getByLabel(`Idling, ${driver.name}`);
  await page.route(/\/v1\/driver-measures$/, async (route) => {
    if (route.request().method() === "PUT") await idle.fill("12");
    await route.continue();
  });
  await box.fill("7.4");
  await press(page, "Save");
  await said(page, "Scores saved.");
  await expect(idle).toHaveValue("12");
  await expect(button(page, "Save")).toBeEnabled();
  await meanwhile("PUT", "driver-measures", {
    month: day(-Number(day(0).slice(8))).slice(0, 7),
    items: [{ driverId: driver.id, measure: "idle_percent", value: 9 }],
  });
  await expect(page.getByText(`${driver.name}, idling is now 9`)).toBeVisible(LIVE);
});

test("who referred a driver is set on the driver's page", async ({ page }) => {
  const [{ driver }, { driver: by }] = await Promise.all([equipment(), equipment()]);
  await signIn(page, await someone("owner"), `/fleet/drivers/${driver.id}`);
  await press(page, "Edit referral");
  await inSheet(page).getByRole("combobox", { name: "Referred by" }).fill(by.name);
  await page.getByRole("option", { name: by.name }).click();
  await press(page, "Save");
  await said(page, "Referral saved.");
  await expect(card(page, "Details")).toContainText(by.name, LIVE);
});

test("a server from before bonuses shows none of it", async ({ page }) => {
  const { driver } = await equipment();
  await page.route(
    /\/v1\/(bonus-|safety-records|driver-measures|drivers\/[\w-]+\/(bonuses|referral))/,
    (route) => route.fulfill({ status: 404, json: { type: "not-found", title: "Not Found", status: 404 } }),
  );
  await signIn(page, await someone("owner"), "/driver-pay");
  const views = page.getByRole("navigation", { name: "Views" });
  await expect(views.getByRole("link", { name: "Rates" })).toBeVisible();
  await expect(views.getByRole("link", { name: "Bonuses" })).toHaveCount(0);
  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Per diem")).toBeVisible();
  await expect(page.getByText(/bonus/i)).toHaveCount(0);
  await page.goto("/compliance");
  await expect(views.getByRole("link", { name: "All records" })).toBeVisible();
  await expect(views.getByRole("link", { name: "Safety" })).toHaveCount(0);
  await page.goto(`/fleet/drivers/${driver.id}`);
  await expect(card(page, "Details")).toBeVisible();
  await expect(page.getByText("Referred by")).toHaveCount(0);
});
