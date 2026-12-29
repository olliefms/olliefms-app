import { readFileSync } from "node:fs";
import { createClient } from "@olliefms/sdk";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { heading, meanwhile, signedOut, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { at, makeWorld, type World } from "./world.js";

// The app keeps refreshing: a stand-in still answering when a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// A time names its zone only to somebody on another clock.
test.use({ timezoneId: "UTC" });
let world: World;
let token: string;
test.beforeAll(async () => {
  token = readFileSync(TOKEN_FILE, "utf8");
  world = await makeWorld(SERVER, token);
});
test.beforeEach(({ context }) =>
  // The map's own host is outside. Its answer still has to get past the page's security policy.
  context.route("https://tiles.openfreemap.org/**", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { version: 8, sources: {}, layers: [{ id: "land", type: "background" }] },
    }),
  ),
);
const mine = (page: Page, number: string) =>
  page.getByRole("listitem").filter({ hasText: `${number}-${world.tag}` });

test("Trips opens on what needs a dispatcher, and dispatches from there", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/trips");
  const needs = page.getByRole("region", { name: /need/ });
  // It works out every trip of every test so far, which on a busy machine can take a while.
  await expect(needs).toBeVisible({ timeout: 20_000 });
  await expect(needs.getByRole("listitem").filter({ hasText: `T-2291-${world.tag}` })).toContainText(
    "35 min late to Memphis",
  );
  await expect(needs.getByRole("listitem").filter({ hasText: `T-2296-${world.tag}` })).toContainText(
    "At Wichita for 2h",
  );
  // On its way and on time, or not leaving for hours: not on the list.
  await expect(needs).not.toContainText(`T-2294-${world.tag}`);
  await expect(needs).not.toContainText(`T-2302-${world.tag}`);
  const waiting = needs.getByRole("listitem").filter({ hasText: `T-2299-${world.tag}` });
  await expect(waiting).toContainText("Not dispatched, Fort Worth to Amarillo");
  await waiting.getByRole("button", { name: "Dispatch" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(mine(page, "130").first()).toContainText("Dispatched, Fort Worth to Amarillo");
  await expect(
    page.getByRole("status").filter({ hasText: `T-2299-${world.tag} is dispatched.` }),
  ).toBeFocused();
});

test("one trip shows its stops, miles and hours, and no money", async ({ page }) => {
  await signIn(page, await someone("owner"), `/trips/${world.trips.late}`);
  await heading(page, "35 min late to Memphis");
  const steps = page.getByRole("region", { name: "Stops" }).getByRole("listitem");
  await expect(steps.nth(0)).toContainText("Picked up, Northgate Dallas");
  await expect(steps.nth(1)).toContainText("Fueled, Texarkana");
  await expect(steps.nth(2)).toContainText("Truck seen");
  // On the clock of the stop it comes before, as every other time in the list is.
  await expect(steps.filter({ hasText: "Break, 30 min" })).toContainText(/C[SD]T/);
  await expect(steps.last()).toContainText("Projected");
  await expect(page.locator("main")).not.toContainText(/log governs|log decides/);
  await expect(page.getByRole("link", { name: /T-2305/ })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/\$|2,?345|rate|revenue|\bpay\b/i);
});

test("a trip starts where the one before it ended, and one that follows none can be linked", async ({
  page,
}, info) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.next}`);
  const steps = page.getByRole("region", { name: "Stops" }).getByRole("listitem");
  await expect(steps.nth(0)).toContainText(`From Northgate Memphis`);
  await expect(steps.nth(0).getByRole("button")).toHaveCount(0);
  await steps
    .nth(0)
    .getByRole("link", { name: `T-2291-${world.tag}` })
    .click();
  await expect(page).toHaveURL(new RegExp(world.trips.late));

  // Grace's truck goes to the shop from where its last load came off.
  await page.goto(`/trips/${world.trips.shop}`);
  await expect(page.locator("main")).toContainText(`Suggested: T-2288-${world.tag}`);
  await expect(page.locator("main")).not.toContainText("From Northgate");
  // The suggestion starts where the other values do, with its button beside it, or below it on a phone.
  const phone = info.project.name === "phone";
  if (!phone) await page.setViewportSize({ width: 1900, height: 900 });
  const box = async (part: Locator) => (await part.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const words = await box(page.locator(".offer .suggested"));
  const link = await box(page.locator(".offer").getByRole("button"));
  if (phone) {
    expect(words.width).toBeGreaterThan(150);
    expect(link.y).toBeGreaterThanOrEqual(words.y + words.height);
  } else {
    expect(
      Math.abs(words.x - (await box(page.locator(".fact-group:has(.offer) dd").first())).x),
    ).toBeLessThan(2);
    expect(Math.abs(words.y + words.height / 2 - link.y - link.height / 2)).toBeLessThan(2);
    expect(link.x - words.x - words.width).toBeLessThan(12);
  }
  await page.getByRole("button", { name: `Link T-2288-${world.tag}` }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Link", exact: true }).click();
  await expect(steps.nth(0)).toContainText("From Northgate Dallas");
  await expect(steps.nth(1)).toContainText("Empty, 12 miles");
});

test("notes say who reads them, and a driver gets only their own", async ({ page, browser }) => {
  const own = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  const path = `trips/${own.trips.late}`;
  await signIn(page, await someone("dispatcher"), `/${path}`);
  const notes = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Notes", exact: true }) });
  await expect(notes).toContainText("Driver notesNoneInternal notesNone");
  await meanwhile("PATCH", path, { notes: "Call ahead", internalNotes: "Customer pays late" });
  const { items } = await meanwhile("GET", `${path}/stops`);
  await meanwhile("PATCH", `${path}/stops/${items.at(-1).id}`, { notes: "Gate 4" });
  await expect(notes).toContainText("Driver notesCall aheadInternal notesCustomer pays late", {
    timeout: 15_000,
  });
  const stops = page.getByRole("region", { name: "Stops" });
  await expect(stops).not.toContainText("Gate 4");
  await stops.getByRole("button", { name: /^Deliver, .*has notes/ }).click();
  // The two changes may be read one after the other, with some seconds between.
  await expect(stops).toContainText("Driver notesGate 4Internal notesSlow dock", { timeout: 15_000 });

  const driver = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${own.driver}`, { principalId }),
  );
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, driver, `http://localhost:4173/${path}`);
  await expect(theirs.locator(".notes").getByText("Call ahead")).toBeVisible();
  await expect(theirs.getByRole("region", { name: "Stops" }).getByText("Gate 4")).toBeVisible();
  await expect(theirs.locator("main")).not.toContainText(/Internal|pays late|Slow dock/);
  await theirs.context().close();
});

