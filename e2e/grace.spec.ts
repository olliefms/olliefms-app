import { expect, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { button, meanwhile, signIn, someone } from "./people.js";

test.use({ timezoneId: "UTC" });
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

/** A trip whose truck came to its pickup 40 minutes after the time booked. */
async function cameLate() {
  const { tag, truck, driver } = await equipment();
  const customer = await meanwhile("POST", "customers", { name: `Loose ${tag}` });
  const [from, to] = await Promise.all(
    ["Northgate", "River Market"].map((name) =>
      meanwhile("POST", "facilities", {
        name: `${name} ${tag}`,
        address: { line1: "1 Dock Road", city: "Dallas", state: "TX" },
        timezone: "Etc/UTC",
      }),
    ),
  );
  const load = await meanwhile("POST", "loads", {
    loadNumber: `LG-${tag}`,
    customerId: customer.id,
    stops: [
      { type: "pickup", facilityId: from.id, appointmentStart: ago(100) },
      { type: "delivery", facilityId: to.id, appointmentStart: ago(-300) },
    ],
  });
  const trip = await meanwhile("POST", "trips", {
    truckId: truck.id,
    driverId: driver.id,
    stops: load.stops.map(({ id }: { id: string }) => ({ loadStopId: id })),
  });
  await meanwhile("PUT", `trips/${trip.id}/dispatch`);
  await meanwhile("PATCH", `trips/${trip.id}/stops/${trip.stops[0].id}`, { actualArrival: ago(60) });
  return { tag, customer, load, trip };
}

test("a customer's grace takes a late mark off, and a load can be strict", async ({ page }) => {
  const { customer, load, trip } = await cameLate();
  await signIn(page, await someone("owner"), `/trips/${trip.id}`);
  const stops = page.getByRole("region", { name: "Stops" });
  await expect(stops).toContainText("Arrived 40 min late");

  await page.goto(`/customers/${customer.id}/edit`);
  await page.getByRole("combobox", { name: "Arrival grace" }).selectOption("2h");
  await button(page, "Save changes").click();
  await expect(page.locator("main")).toContainText("Arrival grace2h");

  // Back in the app, without loading it again: the trip is read again for the customer's sake.
  await page.goBack();
  await page.goBack();
  await expect(stops).toContainText("Within grace");
  await expect(stops).not.toContainText("late");
  await stops.getByRole("button", { name: /Northgate/ }).click();
  await expect(stops).toContainText("Arrival grace2h (customer)");

  await page.goto(`/loads/${load.id}/edit`);
  const whole = page.getByRole("group", { name: "Order" }).getByRole("combobox", { name: "Arrival grace" });
  await expect(whole.locator("option:checked")).toHaveText("Customer's: 2h");
  await whole.selectOption("None (strict)");
  await button(page, "Save changes").click();
  await expect(page.locator("main")).toContainText("Arrival graceNone (load)");
  await page.goto(`/trips/${trip.id}`);
  await expect(stops).toContainText("Arrived 40 min late");
});

test("a stop has a grace of its own, set from its trip or its load", async ({ page }) => {
  const { customer, load, trip } = await cameLate();
  await meanwhile("PATCH", `customers/${customer.id}`, { arrivalGraceMinutes: 20 });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const stops = page.getByRole("region", { name: "Stops" });
  await stops.getByRole("button", { name: /Northgate/ }).click();
  await stops
    .getByRole("button", { name: /^Edit (appointment and )?number/ })
    .first()
    .click();
  const sheet = page.getByRole("dialog");
  const box = sheet.getByRole("combobox", { name: "Arrival grace" });
  await expect(box.locator("option:checked")).toHaveText("Default: 20 min");
  await box.selectOption("1h");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(stops).toContainText("Arrival grace1h (stop)");
  await expect(stops).toContainText("Within grace");

  await page.goto(`/loads/${load.id}`);
  await expect(page.locator("main")).toContainText("grace 1h");
  await expect(page.locator("main")).toContainText("Arrival grace20 min (customer)");
  await page.goto(`/loads/${load.id}/edit`);
  const own = page.getByRole("group", { name: /^Stop 1/ }).getByRole("combobox", { name: "Arrival grace" });
  await expect(own).toHaveValue("60");
  await own.selectOption("Default");
  await button(page, "Save changes").click();
  await expect(page).toHaveURL(`/loads/${load.id}`);
  expect((await meanwhile("GET", `loads/${load.id}`)).stops[0].arrivalGrace).toEqual({
    minutes: 20,
    source: "customer",
  });
});

test("a server from before graces is asked for none", async ({ page }) => {
  const { customer } = await cameLate();
  await page.route(/\/v1\/customers/, async (route) => {
    const answer = await route.fetch();
    const said = (await answer.text()).replace(/"arrivalGraceMinutes":(null|\d+),?/g, "");
    return route.fulfill({ response: answer, body: said });
  });
  await signIn(page, await someone("owner"), `/customers/${customer.id}/edit`);
  await expect(page.getByRole("textbox", { name: "Phone" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Arrival grace" })).toHaveCount(0);
  await page.goto("/loads/new");
  await expect(page.getByRole("combobox", { name: "Customer" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Arrival grace" })).toHaveCount(0);
});
