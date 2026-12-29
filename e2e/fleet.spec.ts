import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld } from "./world.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });

test("Equipment & drivers opens on idle drivers and trucks, and puts them together", async ({ page }) => {
  const { tag, truck, driver } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/fleet");
  // Only the first dozen are shown until somebody asks for the rest.
  for (const list of [/Unassigned trucks/, /Unassigned drivers/]) {
    await expect(card(page, list)).toBeVisible();
    const more = card(page, list).getByRole("button", { name: /^Show all/ });
    if (await more.count()) await more.click();
  }
  const empty = card(page, /Unassigned trucks/)
    .getByRole("listitem")
    .filter({ hasText: truck.unitNumber });
  await empty.getByRole("button", { name: /Choose a driver/ }).click();
  await page.getByRole("combobox", { name: "Driver", exact: true }).selectOption({ label: driver.name });
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: `${driver.name} is assigned to truck ${truck.unitNumber}.` }),
  ).toBeFocused();
  await expect(empty).toHaveCount(0);
  await expect(card(page, /Unassigned drivers/)).not.toContainText(tag);
  await expect(
    card(page, /Assignments/)
      .getByRole("row")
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
  await page.getByRole("button", { name: "Assign truck" }).click();
  await page.getByRole("combobox", { name: "Truck", exact: true }).selectOption(truck.id);
  await page.getByLabel(/Current driver/).selectOption({ label: "Keep as team driver" });
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByRole("link", { name: truck.unitNumber }).click();
  await heading(page, `Truck ${truck.unitNumber}`);
  await expect(card(page, "Now")).toContainText(`${driver.name} and ${second.name}`);

  await page.getByRole("button", { name: "Change trailers" }).click();
  await page.getByRole("combobox", { name: "Trailer", exact: true }).selectOption({ label: "None" });
  await page.getByRole("combobox", { name: /Drop location/ }).fill(yard.name);
  await page.getByRole("option", { name: yard.name }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(`Truck ${truck.unitNumber} pulls no trailer.`)).toBeVisible();
  await page.goto(`/fleet/trailers/${trailer.id}`);
  await expect(card(page, "Now")).toContainText(`${yard.name}, Dallas, TX`);
});

test("Today shows every trailer: behind a truck with or without a driver, and unhooked", async ({ page }) => {
  const { truck, trailer, driver } = await equipment();
  const today = async () => {
    await page.goto("/fleet");
    await expect(card(page, /Unassigned trucks/)).toBeVisible();
    const more = card(page, /Unassigned trucks/).getByRole("button", { name: /^Show all/ });
    if (await more.count()) await more.click();
  };
  const row = (name: RegExp, text: string) =>
    card(page, name).locator("li, tbody tr").filter({ hasText: text });
  await signIn(page, await someone("fleet_manager"), "/fleet");
  await expect(card(page, /Unassigned trucks/)).toBeVisible();
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  await today();
  await expect(row(/Unassigned trucks/, truck.unitNumber)).toContainText(`Trailer ${trailer.unitNumber}`);
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await today();
  await expect(row(/Assignments/, truck.unitNumber)).toContainText(trailer.unitNumber);
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [] });
  await today();
  await meanwhile("PATCH", `trailers/${trailer.id}`, { outOfService: true, outOfServiceReason: "Brakes" });
  await today();
  await expect(row(/Out of service/, trailer.unitNumber)).toContainText("Location unknown, since");
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  await today();
  await expect(row(/Out of service/, trailer.unitNumber)).toContainText(`on truck ${truck.unitNumber}`);
  // It stands with the unit that is, and with no other.
  const off = (named: string) =>
    row(/Assignments/, truck.unitNumber)
      .locator("th, td")
      .filter({ hasText: named });
  await expect(off(trailer.unitNumber)).toContainText("Out of service");
  await expect(off(truck.unitNumber)).not.toContainText("Out of service");
  await meanwhile("PATCH", `trailers/${trailer.id}`, { outOfService: false });
  await meanwhile("PATCH", `trucks/${truck.id}`, { outOfService: true });
  await today();
  await expect(off(truck.unitNumber)).toContainText("Out of service");
  await expect(off(trailer.unitNumber)).not.toContainText("Out of service");
  await meanwhile("PATCH", `trucks/${truck.id}`, { outOfService: false });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [] });
  await meanwhile("PATCH", `trailers/${trailer.id}`, { outOfService: false });
  await today();
  // The one dropped last comes first.
  await expect(row(/Unhooked trailers/, trailer.unitNumber)).toBeVisible();
  await row(/Unhooked trailers/, trailer.unitNumber)
    .getByRole("link")
    .click();
  await heading(page, `Trailer ${trailer.unitNumber}`);
});