test("a stop opens in place, with its number to copy and what can be changed there", async ({
  page,
  context,
}, info) => {
  const own = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, await someone("dispatcher"), `/trips/${own.trips.late}`);
  const stops = page.getByRole("region", { name: "Stops" });
  const last = stops.getByRole("listitem").filter({ hasText: "Deliver, Northgate Memphis" });
  await expect(last.getByRole("link", { name: /Dock Road/ })).toHaveCount(0);
  await last.getByRole("button", { name: /^Deliver/ }).click();
  await expect(last.getByRole("link", { name: /^1 Dock Road, Memphis, TN/ })).toBeVisible();

  const sheet = page.getByRole("dialog");
  const booking = last.getByRole("button", { name: "Edit appointment and number Memphis" });
  const width = (await booking.boundingBox())?.width ?? 0;
  if (info.project.name === "phone") expect(width).toBeGreaterThan(100);
  else expect(width).toBeLessThan(50);
  await booking.click();
  await sheet.getByLabel("Delivery number").fill("88213");
  await sheet.getByRole("combobox", { name: "Time" }).selectOption("fcfs");
  await expect(sheet.getByLabel("Closes")).toHaveValue("");
  await sheet.getByLabel("Closes").fill("2099-01-01T15:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(last).toContainText("Delivery number");
  await expect(last).toContainText("First come, first served");
  await last.getByRole("button", { name: "Copy delivery number 88213" }).click();
  await expect(last.getByRole("status").first()).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("88213");

  await last.getByRole("button", { name: "Edit times and notes Memphis" }).click();
  await sheet.getByLabel("Driver notes").fill("Back in on the north side");
  // Somebody else changes it while the form is open.
  const trip = await meanwhile("GET", `trips/${own.trips.late}`);
  const id = trip.stops.at(-1).id;
  await meanwhile("PATCH", `trips/${own.trips.late}/stops/${id}`, { notes: "Gate 9" });
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Someone else changed this stop");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(last).toContainText("Gate 9", { timeout: 15_000 });

  await last.getByRole("button", { name: "Add document Memphis" }).click();
  await sheet.getByLabel("PDF or page images").setInputFiles({
    name: "pod.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await sheet.getByRole("button", { name: "Add" }).click();
  await expect(last).toContainText("Proof of delivery");
  await page.goto(`/loads/${own.loads.late}`);
  await expect(page.locator("main")).toContainText("Proof of delivery");
});

test("a driver has the next stop open, and corrects its ETA but not what the office says", async ({
  page,
}) => {
  const own = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${own.driver}`, { principalId }),
  );
  await signIn(page, username, `/trips/${own.trips.late}`);
  const stops = page.getByRole("region", { name: "Stops" });
  await expect(stops.getByRole("button", { name: /^Deliver/ })).toHaveAttribute("aria-expanded", "true");
  await expect(stops.getByRole("button", { name: /^Picked up/ })).toHaveAttribute("aria-expanded", "false");
  await expect(stops.getByRole("button", { name: /^Edit appointment|^Skip/ })).toHaveCount(0);
  await stops.getByRole("button", { name: "Edit times Memphis" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByLabel("Driver notes")).toHaveCount(0);
  await sheet.getByLabel(/^ETA/).fill("2099-01-01T15:00");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(stops).toContainText("2099");
  await stops.getByRole("button", { name: "Add document Memphis" }).click();
  await sheet.getByLabel("PDF or page images").setInputFiles({
    name: "pod.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await sheet.getByRole("button", { name: "Add" }).click();
  await expect(stops).toContainText("Proof of delivery");
});

test("a trip to the shop needs no load", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.shop}`);
  await heading(page, "Not dispatched, Eight drive tires");
  await expect(page.locator("main")).toContainText("LoadNone");
});

test("a check call and an arrival are saved, and every open page follows", async ({ page, context }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.rolling}`);
  await heading(page, "En route to Amarillo");
  const other = await context.newPage();
  await other.goto("/trips");
  await expect(mine(other, "118").first()).toContainText("En route to Amarillo");

  await page.getByRole("button", { name: "Log check call" }).click();
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("Delayed");
  await page.getByLabel("Reason").selectOption("Weather");
  await page.getByLabel("Location").fill("Childress, TX");
  await page.getByRole("button", { name: "Save check call" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("weather, Childress, TX");

  await page.getByRole("button", { name: "Arrived in Amarillo" }).click();
  await page.getByRole("button", { name: "Save as arrived" }).click();
  await heading(page, /^At Amarillo for|^In Amarillo for/);
  await expect(mine(other, "118").first()).toContainText("In Amarillo for", { timeout: 15_000 });
});

test("an arrival recorded meanwhile does not turn the open form into a departure", async ({ page }) => {
  const own = await makeWorld(SERVER, token);
  const client = createClient({ baseUrl: SERVER, auth: token });
  await signIn(page, await someone("dispatcher"), `/trips/${own.trips.late}`);
  await page.getByRole("button", { name: "Arrived in Memphis" }).click();
  const stop = (await client.trips.stops(own.trips.late)).items.at(-1)?.id ?? "";
  await client.trips.updateStop(own.trips.late, stop, { actualArrival: at(-0.5) });
  await expect(page.getByRole("dialog")).toContainText("Recorded in the meantime", { timeout: 15_000 });
  await page.getByRole("button", { name: "Save as arrived" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = (await client.trips.stops(own.trips.late)).items.at(-1);
  expect(after?.actualArrival).toBeTruthy();
  expect(after?.actualDeparture).toBeNull();
});

test("closing a form gives the keyboard back to the button that opened it", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.late}`);
  const opener = page.getByRole("button", { name: "Log check call" });
  await opener.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(opener).toBeFocused();
});

