import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { filed, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
test.beforeEach(({ context }) => context.route("https://tiles.openfreemap.org/**", (route) => route.abort()));

const history = (page: Page) =>
  page.getByRole("group").filter({ has: page.getByRole("heading", { name: "History" }) });
const entry = (page: Page, said: string | RegExp) =>
  history(page).getByRole("listitem").filter({ hasText: said });

test("shows who changed a trip, and follows what others change", async ({ page }) => {
  const trip = world.trips.waiting;
  await meanwhile("PATCH", `trips/${trip}`, { internalNotes: "Customer pays late" });
  await filed({ type: "bol", links: [{ kind: "trip", id: trip }] });
  await signIn(page, await someone("dispatcher"), `/trips/${trip}`);
  await page.getByRole("heading", { name: "History" }).click();
  await expect(entry(page, "Bill of lading added")).toContainText(/owner.* UTC/);
  await expect(entry(page, "Internal notes")).toContainText("None → Customer pays late");
  await expect(history(page).getByRole("listitem").last()).toContainText("Created");

  await meanwhile("PATCH", `trips/${trip}`, { internalNotes: "Pays on time now" });
  await expect(entry(page, "Pays on time now")).toContainText("Customer pays late → Pays on time now", {
    timeout: 15_000,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("shows a load's changes, more of them when asked", async ({ page }) => {
  const load = world.loads.uncovered;
  for (let pieces = 1; pieces <= 52; pieces++)
    await meanwhile("PATCH", `loads/${load}`, { pieceCount: pieces });
  await signIn(page, await someone("dispatcher"), `/loads/${load}`);
  await page.getByRole("heading", { name: "History" }).click();
  await expect(entry(page, "51 → 52")).toBeVisible();
  await expect(entry(page, "Created")).toHaveCount(0);
  await page.getByRole("button", { name: "Show earlier" }).click();
  await expect(entry(page, "Created")).toBeVisible();
  await expect(page.getByRole("button", { name: "Show earlier" })).toHaveCount(0);
});

test("a driver is shown no history", async ({ page }) => {
  await signIn(
    page,
    await someone("driver", (principalId) => meanwhile("PATCH", `drivers/${world.driver}`, { principalId })),
    `/trips/${world.trips.late}`,
  );
  await expect(page.getByRole("heading", { name: "Stops" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "History" })).toHaveCount(0);
});