test("the full lists name their columns", async ({ page }, info) => {
  const { tag, truck, trailer, driver } = await equipment({
    truck: { year: 2022, make: "Volvo", plate: "R123", plateState: "TX", inspectionDueOn: day(-3) },
    trailer: { lengthFeet: 53 },
    driver: { phone: "+1 214 555 0199", cdlClass: "A", cdlEndorsements: ["H", "N"], licenseState: "TX" },
  });
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  const row = page.locator("tbody tr").filter({ hasText: tag });
  const cell = async (column: string) => {
    if (info.project.name === "desktop")
      await expect(page.getByRole("columnheader", { name: column, exact: true })).toBeVisible();
    return row.locator(`td[data-label="${column}"]`);
  };
  await signIn(page, await someone("fleet_manager"), `/fleet/trucks?q=${tag}`);
  await expect(await cell("Model")).toHaveText("2022 Volvo");
  await expect(await cell("Driver")).toHaveText(driver.name);
  await expect(await cell("Trailer")).toHaveText(trailer.unitNumber);
  await expect(await cell("Plate")).toHaveText("R123 TX");
  await expect(await cell("Inspection due")).toContainText("3 days");
  await page.goto(`/fleet/trailers?q=${tag}`);
  await expect(await cell("Type")).toHaveText("Dry van, 53 ft");
  await (await cell("Truck")).getByRole("link", { name: truck.unitNumber }).click();
  await heading(page, `Truck ${truck.unitNumber}`);
  await page.goto(`/fleet/drivers?q=${tag}`);
  await expect(await cell("CDL")).toHaveText("A TX HN");
  await expect((await cell("Phone")).getByRole("link")).toHaveAttribute("href", "tel:+12145550199");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("a truck's page says where it is, in words and on a map", async ({ page }) => {
  const { truck } = await equipment();
  const world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  await world.seenAt(truck.id, 44.8, -106.95);
  await signIn(page, await someone("fleet_manager"), `/fleet/trucks/${truck.id}`);
  await expect(card(page, "Now")).toContainText(/LocationNear Sheridan, WY, [23] min ago/);
  const map = page.getByRole("region", { name: `Map of truck ${truck.unitNumber}` });
  await expect(map).toBeVisible();
  await map.getByRole("link", { name: "Open live map" }).click();
  await expect(page).toHaveURL(`/map?truck=${truck.id}`);

  // On a trip, the map is the trip's, and the route is said once.
  const trip = await meanwhile("GET", `trips/${world.trips.rolling}`);
  await page.goto(`/fleet/trucks/${trip.truck.id}`);
  await expect(page.getByRole("region", { name: /^Map of .+ to / })).toBeVisible();
  const line = card(page, "Trips").getByRole("listitem").filter({ hasText: trip.tripNumber });
  const route = (await line.getByRole("link").innerText()).split(", ").slice(1).join(", ");
  expect((await line.innerText()).split(route)).toHaveLength(2);
});

test("a new truck is added, changed, taken out of service, archived and brought back", async ({ page }) => {
  const unit = `T-${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, await someone("fleet_manager"), "/fleet/trucks");
  await page.getByRole("link", { name: "New truck" }).click();
  await page.getByLabel("Unit number").fill(unit);
  await page.getByLabel("Make").fill("Kenworth");
  await page.getByRole("combobox", { name: "Sleeper", exact: true }).selectOption("Yes");
  await page.getByLabel("Annual inspection due").fill(day(90));
  await page.getByRole("button", { name: "Add truck" }).click();
  await heading(page, `Truck ${unit}`);
  await expect(card(page, "Details")).toContainText("SleeperYes");

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Year").fill("2023");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("2023 Kenworth")).toBeVisible();

  await page.getByRole("button", { name: "Take out of service" }).click();
  await page.getByLabel("Reason").fill("Coolant leak");
  await page.getByRole("dialog").getByRole("button", { name: "Take out of service" }).click();
  await expect(page.getByText(/Out of service since .*Coolant leak/)).toBeVisible();
  await page.getByRole("button", { name: "Back in service" }).click();
  await expect(page.getByText(/Out of service since/)).toHaveCount(0);

  await page.getByRole("button", { name: "Archive" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText(/^Archived/)).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "Archive" })).toBeVisible();
});

test("a new driver needs a whole address once one is begun, and keeps it", async ({ page }) => {
  const name = `Tom Keller ${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, await someone("fleet_manager"), "/fleet/drivers/new");
  await page.getByLabel("Name", { exact: true }).first().fill(name);
  await page.getByLabel("Address", { exact: true }).fill("12 Oak Street");
  await page.getByRole("button", { name: "Add driver" }).click();
  // Held by the browser: the city is needed now.
  await expect(page.getByLabel("City")).toBeFocused();
  await page.getByLabel("City").fill("Dallas");
  await page.getByLabel(/^State or province/).fill("TX");
  await page.getByLabel("Postal code").fill("75201");
  await page.getByLabel(/^H, hazardous/).check();
  await page.getByRole("button", { name: "Add driver" }).click();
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
  await expect(page.getByRole("alert")).toContainText("Someone else changed this truck");
});

test("somebody who may only read the fleet is offered no changes", async ({ page }) => {
  const { truck, driver } = await equipment();
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await signIn(page, await someone(["assets:read", "drivers:read"]), `/fleet/trucks/${truck.id}`);
  await heading(page, `Truck ${truck.unitNumber}`);
  await expect(card(page, "Now")).toContainText(driver.name);
  await expect(page.locator("main").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Edit|New trip/ })).toHaveCount(0);
});