test("the map says so when trips can't be read, and doesn't call trucks idle", async ({ page }) => {
  await page.route(/\/v1\/trips\?/, (route) =>
    route.fulfill({
      status: 403,
      headers: { "access-control-allow-origin": "*" },
      json: { title: "No", status: 403 },
    }),
  );
  await signIn(page, await someone("dispatcher"), "/map");
  await expect(page.getByText("Trips unavailable: showing positions only.")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Not rolling|No driver/)).toHaveCount(0);
});

test("a change made elsewhere shows without a reload", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.late}`);
  await heading(page, "35 min late to Memphis");
  await page.waitForTimeout(1000); // the stream opens after the page
  const client = createClient({ baseUrl: SERVER, auth: token });
  const stops = (await client.trips.stops(world.trips.late)).items;
  await client.trips.updateStop(world.trips.late, stops.at(-1)?.id ?? "", { eta: at(3) });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/^(1h 5\d|2h).* late to Memphis/, {
    timeout: 15_000,
  });
});

test("a check call can carry the driver's hours, which the page then goes by", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.loading}`);
  await page.getByRole("button", { name: "Log check call" }).click();
  await page.getByText("Driver hours remaining").click();
  // Saying only what the log shows isn't enough, and is never dropped without a word.
  await page.getByLabel("Duty status").selectOption("Sleeper berth");
  await page.getByRole("button", { name: "Save check call" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByLabel("Duty status").selectOption("On duty");
  await page.getByLabel("Driving", { exact: true }).fill("12");
  expect(
    await page.getByLabel("Driving", { exact: true }).evaluate((e: HTMLInputElement) => e.validationMessage),
  ).toBe("At most 11:00");
  await page.getByLabel("Driving", { exact: true }).fill("3:15");
  await page.getByLabel("Window").fill("6");
  await page.getByRole("button", { name: "Save check call" }).click();
  await expect(page.getByRole("dialog")).toBeVisible(); // the week is still missing
  await page.getByLabel("Week", { exact: true }).fill("40:30");
  await page.getByRole("button", { name: "Save check call" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("dl").first()).toContainText(/3h 1[45]m/, { timeout: 15_000 });
});

test("hours carry on while the truck is parked, and can be corrected", async ({ page }) => {
  const tag = crypto.randomUUID().slice(0, 6);
  const driver = await meanwhile("POST", "drivers", { name: `Parked ${tag}` });
  const truck = await meanwhile("POST", "trucks", { unitNumber: `P-${tag}` });
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id], effectiveAt: at(-12) });
  await meanwhile("POST", "hos/hours", {
    driverId: driver.id,
    asOf: at(-11.5),
    status: "driving",
    driveMinutes: 60,
    windowMinutes: 120,
    cycleMinutes: 1800,
  });
  await world.parked(truck.id, 11);
  await signIn(page, await someone("dispatcher"), `/fleet/drivers/${driver.id}`);
  const card = page
    .locator(".card")
    .filter({ has: page.getByRole("heading", { name: "Hours", exact: true }) });
  await expect(card).toContainText("Drive time left11h");
  await expect(card).toContainText(/Estimated\. Truck seen/);
  await expect(card).toContainText(/Parked .* to .*, counted as a 10-hour rest\./);
  await expect(card.getByRole("button", { name: /duty/ })).toHaveCount(0);
  // Hours that are typed start empty, whatever was entered before.
  await card.getByRole("button", { name: "Enter hours" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Duty status")).toHaveValue("");
  await form.getByLabel("Duty status").selectOption("On duty");
  await form.getByLabel("Driving", { exact: true }).fill("4:20");
  await form.getByLabel("Window").fill("9");
  await form.getByLabel("Week", { exact: true }).fill("40");
  await form.getByRole("button", { name: "Save hours" }).click();
  await expect(form).toHaveCount(0);
  await expect(card).toContainText(/Drive time left4h (20|19)m/);
  await expect(card).not.toContainText("counted as a 10-hour rest");
});

