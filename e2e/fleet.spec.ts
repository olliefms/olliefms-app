import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { heading, meanwhile, signIn, someone } from "./people.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });

test("Fleet opens on idle drivers and trucks, and puts them together", async ({ page }) => {
  const { tag, truck, driver } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/fleet");
  const empty = card(page, /Trucks without a driver/)
    .getByRole("listitem")
    .filter({ hasText: truck.unitNumber });
  await empty.getByRole("button", { name: /Choose a driver/ }).click();
  await page.getByRole("combobox", { name: "Driver", exact: true }).selectOption({ label: driver.name });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: `${driver.name} is in truck ${truck.unitNumber}.` }),
  ).toBeFocused();
  await expect(empty).toHaveCount(0);
  await expect(card(page, /Drivers without a truck/)).not.toContainText(tag);
  await expect(
    card(page, /Who is in what/)
      .getByRole("listitem")
      .filter({ hasText: tag }),
  ).toContainText(driver.name);
});

test("a driver joins one who is in a truck as a team, and a trailer is dropped somewhere", async ({
  page,
}) => {
  const { tag, truck, trailer, driver } = await equipment();
  const second = await meanwhile("POST", "drivers", { name: `Aisha Grant ${tag}` });
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  const yard = await meanwhile("POST", "facilities", {
    name: `Yard ${tag}`,
    address: { line1: "1 Dock Road", city: "Dallas", state: "TX" },
  });
  await signIn(page, await someone("fleet_manager"), `/fleet/drivers/${second.id}`);
  await page.getByRole("button", { name: "Put in a truck" }).click();
  await page.getByRole("combobox", { name: "Truck", exact: true }).selectOption(truck.id);
  await page.getByLabel(/What about/).selectOption({ label: "Stays, driving as a team" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: truck.unitNumber }).click();
  await heading(page, `Truck ${truck.unitNumber}`);
  await expect(card(page, "Now")).toContainText(`${driver.name} and ${second.name}`);

  await page.getByRole("button", { name: "Change trailers" }).click();
  await page.getByRole("combobox", { name: "Trailer", exact: true }).selectOption({ label: "None" });
  await page.getByRole("combobox", { name: /Where the trailer was left/ }).fill(yard.name);
  await page.getByRole("option", { name: yard.name }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Truck ${truck.unitNumber} pulls no trailer.`)).toBeVisible();
  await page.goto(`/fleet/trailers/${trailer.id}`);
  await expect(card(page, "Now")).toContainText(`${yard.name}, Dallas, TX`);
});

test("a new truck is added, changed, taken out of service, archived and brought back", async ({ page }) => {
  const unit = `T-${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, await someone("fleet_manager"), "/fleet/trucks");
  await page.getByRole("link", { name: "New truck" }).click();
  await page.getByLabel("Unit number").fill(unit);
  await page.getByLabel("Make").fill("Kenworth");
  await page.getByRole("combobox", { name: "Sleeper", exact: true }).selectOption("Yes");
  await page.getByLabel("Annual inspection due").fill(day(90));
  await page.getByRole("button", { name: "Add the truck" }).click();
  await heading(page, `Truck ${unit}`);
  await expect(card(page, "About it")).toContainText("SleeperYes");

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Year").fill("2023");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("2023 Kenworth")).toBeVisible();

  await page.getByRole("button", { name: "Take out of service" }).click();
  await page.getByLabel("Why?").fill("Coolant leak");
  await page.getByRole("button", { name: "Take it out" }).click();
  await expect(page.getByText(/Out of service since .*Coolant leak/)).toBeVisible();
  await page.getByRole("button", { name: "Back in service" }).click();
  await expect(page.getByText(/Out of service since/)).toHaveCount(0);

  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/can't be put on a trip/)).toBeVisible();
  await page.getByRole("button", { name: "Bring back" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
});

test("a new driver needs a whole address once one is begun, and keeps it", async ({ page }) => {
  const name = `Tom Keller ${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, await someone("fleet_manager"), "/fleet/drivers/new");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Address", { exact: true }).fill("12 Oak Street");
  await page.getByRole("button", { name: "Add the driver" }).click();
  // Held by the browser: the city is needed now.
  await expect(page.getByLabel("City")).toBeFocused();
  await page.getByLabel("City").fill("Dallas");
  await page.getByLabel(/^State or province/).fill("TX");
  await page.getByLabel("Postal code").fill("75201");
  await page.getByLabel(/^H, hazardous/).check();
  await page.getByRole("button", { name: "Add the driver" }).click();
  await heading(page, name);
  await expect(page.locator("main")).toContainText("12 Oak Street, Dallas, TX, 75201");
  await expect(page.locator("main")).toContainText("Hazardous materials");
});

test("a change somebody else made to the same box is not written over", async ({ page }) => {
  const { truck } = await equipment();
  await signIn(page, await someone("fleet_manager"), `/fleet/trucks/${truck.id}/edit`);
  await page.getByLabel("Plate", { exact: true }).fill("MINE-1");
  await meanwhile("PATCH", `trucks/${truck.id}`, { plate: "THEIRS" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Somebody else changed the same part of this truck");
});

test("somebody who may only read the fleet is offered no changes", async ({ page }) => {
  const { truck } = await equipment();
  await signIn(page, await someone("billing"), `/fleet/trucks/${truck.id}`);
  const refused = page.getByRole("heading", { level: 1, name: /access to this section/ });
  await expect(
    refused.or(page.getByRole("heading", { level: 1, name: `Truck ${truck.unitNumber}` })),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Change|Archive|service/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
});
