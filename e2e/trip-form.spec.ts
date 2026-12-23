import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

test.beforeEach(({ context }) =>
  context.route("https://tiles.openfreemap.org/**", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { version: 8, sources: {}, layers: [] },
    }),
  ),
);

/** A load from Dallas to Memphis nobody has planned, and a fuel stop on the way. */
async function freight(tag: string) {
  const place = (name: string, city: string, state: string, lat: number, lng: number) =>
    meanwhile("POST", "facilities", {
      name: `${name} ${tag}`,
      address: { line1: "1 Dock Road", city, state },
      lat,
      lng,
    });
  const [from, fuel, to, customer] = await Promise.all([
    place("Northgate", "Dallas", "TX", 32.86, -96.93),
    place("Truck Stop", "Texarkana", "AR", 33.44, -94.04),
    place("River Market", "Memphis", "TN", 35.07, -90.05),
    meanwhile("POST", "customers", { name: `Foods ${tag}` }),
  ]);
  const load = await meanwhile("POST", "loads", {
    loadNumber: `LD-${tag}`,
    customerId: customer.id,
    stops: [
      { type: "pickup", facilityId: from.id, appointmentKind: "to_schedule" },
      { type: "delivery", facilityId: to.id, appointmentKind: "to_schedule" },
    ],
  });
  return { load, fuel, from };
}
const bring = async (page: Page, number: string) => {
  await page.getByRole("combobox", { name: "Add load" }).fill(number);
  await page.getByRole("option", { name: number }).click();
  await expect(page.getByText(`${number} added to the end of the trip.`)).toBeVisible();
};

test("a trip is made from a truck's page, with a load, a fuel stop and the truck's crew", async ({
  page,
}) => {
  const { tag, truck, trailer, driver } = await equipment();
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  const { load, fuel } = await freight(tag);
  await signIn(page, await someone("dispatcher"), `/fleet/trucks/${truck.id}`);
  await page.getByRole("link", { name: "New trip" }).click();
  await heading(page, "New trip");
  await expect(page.getByRole("combobox", { name: "Truck", exact: true })).toHaveValue(truck.id);
  await expect(page.getByRole("combobox", { name: "Driver", exact: true })).toHaveValue(driver.id);
  await expect(page.getByRole("combobox", { name: "Trailer", exact: true })).toHaveValue(trailer.id);
  await bring(page, load.loadNumber);
  await page.getByRole("button", { name: "Add stop" }).click();
  await page.getByRole("combobox", { name: "Place" }).fill(fuel.name);
  await page.getByRole("option", { name: fuel.name }).click();
  await page.getByRole("button", { name: "Move up" }).last().click();
  await expect(page.locator("fieldset.stop").nth(1)).toBeFocused();
  await page.getByRole("group", { name: "Details" }).getByLabel("Driver notes").fill("Use the north gate");
  await page.getByRole("button", { name: "Create trip" }).click();
  await heading(page, "Not dispatched, Dallas to Memphis");
  const steps = page.getByRole("region", { name: "Stops" }).getByRole("listitem");
  await expect(steps.nth(1)).toContainText("Fuel, Truck Stop");
  await expect(page.locator("main")).toContainText("Use the north gate");
  await expect(page.getByRole("link", { name: driver.name })).toBeVisible();
});