test("an entered rest that the truck was driven through is said, and can be put right", async ({ page }) => {
  // Such an entry needs positions that came in late, so here the server's answer is put in place.
  const sent: object[] = [];
  await page.route(
    (url) => url.pathname === "/v1/hos/available",
    async (route) => {
      const answer = await route.fetch();
      const all = await answer.json();
      for (const item of all.items)
        Object.assign(item, {
          entered: { ...item.entered, asOf: at(-2), restingSince: at(-30) },
          restBroken: true,
          estimate: { seenAt: at(0), rests: [{ from: at(-70), to: at(-35) }], parked: null },
        });
      await route.fulfill({ response: answer, json: all });
    },
  );
  await page.route(
    (url) => url.pathname === "/v1/hos/hours",
    (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      sent.push(route.request().postDataJSON());
      return route.fulfill({
        status: 409,
        headers: { "access-control-allow-origin": "http://localhost:4173" },
        contentType: "application/problem+json",
        json: { type: "about:blank", title: "Conflict", status: 409, detail: "Not now." },
      });
    },
  );
  const trip = await meanwhile("GET", `trips/${world.trips.loading}`);
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const card = page
    .locator(".card")
    .filter({ has: page.getByRole("heading", { name: "Hours", exact: true }) });
  await expect(card).toContainText(/Truck driven after rest began/);
  await expect(card).toContainText(/\(35h\), counted as a 34-hour restart\./);
  await card.getByRole("button", { name: "Enter hours" }).click();
  const form = page.getByRole("dialog");
  await expect(form.getByLabel("Resting since")).toHaveCount(0);
  await form.getByLabel("Duty status").selectOption("Off duty");
  await form.getByLabel("Driving", { exact: true }).fill("4:20");
  await form.getByLabel("Window").fill("9");
  await form.getByLabel("Week", { exact: true }).fill("40");
  // Never carried over from the entry before.
  await expect(form.getByLabel("Resting since")).toHaveValue("");
  await form.getByLabel("Resting since").fill("2026-01-05T20:30");
  await form.getByRole("button", { name: "Save hours" }).click();
  await expect(form.getByRole("alert")).toContainText("Not now.");
  expect(sent).toEqual([
    {
      driverId: trip.drivers[0].id,
      status: "off_duty",
      driveMinutes: 260,
      windowMinutes: 540,
      cycleMinutes: 2400,
      restingSince: new Date("2026-01-05T20:30").toISOString(),
    },
  ]);
});

test("a driver between trips sees their own hours", async ({ page }) => {
  const driver = await meanwhile("POST", "drivers", { name: "Between Trips" });
  await meanwhile("POST", "hos/hours", {
    driverId: driver.id,
    status: "on_duty",
    driveMinutes: 260,
    windowMinutes: 540,
    cycleMinutes: 2400,
  });
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  await signIn(page, username, "/trips");
  await expect(page.getByText("No trips assigned.")).toBeVisible();
  const card = page
    .locator(".card")
    .filter({ has: page.getByRole("heading", { name: "Hours", exact: true }) });
  await expect(card).toContainText(/Drive time left4h (20|19)m/);
});

test("the menu counts what waits, and the page lists as many", async ({ page }, info) => {
  await signIn(page, await someone("dispatcher"), "/trips");
  const count = page.getByRole("link", { name: /^Trips \d+\+? to look at$/ }).filter({ visible: true });
  await expect(count).toBeVisible();
  // It stands level with its name, or on the icon where the menu lies along the bottom.
  if (info.project.name === "desktop") {
    const middle = async (part: Locator) => {
      const { y, height } = (await part.boundingBox()) ?? { y: Number.NaN, height: 0 };
      return y + height / 2;
    };
    const off = (await middle(count.locator(".count"))) - (await middle(count.locator(".name")));
    expect(Math.abs(off)).toBeLessThan(1.5);
  }
  // The menu's number, less than 100 in a world this size, is the page's.
  const needs = page.getByRole("heading", { name: /^\d+ needs? attention$/ });
  await expect(needs).toBeVisible();
  await expect(async () => {
    const [inMenu, onPage] = [await count.innerText(), await needs.innerText()].map(
      (s) => /\d+/.exec(s)?.[0],
    );
    expect(Number(inMenu)).toBe(Math.min(99, Number(onPage)));
  }).toPass();
});

test("all trips can be searched, and the address keeps the search", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/trips/all");
  await page.getByLabel("Search").fill(`L-10485-${world.tag}`);
  await expect(page).toHaveURL(/q=L-10485/);
  await expect(page.getByRole("row")).toHaveCount(2); // the headings, and the one trip
  await expect(page.getByRole("link", { name: `T-2294-${world.tag}` })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Search")).toHaveValue(`L-10485-${world.tag}`);
  await expect(page.getByRole("row")).toHaveCount(2);
  await page.getByLabel("Search").fill("no such thing anywhere");
  await expect(page.getByText("No trips found.")).toBeVisible();
  // The tab clears the search, and it stays cleared.
  await page.getByRole("link", { name: "All trips" }).click();
  await expect(page.getByLabel("Search")).toHaveValue("");
  await page.waitForTimeout(600);
  await expect(page).toHaveURL(/\/trips\/all$/);
});

