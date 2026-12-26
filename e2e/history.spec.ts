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

const turn = (page: Page, to: string) =>
  page.getByRole("navigation", { name: "Pages of history" }).getByRole("button", { name: to });

test("shows a load's changes, a page at a time", async ({ page }) => {
  const load = world.loads.uncovered;
  for (let pieces = 1; pieces <= 52; pieces++)
    await meanwhile("PATCH", `loads/${load}`, { pieceCount: pieces });
  await signIn(page, await someone("dispatcher"), `/loads/${load}`);
  await page.getByRole("heading", { name: "History" }).click();
  await expect(entry(page, "51 → 52")).toBeVisible();
  await expect(entry(page, "Created")).toHaveCount(0);
  await turn(page, "Next").click();
  await expect(entry(page, "Created")).toBeVisible();
  await expect(turn(page, "Next")).toBeDisabled();
  await turn(page, "Previous").click();
  await expect(entry(page, "51 → 52")).toBeVisible();
});

test("asking for the next page isn't lost when something changes meanwhile", async ({ page }) => {
  const load = world.loads.uncovered;
  for (let pieces = 101; pieces <= 152; pieces++)
    await meanwhile("PATCH", `loads/${load}`, { pieceCount: pieces });
  // Only then does the page hear of changes.
  const live = page.waitForResponse((response) => new URL(response.url()).pathname === "/v1/events/stream");
  await signIn(page, await someone("dispatcher"), `/loads/${load}`);
  await live;
  await page.getByRole("heading", { name: "History" }).click();
  await expect(entry(page, "151 → 152")).toBeVisible();
  // The older ones are still on their way when somebody else's change has the list read again.
  let asked = 0;
  const changed = Promise.withResolvers<void>();
  await page.route(
    (url) => url.pathname === "/v1/events" && url.searchParams.has("cursor"),
    async (route) => {
      asked += 1;
      if (asked === 1) await changed.promise;
      await route.continue().catch(() => {});
    },
  );
  await turn(page, "Next").click();
  await expect.poll(() => asked).toBe(1);
  // The page hears of the change and reads the list again, from its start.
  const again = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === "/v1/events" && !url.searchParams.has("cursor");
  });
  await meanwhile("PATCH", `loads/${load}`, { pieceCount: 153 });
  await again;
  changed.resolve();
  await expect(entry(page, "101 → 102")).toBeVisible();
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
