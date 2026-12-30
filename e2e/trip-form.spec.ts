import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

// The app keeps refreshing: a stand-in still answering when a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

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

  // The truck's trailer comes along, and changes with the truck until the office keeps one for the trip.
  const crew = page.locator("dd").filter({ has: page.getByRole("link", { name: trailer.unitNumber }) });
  await expect(crew).toContainText("follows truck");
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [] });
  await page.reload();
  await expect(page.locator("dd").filter({ hasText: "None, follows truck" })).toBeVisible();
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [trailer.id] });
  await page.reload();
  await page.getByRole("link", { name: "Edit" }).first().click();
  const follow = page.getByRole("checkbox", { name: "Trailers follow the truck" });
  await expect(follow).toBeChecked();
  await follow.uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(crew).toBeVisible();
  await expect(crew).not.toContainText("follows truck");
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [] });
  await page.reload();
  await expect(crew).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).first().click();
  await follow.check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator("dd").filter({ hasText: "None, follows truck" })).toBeVisible();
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
  await expect(page.locator("main")).toContainText("LoadNone");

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
  await expect(page.getByRole("dialog")).not.toContainText("still needs it");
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
  await expect(page.getByRole("dialog")).toContainText(`load ${load.loadNumber} still needs it`);
  await expect(page.getByRole("dialog")).toContainText("marks the trip delivered");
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

/**
 * The tests' server has no routing service, so its answers are given calculated miles on the way. To answer
 * otherwise later, change `more`: taking a route off can hit a request on its way, which is then answered twice.
 */
const answerWith = (page: Page, path: string, more: object) =>
  page.route(`**/v1/${path}`, async (route) => {
    if (!["GET", "PATCH"].includes(route.request().method())) return route.fallback();
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { ...(await answer.json()), ...more } });
  });