test("a truck's quiet tablet is told apart from its trip, on a trip or parked", async ({ page }) => {
  // The server waits an hour at least before it says so, so here its answer is put in place.
  const seen = new Date(Date.now() - 5 * 3_600_000).toISOString();
  const truckId = (await meanwhile("GET", `trips/${world.trips.late}`)).truck.id;
  const quiet = (id: string, number: string, related: object[], facts: object) => ({
    kind: "tablet_silent",
    key: `tablet_silent:${id}`,
    urgency: "today",
    section: "trips",
    dueAt: seen,
    subject: { type: "device", id, label: `Cab ${number}` },
    related: [{ type: "truck", id: truckId, label: number }, ...related],
    facts,
    fixes: ["devices.revoke"],
  });
  await page.route(/\/v1\/attention\?.*section=trips/, async (route) => {
    // The list comes in parts, more of them the more the other tests have made.
    if (route.request().url().includes("cursor=")) return route.fallback();
    const answer = await route.fetch();
    const body = await answer.json();
    const items = [
      quiet("d1", "701", [{ type: "trip", id: world.trips.late, label: "TR-9" }], {
        tabletSeenAt: seen,
        tabletOnPower: true,
        tabletBatteryPercent: 80,
        tabletUnsent: 2,
      }),
      quiet("d2", "702", [], { tabletSeenAt: null }),
    ];
    return route.fulfill({ response: answer, json: { ...body, items: [...items, ...body.items] } });
  });
  await signIn(page, await someone("owner"), "/trips");
  const working = page.getByRole("listitem").filter({ hasText: "truck 701's tablet for 5h" });
  await expect(working).toContainText("Cab 701: last on power, battery 80%, 2 unsent.", { timeout: 20_000 });
  await expect(working.getByRole("button").first()).toBeVisible();
  const parked = page.getByRole("link", { name: "No contact from truck 702's tablet since it was paired" });
  await expect(parked).toHaveAttribute("href", "/settings/tablets");
  await working.getByRole("link", { name: /701/ }).click();
  await expect(page).toHaveURL(new RegExp(`/trips/${world.trips.late}$`));
});

test("the week and all trips look further", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/trips/week");
  await expect(page.getByRole("row").filter({ hasText: `114-${world.tag}` })).toContainText(
    "Memphis to Dallas",
  );
  await page.getByRole("link", { name: "Earlier" }).click();
  await expect(page).toHaveURL(/from=/);
  await expect(page.getByRole("link", { name: "Earlier" })).toBeFocused();
  await expect(page.getByRole("columnheader")).toHaveCount(8);
  await page.getByRole("link", { name: "All trips" }).click();
  await page.getByRole("combobox", { name: "Status", exact: true }).selectOption("Not dispatched");
  await expect(page).toHaveURL(/status=assigned/);
  await expect(page.getByRole("table")).toContainText("Not dispatched");
});

test("the map lists trucks by what needs attention, and places them", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => /Content Security|Map:/.test(m.text()) && problems.push(m.text()));
  await signIn(page, await someone("dispatcher"), "/map");
  const row = page
    .getByRole("region", { name: "Needs attention" })
    .getByRole("button", { name: `114-${world.tag}` });
  await row.click();
  await expect(row).toHaveAttribute("aria-pressed", "true");
  const map = page.getByRole("region", { name: "Map of trucks" });
  await expect(map.getByRole("button", { name: new RegExp(`^Truck 114-${world.tag},`) })).toBeVisible();
  await expect(map.getByRole("img", { name: "Memphis" })).toBeVisible();
  await expect(map.locator("canvas")).toBeVisible();
  await expect(page.getByText("Map background unavailable.")).toHaveCount(0);
  await page.getByRole("link", { name: /Open trip/ }).click();
  await expect(page).toHaveURL(new RegExp(`/trips/${world.trips.late}`));
  expect(problems).toEqual([]);
});

