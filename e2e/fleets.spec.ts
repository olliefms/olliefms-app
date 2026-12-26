import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { button, meanwhile, signIn, someone } from "./people.js";

const sheet = (page: Page) => page.getByRole("dialog");
const send = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const said = (page: Page, words: string) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const row = (page: Page, words: string) => page.getByRole("listitem").filter({ hasText: words });
const tag = () => crypto.randomUUID().slice(0, 8);

test("a fleet is added, filled, listed and archived once empty", async ({ page }) => {
  const name = `Reefers ${tag()}`;
  const { truck, driver, tag: own } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/settings/fleets");
  await button(page, "Add fleet").click();
  await sheet(page).getByLabel("Name", { exact: true }).fill(name);
  await send(page, "Add");
  await said(page, `${name} added.`);
  await expect(row(page, name)).toContainText("0 drivers, 0 trucks, 0 trailers");

  // What is ticked stays ticked while another kind is looked through.
  await button(page, `Add members to ${name}`).click();
  await sheet(page).getByLabel("Search").fill(own);
  await sheet(page).getByLabel(driver.name).check();
  await sheet(page).getByRole("combobox", { name: "Type" }).selectOption("truck");
  await sheet(page).getByLabel(`Truck ${truck.unitNumber}`).check();
  await send(page, "Add 2");
  await said(page, `2 added to ${name}.`);
  await expect(row(page, name)).toContainText("1 driver, 1 truck, 0 trailers");

  await button(page, `Archive ${name}`).click();
  await expect(sheet(page)).toContainText("Move its 1 driver, 1 truck out first.");
  await page.keyboard.press("Escape");

  await row(page, name).getByRole("link", { name: "1 truck" }).click();
  await expect(page.getByRole("combobox", { name: "Fleet" })).toHaveValue(/.+/);
  const trucks = page.getByRole("listitem").filter({ hasText: "9-" });
  await expect(trucks).toHaveCount(1);
  await expect(trucks).toContainText(truck.unitNumber);

  // Out of it again, on the truck's own form and on the driver's.
  for (const [path, was] of [
    [`trucks/${truck.id}`, truck],
    [`drivers/${driver.id}`, driver],
  ] as const) {
    await page.goto(`/fleet/${path}`);
    await expect(page.locator("dl").filter({ hasText: name }).first()).toBeVisible();
    await page.goto(`/fleet/${path}/edit`);
    await page.getByRole("combobox", { name: "Fleet" }).selectOption({ label: "None" });
    await button(page, "Save").click();
    await expect(page).toHaveURL(new RegExp(`${was.id}$`));
  }
  await page.goto("/settings/fleets");
  await expect(row(page, name)).toContainText("0 drivers, 0 trucks, 0 trailers");
  await button(page, `Archive ${name}`).click();
  await send(page, "Archive");
  await said(page, `${name} archived.`);
  await expect(row(page, name)).toHaveCount(0);
  await page.getByRole("combobox", { name: "Show" }).selectOption({ label: "Include archived" });
  await button(page, `Restore ${name}`).click();
  await send(page, "Restore");
  await said(page, `${name} restored.`);
});

test("trips are narrowed to a fleet", async ({ page }) => {
  const fleet = await meanwhile("POST", "fleets", { name: `Flatbeds ${tag()}` });
  await signIn(page, await someone("fleet_manager"), "/trips/all");
  const asked = page.waitForResponse((answer) => answer.url().includes(`fleetId=${fleet.id}`));
  await page.getByRole("combobox", { name: "Fleet" }).selectOption({ label: fleet.name });
  await expect(page).toHaveURL(new RegExp(`fleet=${fleet.id}`));
  expect((await asked).status()).toBe(200);
});

test("a server from before fleets shows none, and its days go by the main terminal", async ({ page }) => {
  const { truck } = await equipment();
  for (const path of ["fleets", "settings/time-zone"])
    await page.route(new RegExp(`/v1/${path}(\\?|$)`), (route) =>
      route.fulfill({ status: 404, contentType: "application/problem+json", body: '{"title":"Not found"}' }),
    );
  await signIn(page, await someone("fleet_manager"), "/settings/terminals");
  await expect(page.getByText("The main terminal's time zone sets the fleet's day.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Fleets", exact: true })).toHaveCount(0);
  await page.goto(`/fleet/trucks/${truck.id}/edit`);
  await expect(page.getByLabel("Unit number")).toHaveValue(truck.unitNumber);
  await expect(page.getByRole("combobox", { name: "Fleet" })).toHaveCount(0);
});

test("the company's time zone is its own until it goes back to the main terminal's", async ({ page }) => {
  // Every other test counts its days by this clock, so what the server is told stays here.
  let own: string | null = null;
  const answer = () => ({
    timeZone: own,
    effectiveTimeZone: own ?? "UTC",
    source: own ? "company" : "terminal",
  });
  await page.route("**/v1/settings/time-zone", async (route) => {
    if (route.request().method() === "PUT") own = route.request().postDataJSON().timeZone;
    await route.fulfill({ json: answer(), headers: { "access-control-allow-origin": "*" } });
  });
  await signIn(page, await someone("fleet_manager"), "/settings/terminals");
  const card = page.locator("section").filter({ hasText: "Company time zone" });
  await expect(card).toContainText("(main terminal's)");
  await button(page, "Edit company time zone").click();
  await expect(sheet(page)).toContainText("Change it between quarters");
  await sheet(page).getByRole("combobox", { name: "Time zone" }).selectOption({ label: "Mountain" });
  await send(page, "Save");
  await said(page, "Company time zone saved.");
  await expect(card).toContainText("Mountain");
  await expect(card).not.toContainText("main terminal");
});
