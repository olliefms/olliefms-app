import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { BY_THE_MILE, terminal } from "./pay.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

// A company goes over to pay plans once, for good, and its terminals then pay nobody. So this runs after all
// other tests, once for each database.
test.describe.configure({ mode: "serial" });

const press = (page: Page, name: string) => button(page, name, true).click();
const sheet = (page: Page) => page.getByRole("dialog");
const save = (page: Page) => sheet(page).getByRole("button", { name: /^Save/ }).click();
const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();

let driver: { id: string; name: string };
let yard: { id: string; name: string };
let tag: string;
test("a company switches to pay plans, and nobody's pay changes", async ({ page }) => {
  yard = await terminal({ payRates: BY_THE_MILE });
  ({ tag, driver } = await equipment({ driver: { terminalId: yard.id } }));
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await expect(card(page, yard.name)).toContainText("$0.60");
  await press(page, "Switch to pay plans");
  await expect(sheet(page).getByText("No driver's pay changes.")).toBeVisible();
  // It can't be undone, so it asks for more than a press.
  await sheet(page).getByRole("button", { name: "Switch", exact: true }).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page)
    .getByLabel(/can't be undone/)
    .check();
  await sheet(page).getByRole("button", { name: "Switch", exact: true }).click();
  await said(page, "Switched to pay plans.");
  const row = page.getByRole("row").filter({ hasText: yard.name });
  await expect(row).toContainText("Per mile, $0.60");
  await expect(card(page, yard.name)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch to pay plans" })).toHaveCount(0);
  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Pay plan")).toContainText(yard.name);
  await expect(card(page, "Rates")).toContainText("(plan's)");
});

test("a plan is made from another, changed, given drivers, and archived when nobody is on it", async ({
  page,
}) => {
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await press(page, "Add pay plan");
  await sheet(page).getByLabel("Name").fill(`Heavy haul ${tag}`);
  await sheet(page).getByLabel("Start from").selectOption({ label: yard.name });
  await sheet(page).getByRole("button", { name: "Add", exact: true }).click();
  await heading(page, `Heavy haul ${tag}`);
  await expect(card(page, "Rates")).toContainText("$0.60");

  await press(page, "Edit rates");
  await sheet(page).getByLabel("Per loaded mile").fill("0.75");
  await save(page);
  await expect(card(page, "Rates")).toContainText("$0.75");
  await press(page, "Edit schedule");
  await sheet(page).getByLabel("Frequency").selectOption("monthly");
  await sheet(page).getByLabel("Days from period end to pay date").fill("5");
  await save(page);
  await expect(card(page, "Pay schedule")).toContainText("Monthly");
  await press(page, "Edit per diem");
  await sheet(page).getByLabel(/^Paid/).selectOption("per_day");
  await sheet(page).getByLabel("Full day, $").fill("70");
  await save(page);
  await expect(card(page, "Per diem")).toContainText("$70.00");
  await press(page, "Edit minimum pay");
  await sheet(page)
    .getByLabel(/^Minimum/)
    .selectOption("pay");
  await sheet(page).getByLabel("At least, $").fill("1000");
  await save(page);
  await expect(card(page, "Minimum pay")).toContainText("$1,000.00 per week");

  // What it does to somebody's pay is said before it is saved.
  await press(page, "Add drivers");
  await sheet(page).getByLabel("Search").fill(driver.name);
  await sheet(page).getByLabel(driver.name).check();
  await expect(sheet(page).getByText("Per loaded mile: $0.60 → $0.75")).toBeVisible();
  await expect(sheet(page).getByText("Minimum pay: None → $1,000.00 per week")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Add 1", exact: true }).click();
  await said(page, `1 driver added to Heavy haul ${tag}.`);
  await expect(card(page, "Drivers (1)")).toContainText(driver.name);

  await press(page, "Archive");
  await expect(sheet(page)).toContainText("Move its 1 driver to another plan first.");
  await sheet(page).getByRole("button", { name: "Close" }).first().click();

  // Back to the terminal's old plan, from the driver's own page.
  await card(page, "Drivers (1)").getByRole("link", { name: driver.name }).click();
  await press(page, "Edit pay plan");
  await sheet(page).getByLabel("Pay plan").selectOption({ label: yard.name });
  await expect(sheet(page).getByText("Per loaded mile: $0.75 → $0.60")).toBeVisible();
  await expect(sheet(page).getByText(/Approve open statements first/)).toBeVisible();
  await save(page);
  await expect(card(page, "Pay plan")).toContainText(yard.name);
  await page.goto("/driver-pay/rates");
  await page.getByRole("link", { name: `Heavy haul ${tag}` }).click();
  await press(page, "Archive");
  await sheet(page).getByRole("button", { name: "Archive", exact: true }).click();
  await said(page, `Heavy haul ${tag} archived.`);
});

test("a fleet names the plan that pays its drivers, and the default pays the rest", async ({ page }) => {
  const plan = await meanwhile("POST", "pay-plans", {
    name: `Reefer ${tag}`,
    payRates: { ...BY_THE_MILE, loadedRatePerMile: 0.8 },
  });
  const fleet = await meanwhile("POST", "fleets", { name: `Reefers ${tag}` });
  await meanwhile("PATCH", `drivers/${driver.id}`, { fleetId: fleet.id, payPlanId: null });
  await signIn(page, await someone("owner"), "/settings/fleets");
  await button(page, `Edit Reefers ${tag}`).click();
  await sheet(page).getByLabel("Pay plan").selectOption({ label: plan.name });
  await expect(sheet(page).getByText("Pay changes for 1 driver:")).toBeVisible();
  await save(page);
  await said(page, `Reefers ${tag} saved.`);
  await page.goto(`/driver-pay/drivers/${driver.id}`);
  await expect(card(page, "Pay plan")).toContainText(`${plan.name} (fleet's)`);
  await page.goto(`/driver-pay/drivers?q=${driver.name}`);
  await expect(page.getByRole("row").filter({ hasText: driver.name })).toContainText(plan.name);

  await page.goto(`/driver-pay/plans/${plan.id}`);
  await expect(card(page, "Fleets (1)")).toContainText(`Reefers ${tag}`);
  await press(page, "Make default");
  await sheet(page).getByRole("button", { name: "Make default", exact: true }).click();
  await said(page, `${plan.name} is the company default.`);
  await expect(page.getByText("Company default: pays drivers without a plan.")).toBeVisible();
});

test("moving a driver to another fleet says what it does to their pay", async ({ page }) => {
  const local = await meanwhile("POST", "pay-plans", {
    name: `Local ${tag}`,
    payRates: { payMethod: "hourly", hourlyRate: 28 },
  });
  const fleet = await meanwhile("POST", "fleets", { name: `Locals ${tag}`, payPlanId: local.id });
  await signIn(page, await someone("owner"), `/fleet/drivers/${driver.id}/edit`);
  await page.getByRole("combobox", { name: "Fleet", exact: true }).selectOption({ label: fleet.name });
  await expect(page.getByText("Paid: Per mile, $0.80 → Hourly, $28.00")).toBeVisible();
  await page.goto("/settings/fleets");
  await button(page, `Add members to ${fleet.name}`).click();
  await sheet(page).getByLabel("Search").fill(driver.name);
  await sheet(page).getByRole("checkbox", { name: driver.name }).check();
  await expect(sheet(page).getByText("Paid: Per mile, $0.80 → Hourly, $28.00")).toBeVisible();
});

test("one driver refused doesn't hide that the others were added", async ({ page }) => {
  const plan = await meanwhile("POST", "pay-plans", { name: `Solo ${tag}`, payRates: BY_THE_MILE });
  const made = [await equipment(), await equipment()].map((one) => one.driver);
  await page.route(`**/v1/drivers/${made[0].id}`, (route) =>
    route.request().method() === "PATCH"
      ? route.fulfill({
          status: 409,
          contentType: "application/problem+json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({ type: "conflict", title: "Conflict", status: 409, detail: "Not now." }),
        })
      : route.continue(),
  );
  await signIn(page, await someone("owner"), `/driver-pay/plans/${plan.id}`);
  await press(page, "Add drivers");
  for (const { name } of made) {
    await sheet(page).getByLabel("Search").fill(name);
    await sheet(page).getByLabel(name).check();
  }
  await sheet(page).getByRole("button", { name: "Add 2", exact: true }).click();
  await expect(sheet(page).getByRole("alert")).toContainText(`1 of 2 added. ${made[0].name}`);
  await expect(card(page, "Drivers (1)")).toContainText(made[1].name);
});

test("while pay plans can't be read, no terminal's pay is shown in their place", async ({ page }) => {
  await page.route("**/v1/pay-plans?**", (route) => route.abort());
  await signIn(page, await someone("owner"), "/driver-pay/rates");
  await expect(page.getByRole("heading", { name: "Company pay schedule" })).toBeVisible();
  // It asks a few times first.
  await expect(page.getByText(/Pay plans can't be shown/)).toBeVisible({ timeout: 20_000 });
  await expect(card(page, yard.name)).toHaveCount(0);
});

test("a dispatcher can't open a pay plan", async ({ page }) => {
  const [plan] = (await meanwhile("GET", "pay-plans")).items;
  await signIn(page, await someone("dispatcher"), `/driver-pay/plans/${plan.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "No access" })).toBeVisible();
  await expect(page.getByText(plan.name)).toHaveCount(0);
});