test("the map still places trucks when its background can't be read", async ({ page, context }) => {
  await context.route("https://tiles.openfreemap.org/**", (route) => route.abort());
  await signIn(page, await someone("dispatcher"), "/map");
  await expect(page.getByText("Map background unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^Truck 114-${world.tag},`) })).toBeAttached();
});

test("someone who only reads trips sees no way to change one, and isn't told all is well", async ({
  page,
}) => {
  await signIn(page, await someone("billing"), `/trips/${world.trips.late}`);
  await heading(page, /late to Memphis/);
  await expect(page.getByRole("button", { name: /check call|Arrived|Dispatch/ })).toHaveCount(0);
  await page.goto("/trips");
  await expect(page.getByRole("heading", { name: "At risk" })).toBeVisible();
  await expect(page.getByText("No late, delayed or waiting trips.")).toHaveCount(0);
  await expect(mine(page, "T-2291").first()).toContainText(/^\d+ ?(min|h)\b.* late to Memphis/);
});

test("a change made before the live updates have started shows once they do", async ({ page }) => {
  const own = await equipment();
  let open = () => {};
  const waits = new Promise<void>((done) => {
    open = done;
  });
  await page.route(/\/v1\/events\/stream/, async (route) => {
    await waits;
    await route.continue();
  });
  await signIn(page, await someone("fleet_manager"), `/fleet/drivers/${own.driver.id}`);
  await heading(page, own.driver.name);
  await page.waitForTimeout(1_500);
  await meanwhile("PATCH", `drivers/${own.driver.id}`, { name: `Renamed ${own.tag}` });
  open();
  await heading(page, `Renamed ${own.tag}`);
});

test("shows the trips it last read when it opens offline, and forgets them at sign-out", async ({
  page,
  context,
}) => {
  // It waits out the app's own time limits, which leaves a busy machine too little of the usual time.
  test.slow();
  await signIn(page, await someone("dispatcher"), "/trips");
  await expect(mine(page, "T-2291").first()).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await page.reload();
  await expect(mine(page, "T-2291").first()).toBeVisible();
  const copies = () =>
    page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          const opening = indexedDB.open("olliefms", 1);
          opening.onsuccess = () => {
            const asked = opening.result.transaction("kept").objectStore("kept").count();
            asked.onsuccess = () => {
              opening.result.close();
              resolve(asked.result);
            };
          };
        }),
    );
  // As when a phone puts the page away.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(copies).toBe(1);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("You're offline.")).toBeVisible();
  await expect(mine(page, "T-2291").first()).toBeVisible();
  await page.goto(`/trips/${world.trips.late}`);
  await heading(page, "35 min late to Memphis");
  // Still there once the app has given up reading it.
  await page.waitForTimeout(9_000);
  await heading(page, "35 min late to Memphis");
  await context.setOffline(false);
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signedOut(page);
  expect(await copies()).toBe(0);
});

test("a driver sees that a trip starts at the end of one they can't open", async ({ page }) => {
  const own = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  await meanwhile("PATCH", `trips/${own.trips.late}`, { previousTripId: own.trips.rolling });
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${own.driver}`, { principalId }),
  );
  await signIn(page, username, `/trips/${own.trips.late}`);
  const steps = page.getByRole("region", { name: "Stops" }).getByRole("listitem");
  await expect(steps.nth(0)).toContainText("From Panhandle Supply");
  await expect(steps.nth(1)).toContainText("Empty, 40 miles");
  await expect(page.locator("main")).not.toContainText(/T-2294|Previous trip$|Suggested/);
  await expect(page.getByRole("link", { name: "Open", exact: true })).toHaveCount(0);
});

test("a driver gets each stop's address, way in and phone numbers, and their own truck on the map", async ({
  page,
}) => {
  const own = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  const trip = await meanwhile("GET", `trips/${own.trips.late}`);
  const next = trip.stops.at(-1).facility;
  await meanwhile("PATCH", `facilities/${next.id}`, {
    notes: "Slow payer",
    driverInstructions: "Check in at Gate C",
    contacts: [
      { name: "Shipping desk", phone: "901-555-0100", forDrivers: true },
      { name: "Pat Lee", phone: "901-555-0199" },
    ],
  });
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${own.driver}`, { principalId }),
  );
  // Where the truck was before the trip had this driver isn't theirs to see.
  await own.seenNow();
  await signIn(page, username, "/map");
  const main = page.locator("main");
  await expect(main).toContainText("35 min late to Memphis");
  await expect(main.getByRole("link", { name: /^1 Dock Road, Memphis, TN/ })).toHaveAttribute(
    "href",
    /1%20Dock%20Road/,
  );
  await expect(main.getByText("Check in at Gate C")).toBeVisible();
  await expect(main.getByRole("link", { name: "901-555-0100" })).toHaveAttribute("href", "tel:9015550100");
  await expect(main).not.toContainText(/Slow payer|Pat Lee|Needs attention|118-/);
  await expect(page.getByLabel(`Truck 114-${own.tag}`)).toBeVisible();
  await expect(main).toContainText("Truck seen");
  await main.getByRole("link", { name: /^Open trip/ }).click();
  await expect(page.getByRole("region", { name: "Stops" }).getByText("Check in at Gate C")).toBeVisible();
});