test("a trip to the shop has no load, and is edited, cancelled, brought back and deleted", async ({
  page,
}) => {
  const { tag, truck } = await equipment();
  const { from } = await freight(tag);
  await signIn(page, await someone("fleet_manager"), "/trips");
  await page.getByRole("link", { name: "New trip" }).click();
  await page.getByRole("button", { name: "Add stop" }).click();
  await page.getByRole("combobox", { name: "Type", exact: true }).selectOption({ label: "Shop visit" });
  await page.getByRole("combobox", { name: "Place" }).fill(from.name);
  await page.getByRole("option", { name: from.name }).click();
  await page.getByRole("button", { name: "Create trip" }).click();
  await heading(page, /No truck/);
  await expect(page.locator("main")).toContainText("No loads.");

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("combobox", { name: "Truck", exact: true }).selectOption(truck.id);
  await page.getByLabel("Loaded miles").fill("0");
  await page.getByLabel("Empty miles").fill("12.5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await heading(page, /No driver/);
  await expect(page.locator("main")).toContainText("Empty miles12.5");

  await page.getByRole("button", { name: "Cancel trip" }).click();
  // Never dispatched, so no truck was ordered and not used.
  await expect(page.getByRole("option", { name: /not used/ })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Reason", exact: true }).selectOption({ label: "Weather" });
  await button(page, "Cancel trip").click();
  await heading(page, "Canceled");
  await page.getByRole("button", { name: "Restore" }).click();
  await heading(page, /No driver/);
  await button(page, "Delete", true).click();
  await button(page, "Delete", true).click();
  await heading(page, "Trips");
  await expect(page.getByText(/ deleted\./)).toBeVisible();
});

test("a stop is skipped and put back, and skipping the last one left ends the trip", async ({ page }) => {
  const { tag, truck, driver } = await equipment();
  const { load, fuel, from } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    truckId: truck.id,
    driverId: driver.id,
    stops: [
      { kind: "terminal", facilityId: from.id },
      { kind: "fuel", facilityId: fuel.id },
      { loadStopId: load.stops[1].id },
    ],
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const steps = page.getByRole("region", { name: "Stops" }).getByRole("listitem");
  const fuelling = steps.filter({ hasText: "Texarkana" });
  const press = (name: string) => page.getByRole("dialog").getByRole("button", { name }).click();
  await fuelling.getByRole("button", { name: /^Fuel/ }).click();
  await expect(fuelling.getByRole("link", { name: /Texarkana/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Skip/ })).toHaveCount(0);
  await meanwhile("PUT", `trips/${trip.id}/dispatch`, {});
  await expect(fuelling.getByRole("button", { name: /^Skip/ })).toBeVisible({ timeout: 15_000 });

  await fuelling.getByRole("button", { name: /^Skip/ }).click();
  await expect(page.getByRole("dialog")).not.toContainText("still needs this stop");
  await press("Skip");
  await expect(fuelling).toContainText("Skipped");
  await fuelling.getByRole("button", { name: /^Restore/ }).click();
  await press("Restore");
  await expect(fuelling).not.toContainText("Skipped");

  const now = Date.now();
  const time = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  for (const [i, stop] of trip.stops.slice(0, 2).entries())
    await meanwhile("PATCH", `trips/${trip.id}/stops/${stop.id}`, {
      actualArrival: time(50 - i * 20),
      actualDeparture: time(40 - i * 20),
    });
  // What the truck has reached is not skipped any more.
  await expect(fuelling.getByRole("button", { name: /^Skip/ })).toHaveCount(0, { timeout: 15_000 });
  await steps
    .last()
    .getByRole("button", { name: /^Deliver/ })
    .click();
  await steps.last().getByRole("button", { name: /^Skip/ }).click();
  await expect(page.getByRole("dialog")).toContainText(`Load ${load.loadNumber} still needs this stop`);
  await expect(page.getByRole("dialog")).toContainText("is marked delivered");
  await press("Skip");
  await expect(steps.last()).toContainText("Skipped");
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("delivered");
});

test("a load that is on a trip already is said to be, and changes made meanwhile are kept", async ({
  page,
}) => {
  const { tag, driver } = await equipment();
  const { load } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}/edit`);
  await page.getByRole("combobox", { name: "Add load" }).fill(load.loadNumber);
  await page.getByRole("option", { name: load.loadNumber }).click();
  await expect(page.getByText(`All stops of ${load.loadNumber} are already on a trip.`)).toBeVisible();
  await page.getByRole("button", { name: "Remove stop" }).last().click();
  await meanwhile("PATCH", `trips/${trip.id}`, { driverId: driver.id });
  await meanwhile("PATCH", `trips/${trip.id}`, {
    stops: [...load.stops].reverse().map(({ id }: { id: string }, i: number) => ({
      id:
        trip.stops.find((s: { loadStop: { id: string } }) => s.loadStop.id === id)?.id ??
        trip.stops[1 - i].id,
    })),
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this trip");
  const now = await meanwhile("GET", `trips/${trip.id}`);
  expect(now.stops).toHaveLength(2);
  expect(now.drivers).toMatchObject([{ id: driver.id }]);
});

test("a load's stop taken off by mistake is brought back as it was", async ({ page }) => {
  const { tag } = await equipment();
  const { load } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}/edit`);
  await page.getByRole("button", { name: "Remove stop" }).last().click();
  await bring(page, load.loadNumber);
  await expect(page.getByRole("button", { name: "Remove stop" })).toHaveCount(2);
  await page.getByRole("group", { name: "Details" }).getByLabel("Driver notes").fill("Call ahead");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/trips/${trip.id}`);
  const ids = (it: { stops: { id: string }[] }) => it.stops.map(({ id }) => id);
  expect(ids(await meanwhile("GET", `trips/${trip.id}`))).toEqual(ids(trip));
});

test("another truck brings only who can drive it, and forgets the trip before", async ({ page }) => {
  const [one, two] = await Promise.all([equipment(), equipment()]);
  const before = await meanwhile("POST", "trips", { truckId: one.truck.id });
  const trip = await meanwhile("POST", "trips", { truckId: one.truck.id, previousTripId: before.id });
  await meanwhile("PUT", `trucks/${two.truck.id}/roster`, { driverIds: [two.driver.id] });
  // The server leaves a driver seated past a last day set beforehand. No test can wait for that day.
  await page.route("**/v1/drivers?**", async (route) => {
    const answer = await route.fetch();
    const said = await answer.json();
    for (const driver of said.items) if (driver.id === two.driver.id) driver.terminatedOn = day(-1);
    await route.fulfill({ response: answer, json: said });
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}/edit`);
  await page.getByRole("combobox", { name: "Truck", exact: true }).selectOption(two.truck.id);
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(`**/trips/${trip.id}`);
  const now = await meanwhile("GET", `trips/${trip.id}`);
  expect(now).toMatchObject({ truck: { id: two.truck.id }, drivers: [], previousTripId: null });
});