test("somebody who may see drivers and no trucks still gets a first page", async ({ page }) => {
  const { truck, driver } = await equipment();
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await signIn(page, await someone(["drivers:read"]), "/fleet");
  await expect(page.getByText("Reading the fleet…")).toHaveCount(0);
  await page.getByRole("link", { name: "Drivers", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search" }).fill(driver.name);
  await expect(page.getByRole("row").filter({ hasText: driver.name })).toContainText("Assigned");
});

test("a sign-in is found by part of a name, and unlinked only when somebody is sure", async ({ page }) => {
  const { driver } = await equipment();
  const username = await someone("driver");
  await signIn(page, await someone("fleet_manager"), `/fleet/drivers/${driver.id}`);
  await page.getByRole("button", { name: "Link user account" }).click();
  await page.getByRole("dialog").getByRole("combobox").fill(username.slice(-9));
  await page.getByRole("option", { name: username }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Link/ }).click();
  await page.getByRole("button", { name: "Unlink user account" }).click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect((await meanwhile("GET", `drivers/${driver.id}`)).principalId).toBeTruthy();
  await page.getByRole("button", { name: "Unlink user account" }).click();
  await button(page, "Unlink", true).click();
  await expect(
    page.getByRole("status").filter({ hasText: `${driver.name}'s user account unlinked.` }),
  ).toBeFocused();
  expect((await meanwhile("GET", `drivers/${driver.id}`)).principalId).toBeNull();
});

test("a safety person is not offered an unlinking they could not undo", async ({ page }) => {
  const { driver } = await equipment();
  await someone("driver", (principalId) => meanwhile("PATCH", `drivers/${driver.id}`, { principalId }));
  await signIn(page, await someone("safety"), `/fleet/drivers/${driver.id}`);
  await expect(page.getByRole("button", { name: "Assign truck" })).toBeVisible();
  await expect(page.getByRole("button", { name: /sign-in/ })).toHaveCount(0);
});

test("a truck put back in service from the first page is said to be, where the keyboard goes", async ({
  page,
}) => {
  const { truck } = await equipment({ truck: { outOfService: true, outOfServiceReason: "Tyres" } });
  await signIn(page, await someone("fleet_manager"), "/fleet");
  await page
    .getByRole("listitem")
    .filter({ hasText: truck.unitNumber })
    .getByRole("button", { name: /Back in service/ })
    .press("Enter");
  await expect(
    page.getByRole("status").filter({ hasText: `Truck ${truck.unitNumber} is back in service.` }),
  ).toBeFocused();
});

test("a button is an icon with a tooltip for a mouse, and words on a phone", async ({ page }, info) => {
  const { truck } = await equipment();
  await signIn(page, await someone("fleet_manager"), `/fleet/trucks/${truck.id}`);
  const button = page.getByRole("button", { name: "Change drivers" });
  const tip = page.locator(".tip");
  await expect(button).toBeVisible();
  const width = (await button.boundingBox())?.width ?? 0;
  if (info.project.name === "phone") {
    expect(width).toBeGreaterThan(100);
    return;
  }
  expect(width).toBeLessThan(50);
  await button.hover();
  await expect(tip).toHaveText("Change drivers");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  // The keyboard shows it at once.
  await page.mouse.move(0, 0);
  await button.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(button).toBeFocused();
  await expect(tip).toHaveText("Change drivers");
  // Also where the button had to be scrolled to.
  await page.setViewportSize({ width: 1000, height: 300 });
  await page.goto("/fleet");
  const last = page.locator(".button:has(> .glyph)").last();
  await expect(last).toBeAttached();
  await expect(last).not.toBeInViewport();
  await page.keyboard.press("Tab");
  await last.focus();
  await expect(last).toBeInViewport();
  await expect(tip).toBeInViewport();
});