test("somebody who sees every trip but only their own truck gets their own on the map", async ({ page }) => {
  const own = await makeWorld(SERVER, token);
  const username = await someone(["trips:read", "stops:read"], (principalId) =>
    meanwhile("PATCH", `drivers/${own.driver}`, { principalId }),
  );
  await own.seenNow();
  await signIn(page, username, "/map");
  await expect(page.getByRole("link", { name: `Open trip T-2291-${own.tag}` })).toBeVisible();
  await page.goto(`/trips/${own.trips.rolling}`);
  await expect(page.getByText("En route", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/No position reported/);
});

test("a driver opens on their own trip, not on the fleet's trucks", async ({ page }) => {
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${world.driver}`, { principalId }),
  );
  // One that is delivered but not closed yet started first, and is neither the present trip nor the next.
  await page.route(/\/v1\/trips\?/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    const [one] = body.items;
    const left = "2020-01-01T12:00:00.000Z";
    const stops = one?.stops.map((stop: object) => ({ ...stop, actualArrival: left, actualDeparture: left }));
    if (one)
      body.items.push({ ...one, id: crypto.randomUUID(), tripNumber: "T-DONE", status: "delivered", stops });
    await route.fulfill({ response, json: body });
  });
  await signIn(page, username, "/trips");
  await heading(page, "Your trips");
  await expect(page.getByRole("heading", { name: "35 min late to Memphis" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Stops" })).toContainText("Memphis");
  await expect(page.getByRole("region", { name: "Next" })).toContainText("Memphis to Dallas");
  await expect(page.getByRole("region", { name: "Next" })).not.toContainText("T-DONE");
  await expect(page.getByRole("region", { name: "Delivered" })).toContainText("T-DONE");
  await expect(page.getByText("Trucks today")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Week" })).toHaveCount(0);
  await page.getByRole("link", { name: "Pay", exact: true }).click();
  await heading(page, "Your pay");
});

test("a trip's map follows the road once the server finds it, and credits who found it", async ({ page }) => {
  let asked = 0;
  await page.route(`**/v1/trips/${world.trips.late}/route`, async (route) => {
    asked += 1;
    const response = await route.fetch();
    const was = await response.json();
    const waiting = asked === 1;
    const legs = was.legs.map((leg: { driven: unknown; ahead: unknown }) => ({
      ...leg,
      kind: waiting ? "straight" : "road",
      issue: waiting ? "waiting" : null,
    }));
    await route.fulfill({
      response,
      json: {
        ...was,
        legs,
        provider: "openrouteservice",
        status: waiting ? "pending" : "ready",
        attribution: waiting
          ? null
          : "© openrouteservice.org by HeiGIT | Map data © OpenStreetMap contributors",
        truck: waiting
          ? null
          : {
              recordedAt: new Date().toISOString(),
              onRoute: true,
              milesFromRoute: 0,
              milesToNextStop: 175.4,
            },
      },
    });
  });
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.late}`);
  const card = page.locator(".card.flush").filter({ has: page.getByRole("region", { name: /^Map of/ }) });
  await expect(card).toContainText("Finding the route…");
  await expect(card).toContainText("Memphis · 175 mi", { timeout: 15_000 });
  await expect(card).not.toContainText("Dashed");
  await expect(card).toContainText("© openrouteservice.org by HeiGIT");
  await expect(card.getByRole("img", { name: "Memphis" })).toBeVisible();
  await expect(card).toContainText(/ETA (\w{3}, \w{3} \d+, )?\d+:\d\d [ap]m/);
  // The larger map opens on this truck alone, with the same words, and what it does next.
  await card.getByRole("link", { name: "Open live map" }).click();
  const pane = page.getByRole("region", { name: `Truck 114-${world.tag}` });
  await expect(pane).toContainText(/late to Memphis.*175 mi/);
  await expect(pane.getByRole("link", { name: `T-2305-${world.tag}` })).toBeVisible();
  const map = page.getByRole("region", { name: "Map of trucks" });
  const pins = map.locator("button.pin");
  await expect(pins).toHaveCount(1);
  await expect(map.getByRole("img", { name: "Memphis" })).toHaveCount(1);
  await expect(map.getByRole("link", { name: /openrouteservice/ })).toBeVisible();
  await pane.getByRole("button", { name: "Show all trucks" }).click();
  await expect(pane).toHaveCount(0);
  await expect(page.getByRole("button", { name: `114-${world.tag}` }).first()).toBeFocused();
  await expect.poll(() => pins.count()).toBeGreaterThan(1);
});

test("a short trip fills its map, the small one and the large one", async ({ page }) => {
  const [from, to] = [
    [-96.93, 32.86],
    [-97.31, 32.97],
  ] as const;
  const near = (trip: { id: string; stops: { facility: object }[] }) => {
    const stops = trip.stops.map((stop, i) => {
      const [lng, lat] = i ? to : from;
      return { ...stop, facility: { ...stop.facility, lat, lng } };
    });
    return { ...trip, stops };
  };
  const { trips } = world;
  // What others do to other trips is not this one's.
  await page.route("**/v1/events/stream*", (route) => route.abort());
  await page.route(/\/v1\/(trips|positions\/latest)(\/[^/]+)?(\/route)?(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const response = await route.fetch();
    const body = await response.json();
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/route") && path.includes(trips.late))
      for (const leg of body.legs) {
        leg.driven = null;
        leg.ahead = { type: "LineString", coordinates: [from, to] };
        leg.progress = "ahead";
        body.truck = null;
      }
    else if (path.endsWith("/latest"))
      for (const { position } of body.items) [position.lng, position.lat] = from;
    else if (path.endsWith("/trips"))
      body.items = body.items.filter(({ id }: { id: string }) => id === trips.late).map(near);
    else if (path.endsWith(trips.late)) return route.fulfill({ response, json: near(body) });
    await route.fulfill({ response, json: body });
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trips.late}`);
  const fills = async (map: Locator) =>
    expect(async () => {
      const [all, a, b] = await Promise.all([
        map.boundingBox(),
        map.locator(".place", { hasText: "Dallas" }).first().boundingBox(),
        map.locator(".place", { hasText: "Memphis" }).boundingBox(),
      ]);
      if (!all || !a || !b) throw new Error("Not drawn yet");
      expect(Math.abs(a.x - b.x) / all.width).toBeGreaterThan(0.4);
    }).toPass({ timeout: 15_000 });
  await fills(page.getByRole("region", { name: /^Map of/ }));
  await page.getByRole("link", { name: "Open live map" }).click();
  await fills(page.getByRole("region", { name: "Map of trucks" }));
});

test("a truck that never said where it is isn't looked for in silence", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/map?truck=nowhere");
  const pane = page.getByRole("region", { name: "Truck without a position" });
  await expect(pane).toContainText("No position reported");
  await pane.getByRole("button", { name: "Show all trucks" }).click();
  await expect(page).toHaveURL(/\/map$/);
});

test("a load has a map of its own, dashed where the road isn't known", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.late}`);
  const map = page.getByRole("region", { name: /^Map of L-10482/ });
  await expect(map.getByRole("img", { name: "Dallas" })).toBeVisible();
  await expect(map.getByRole("img", { name: "Memphis" })).toBeVisible();
  await expect(page.getByText("Dashed: straight line")).toBeVisible();
});

