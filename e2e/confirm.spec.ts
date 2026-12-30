import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { button, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeEach(async ({ context }) => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
  await context.route("https://tiles.openfreemap.org/**", (route) => route.abort());
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));
const driver = () =>
  someone("driver", (principalId) => meanwhile("PATCH", `drivers/${world.driver}`, { principalId }));

test("a driver sees what changed, old beside new, and confirms it for the office to see", async ({
  page,
  browser,
}) => {
  const trip = world.trips.late;
  await signIn(page, await driver());
  await expect(page.getByRole("heading", { name: "Stops" })).toBeVisible();
  await expect(button(page, /^Got it/)).toHaveCount(0);

  // It arrives by itself: a driver is told by a notification.
  await meanwhile("PATCH", `trips/${trip}`, { notes: "Use the north gate" });
  const card = page.getByRole("region", { name: /changed$/ });
  await expect(card).toContainText("None → Use the north gate", { timeout: 20_000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  const office = await browser.newPage();
  await office.route("https://tiles.openfreemap.org/**", (route) => route.abort());
  await signIn(office, await someone("dispatcher"), `/trips/${trip}`);
  const standing = office.getByRole("region", { name: "Driver confirmations" });
  await expect(standing).toContainText("hasn't confirmed the changes");
  await expect(standing).toContainText("None → Use the north gate");

  await button(page, /^Got it/).click();
  await expect(card).toHaveCount(0);
  await office.reload();
  await expect(standing).toContainText(/ confirmed .* UTC/);
  await expect(standing).not.toContainText("hasn't");
  await office.close();
});

test("a change made while a driver reads another still waits", async ({ page }) => {
  const trip = world.trips.late;
  await meanwhile("PATCH", `trips/${trip}`, { notes: "Use the north gate" });
  await signIn(page, await driver());
  const card = page.getByRole("region", { name: /changed$/ });
  await expect(card).toContainText("north gate");
  await page.route("**/v1/me/trip-changes/*", async (route) => {
    await meanwhile("PATCH", `trips/${trip}`, { notes: "Use the south gate" });
    await route.continue();
  });
  await button(page, /^Got it/).click();
  await expect(card).toContainText("Use the north gate → Use the south gate");
});

test("a driver taken off a trip is told so, though they can't open it any more", async ({ page }) => {
  const trip = world.trips.late;
  const other = await meanwhile("POST", "drivers", { name: `Rosa Quist ${world.tag}` });
  await meanwhile("PATCH", `trips/${trip}`, { driverId: other.id });
  await signIn(page, await driver(), `/trips/${trip}`);
  await expect(page.getByRole("heading", { name: "Trip not found" })).toBeVisible();
  const card = page.getByRole("region", { name: /is no longer yours$/ });
  await expect(card).toBeVisible();
  await button(page, /^Got it/).click();
  await expect(card).toHaveCount(0);
});

test("the office marks a driver it told by phone", async ({ page }) => {
  const late = world.trips.late;
  await meanwhile("PATCH", `trips/${late}`, { notes: "Call ahead" });
  // The needs-attention list waits ten minutes before it says so.
  await page.route("**/v1/attention?*", async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    body.items = [
      {
        kind: "trip_unconfirmed",
        key: `trip_unconfirmed:${late}:${world.driver}`,
        section: "trips",
        urgency: "today",
        dueAt: null,
        subject: { type: "trip", id: late, label: "T" },
        related: [{ type: "driver", id: world.driver, label: "Marcus Bell" }],
        facts: { toConfirm: "changed", minutesWaiting: 12 },
        operations: ["trips.confirmFor"],
      },
    ];
    // A database with many trips has a second page, which would say it again.
    body.nextCursor = null;
    await route.fulfill({ response: answer, json: body });
  });
  await signIn(page, await someone("dispatcher"), "/trips");
  const row = page.getByRole("listitem").filter({ hasText: "Marcus Bell hasn't confirmed the changes" });
  await expect(row).toContainText("Waiting 12 min.");
  await row.getByRole("button", { name: "Mark confirmed" }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("None → Call ahead");
  await sheet.getByRole("button", { name: "Mark confirmed" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row).toHaveCount(0);

  await page.goto(`/trips/${late}`);
  await expect(page.getByRole("region", { name: "Driver confirmations" })).toContainText(
    "entered by the office",
  );
});

test("the office finds that a driver was told meanwhile, and closes the sheet", async ({ page }) => {
  const late = world.trips.late;
  await meanwhile("PATCH", `trips/${late}`, { notes: "Call ahead" });
  // Without the live updates, the page is as it was.
  await page.route("**/v1/events/stream*", (route) => route.abort());
  await signIn(page, await someone("dispatcher"), `/trips/${late}`);
  await expect(button(page, /^Mark confirmed/)).toBeVisible();
  const { planVersion } = await meanwhile("GET", `trips/${late}`);
  await meanwhile("PUT", `trips/${late}/confirmations/${world.driver}`, { version: planVersion });
  await button(page, /^Mark confirmed/).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toContainText("Already confirmed.");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole("heading", { name: "History" }).click();
  await expect(page.getByText("Driver marked as told of the changes")).toBeVisible();
});