test("suggested miles are offered only where somebody should look, and entered when they are taken", async ({
  page,
}) => {
  const { tag } = await equipment();
  const { load } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    loadedMiles: 340,
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  const suggested = { loaded: 452.3, deadhead: null, status: "incomplete", legs: [] };
  const more = { suggestedMiles: { ...suggested, issues: ["no_previous_trip"], review: "incomplete" } };
  await answerWith(page, `trips/${trip.id}`, more);
  await answerWith(page, `loads/${load.id}`, {
    suggestedMiles: { miles: 451, status: "ready", issues: [], legs: [], review: "empty" },
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  await expect(page.getByText(/set the previous trip/)).toBeVisible();
  more.suggestedMiles = { ...suggested, issues: [], review: "differs" };
  await page.reload();
  await expect(page.getByText("Suggested: 452.3")).toBeVisible();
  await page.getByRole("button", { name: "Replace 340 with 452.3 loaded miles" }).click();
  await expect(page.getByText("Suggested: 452.3")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("Loaded miles452.3");
  expect((await meanwhile("GET", `trips/${trip.id}`)).loadedMiles).toBe(452.3);

  await page.goto(`/loads/${load.id}`);
  await expect(page.locator("main")).toContainText("Not enteredSuggested: 451");
  await page.getByRole("button", { name: "Use suggested miles" }).click();
  await expect.poll(async () => (await meanwhile("GET", `loads/${load.id}`)).miles).toBe(451);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("calculated miles say so, ask for nothing, and are not sent back as entered", async ({ page }) => {
  const trip = await meanwhile("POST", "trips", {});
  await answerWith(page, `trips/${trip.id}`, {
    loadedMiles: 452.3,
    loadedMilesSource: "calculated",
    suggestedMiles: { loaded: 452.3, deadhead: null, status: "pending", issues: [], legs: [], review: null },
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  await expect(page.locator("main")).toContainText("Loaded miles452.3 calculated");
  await expect(page.locator("main")).toContainText("Empty milesCalculating…");
  await expect(page.getByRole("button", { name: /suggested|Replace/ })).toHaveCount(0);
  await page.goto(`/trips/${trip.id}/edit`);
  const box = page.getByLabel("Loaded miles");
  await expect(box).toHaveValue("");
  await expect(box).toHaveAttribute("placeholder", "Calculated: 452.3");
  await page.getByLabel(/^Driver notes/).fill("Call ahead");
  const sent = page.waitForRequest((request) => request.method() === "PATCH");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await sent).postDataJSON()).toEqual({ notes: "Call ahead" });
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a cancelled trip's empty miles are asked for, so that the driver can be paid", async ({ page }) => {
  const { tag, truck, driver } = await equipment();
  const { fuel } = await freight(tag);
  const trip = await meanwhile("POST", "trips", {
    truckId: truck.id,
    driverId: driver.id,
    stops: [{ kind: "empty_move", facilityId: fuel.id, appointmentStart: `${day(1)}T08:00` }],
  });
  await meanwhile("PUT", `trips/${trip.id}/dispatch`, {});
  await meanwhile("PUT", `trips/${trip.id}/cancellation`, { reason: "tonu" });
  await answerWith(page, `trips/${trip.id}`, {
    suggestedMiles: { loaded: null, deadhead: 30, status: "ready", issues: [], legs: [], review: "empty" },
  });
  await signIn(page, await someone("owner"), `/trips/${trip.id}`);
  await expect(page.getByText("Enter the empty miles driven, 0 for none.")).toBeVisible();
  await expect(page.getByText(/^Suggested/)).toHaveCount(0);
  await page.getByRole("button", { name: "Enter miles" }).click();
  await expect(page.getByRole("dialog").getByLabel("Loaded miles")).toHaveCount(0);
  await page.getByRole("dialog").getByLabel("Empty miles").fill("12");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("main")).toContainText("Empty miles12");
  expect((await meanwhile("GET", `trips/${trip.id}`)).deadheadMiles).toBe(12);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a closed trip's missing miles are entered from what needs attention", async ({ page }) => {
  const { tag, truck, driver } = await equipment();
  const { fuel } = await freight(tag);
  const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();
  const trip = await meanwhile("POST", "trips", {
    truckId: truck.id,
    driverId: driver.id,
    deadheadMiles: 5,
    stops: [{ kind: "empty_move", facilityId: fuel.id, appointmentStart: ago(5) }],
  });
  await meanwhile("PUT", `trips/${trip.id}/dispatch`, {});
  await meanwhile("PATCH", `trips/${trip.id}/stops/${trip.stops[0].id}`, {
    actualArrival: ago(4),
    actualDeparture: ago(3),
  });
  await meanwhile("PUT", `trips/${trip.id}/completion`, {});
  await signIn(page, await someone("owner"));
  await heading(page, "Home");
  const line = page.getByRole("link", { name: /missing miles$/ });
  await expect(line).toBeVisible();
  await line.click();
  // Straight to the trip where there is one, else to the list of them.
  await expect(page).toHaveURL(/\/trips/);
  await page.goto(`/trips/${trip.id}`);
  await page.getByRole("button", { name: "Enter miles" }).click();
  await expect(page.getByRole("dialog").getByLabel("Empty miles")).toHaveCount(0);
  await page.getByRole("dialog").getByLabel("Loaded miles").fill("0");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("button", { name: "Enter miles" })).toHaveCount(0);
  expect((await meanwhile("GET", `trips/${trip.id}`)).loadedMiles).toBe(0);
});

test("miles somebody entered meanwhile are not written over by a suggestion", async ({ page }) => {
  const trip = await meanwhile("POST", "trips", { loadedMiles: 300 });
  await page.route(`**/v1/trips/${trip.id}`, async (route) => {
    if (!["GET", "PATCH"].includes(route.request().method())) return route.fallback();
    const answer = await route.fetch();
    const suggestedMiles = {
      loaded: 452.3,
      deadhead: 30,
      status: "ready",
      issues: [],
      legs: [],
      review: "differs",
    };
    await route.fulfill({ response: answer, json: { ...(await answer.json()), suggestedMiles } });
  });
  // Without live updates, so that the page still shows what it read first.
  await page.route("**/v1/events/stream**", (route) => route.abort());
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const replace = page.getByRole("button", { name: "Replace 300 with 452.3 loaded miles" });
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