test("a trip under way says so when its trailer isn't hooked", async ({ page }) => {
  const tag = crypto.randomUUID().slice(0, 6);
  const [planned, other] = await Promise.all(
    ["A", "B"].map((letter) =>
      meanwhile("POST", "trailers", { unitNumber: `${letter}-${tag}`, type: "dry_van" }),
    ),
  );
  const truck = await meanwhile("POST", "trucks", { unitNumber: `TR-${tag}` });
  const driver = await meanwhile("POST", "drivers", { name: `Terry ${tag}` });
  const yard = await meanwhile("POST", "facilities", {
    name: `Yard ${tag}`,
    address: { line1: "1 Dock Road", city: "Dallas", state: "TX" },
  });
  const trip = await meanwhile("POST", "trips", {
    truckId: truck.id,
    driverId: driver.id,
    trailerIds: [planned.id],
    stops: [{ kind: "fuel", facilityId: yard.id, timezone: "America/Chicago" }],
  });
  await signIn(page, await someone("dispatcher"), `/trips/${trip.id}`);
  const card = page.locator("section", { has: page.getByRole("heading", { name: "Assignment" }) });
  await expect(card).toContainText(`A-${tag}`);
  // Before it leaves, the truck may still pull the trailer of the trip before.
  await expect(card).not.toContainText("hooked");
  await meanwhile("PUT", `trips/${trip.id}/dispatch`, {});
  await expect(card).toContainText(`A-${tag} not hooked`, { timeout: 15_000 });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [other.id] });
  await expect(card).toContainText(`A-${tag} not hooked, B-${tag} is`, { timeout: 15_000 });
  await meanwhile("PUT", `trucks/${truck.id}/trailers`, { trailerIds: [planned.id] });
  await expect(card).not.toContainText("hooked", { timeout: 15_000 });
});

/** A dispatched trip that made each stop at so many minutes from now, and stayed so many. */
async function shortTrip(gear: Awaited<ReturnType<typeof equipment>>, made: [string, number, number][]) {
  const places = await Promise.all(
    made.map(([city]) =>
      meanwhile("POST", "facilities", {
        name: `${city} ${gear.tag}`,
        address: { line1: "1 Dock Road", city, state: "TX" },
      }),
    ),
  );
  const { id } = await meanwhile("POST", "trips", {
    truckId: gear.truck.id,
    driverId: gear.driver.id,
    stops: made.map(([, came], i) => ({
      kind: "terminal",
      facilityId: places[i]?.id,
      timezone: "America/Chicago",
      appointmentStart: at((came + 3) / 60),
    })),
  });
  await meanwhile("PUT", `trips/${id}/dispatch`);
  const { items } = await meanwhile("GET", `trips/${id}/stops`);
  for (const [i, [, came, stayed]] of made.entries())
    if (came < 0)
      await meanwhile("PATCH", `trips/${id}/stops/${items[i].id}`, {
        actualArrival: at(came / 60),
        ...(came + stayed <= 0 && { actualDeparture: at((came + stayed) / 60) }),
      });
  return id;
}

test("stops minutes apart are one block on the day's line, not a pile", async ({ page }) => {
  const [test, local] = [await equipment(), await equipment()];
  await meanwhile(
    "PUT",
    `trips/${await shortTrip(test, [
      ["Allen", -47, 7],
      ["Plano", -33, 6],
      ["Allen", -22, 6],
    ])}/completion`,
  );
  await shortTrip(test, [
    ["Frisco", -16, 10],
    ["Sheridan", 420, 30],
  ]);
  // A day of deliveries around town, half an hour each.
  await shortTrip(
    local,
    Array.from({ length: 8 }, (_, i) => [
      ["Allen", "Plano", "Frisco", "Irving"][i % 4] ?? "",
      -290 + i * 60,
      30,
    ]),
  );
  await signIn(page, await someone("dispatcher"), "/trips");
  const row = (tag: string) => page.locator(".lanes > li").filter({ hasText: tag });
  await expect(row(test.tag).locator(".several")).toHaveAttribute(
    "title",
    /^Allen\b.*, .+\nTo Plano, .+\nPlano, .+\nTo Allen\b.*, .+\nAllen\b.*, [^\n]+$/,
  );
  await expect(row(local.tag).locator(".seg.stop").first()).toBeVisible();
  // What one trip draws never lies over the rest of it.
  for (const tag of [test.tag, local.tag]) {
    const drawn = await row(tag)
      .locator(".bars")
      .evaluateAll((bars) =>
        bars.map((bar) =>
          [...bar.querySelectorAll(".seg")].map((seg) => {
            const { left, right } = seg.getBoundingClientRect();
            return { left, right };
          }),
        ),
      );
    for (const bar of drawn)
      for (const [i, { left }] of bar.entries())
        if (i) expect(left).toBeGreaterThanOrEqual((bar[i - 1]?.right ?? 0) - 1);
  }
});