test("suggested miles are shown as suggestions, and entered only when somebody takes them", async ({
  page,
}) => {
  const { tag } = await equipment();
  const { load } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    loadedMiles: 440,
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  // The tests' server has no routing service, so its answers are given suggestions on the way.
  const suggest = (path: string, suggestedMiles: object) =>
    page.route(`**/v1/${path}`, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), suggestedMiles } });
    });
  await suggest(`trips/${trip.id}`, {
    loaded: 452.3,
    deadhead: null,
    status: "incomplete",
    issues: ["no_previous_trip"],
    legs: [],
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  await expect(page.getByText("Suggested: 452.3")).toBeVisible();
  await expect(page.getByText(/previous trip not set/)).toBeVisible();
  await page.getByRole("button", { name: "Replace 440 with 452.3 loaded miles" }).click();
  await expect(page.getByText("Suggested: 452.3")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("Loaded miles452.3");
  expect((await meanwhile("GET", `trips/${trip.id}`)).loadedMiles).toBe(452.3);
  await page.unrouteAll({ behavior: "wait" });
  await suggest(`loads/${load.id}`, { miles: 451, status: "ready", issues: [], legs: [] });

  await page.goto(`/loads/${load.id}`);
  await expect(page.locator("main")).toContainText("Not enteredSuggested: 451");
  await page.getByRole("button", { name: "Use suggested miles" }).click();
  await expect.poll(async () => (await meanwhile("GET", `loads/${load.id}`)).miles).toBe(451);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("miles somebody entered meanwhile are not written over by a suggestion", async ({ page }) => {
  const trip = await meanwhile("POST", "trips", { loadedMiles: 400 });
  await page.route(`**/v1/trips/${trip.id}`, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const answer = await route.fetch();
    const suggestedMiles = { loaded: 452.3, deadhead: 30, status: "ready", issues: [], legs: [] };
    await route.fulfill({ response: answer, json: { ...(await answer.json()), suggestedMiles } });
  });
  // Without live updates, so that the page still shows what it read first.
  await page.route("**/v1/events/stream**", (route) => route.abort());
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const replace = page.getByRole("button", { name: "Replace 400 with 452.3 loaded miles" });
  await expect(replace).toBeVisible();
  await meanwhile("PATCH", `trips/${trip.id}`, { loadedMiles: 460 });
  await replace.click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed the miles");
  // The miles nobody entered are still there to take, and take nothing else with them.
  await page.getByRole("button", { name: "Use suggested miles" }).click();
  await expect
    .poll(async () => {
      const { loadedMiles, deadheadMiles } = await meanwhile("GET", `trips/${trip.id}`);
      return [loadedMiles, deadheadMiles];
    })
    .toEqual([460, 30]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
