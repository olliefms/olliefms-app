import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

// The list is a stand-in, which the service worker would answer for by itself.
test.use({ serviceWorkers: "block" });
let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
test.beforeEach(({ context }) => context.route("https://tiles.openfreemap.org/**", (route) => route.abort()));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** An install with these extensions, or with the example's own list. */
async function install(page: Page, extensions?: object[]) {
  const at = extensions ? "/extensions/list.json" : "/extensions/detention/extensions.json";
  await page.route("**/config.json", async (route) =>
    route.fulfill({ json: { ...(await (await route.fetch()).json()), extensions: at } }),
  );
  if (extensions) await page.route(`**${at}`, (route) => route.fulfill({ json: { format: 1, extensions } }));
}
const made = (id: string, places: string[], reads: string[] = []) => ({
  id,
  name: "Test page",
  publisher: "Acme",
  version: "3.1",
  url: `/extensions/${id}/index.html`,
  places,
  reads,
});

test("a trip shows the example, which follows the trip", async ({ page }) => {
  await install(page);
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.loading}`);
  const card = page.getByRole("region", { name: "Detention" });
  const inside = card.frameLocator("iframe");
  await expect(inside.getByRole("row").nth(1)).toContainText(/2h 3\dm so far/);
  await expect(inside.getByRole("row").nth(1)).toContainText(/3\d min$/);
  // As tall as what is in it, and in the app's own colors.
  await expect
    .poll(async () => {
      const height = (await card.locator("iframe").boundingBox())?.height ?? 0;
      return Math.abs(
        height - (await inside.locator("body").evaluate((body) => (body as HTMLElement).offsetHeight)),
      );
    })
    .toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  const { stops } = await meanwhile("GET", `trips/${world.trips.loading}`);
  await meanwhile("PATCH", `trips/${world.trips.loading}/stops/${stops[0].id}`, {
    actualDeparture: new Date().toISOString(),
  });
  await expect(inside.getByRole("row").nth(1)).not.toContainText("so far", { timeout: 20_000 });

  await page.goto("/about");
  await expect(page.getByText("Detention 1.0, by OllieFMS examples")).toBeVisible();
});

test("an extension is sealed off from the app and from what its list leaves out", async ({ page }) => {
  await install(page, [made("sealed", ["menu"], ["trips.list"])]);
  await page.route("**/extensions/sealed/index.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><body><pre></pre><script>
        const said = {};
        const attempt = (name, what) => { try { what(); said[name] = "got in"; } catch { said[name] = "refused"; } };
        attempt("own storage", () => localStorage.length);
        attempt("cookies", () => document.cookie);
        attempt("the app's page", () => parent.document.title);
        attempt("the app's storage", () => parent.localStorage.length);
        attempt("leaving", () => { top.location.href = "https://example.com/"; });
        addEventListener("message", (event) => {
          said.told = Object.keys(event.data).sort().join();
          const port = event.ports[0];
          const answers = {};
          port.onmessage = ({ data }) => {
            if (data.type !== "answer") return;
            said[data.id] = data.ok ? "ok" : data.error.code;
            document.querySelector("pre").textContent = JSON.stringify(said);
          };
          const read = (id, operation) => port.postMessage({ type: "read", id, operation, input: {} });
          read("me", "me.get"); read("loads", "loads.list"); read("trips", "trips.list");
          port.postMessage({ type: "open", path: "/settings" });
        });
      </script></body>`,
    }),
  );
  await signIn(page, await someone("dispatcher"), "/x/sealed");
  await heading(page, "Test page");
  const inside = page.frameLocator("iframe").locator("pre");
  await expect(inside).toContainText('"trips":"ok"');
  const said = JSON.parse(await inside.innerText());
  expect(said).toEqual({
    "own storage": "refused",
    cookies: "refused",
    "the app's page": "refused",
    "the app's storage": "refused",
    leaving: "refused",
    told: "colors,mode,place,radius,record,timeZone,type,version",
    me: "not-allowed",
    loads: "not-allowed",
    trips: "ok",
  });
  // Nor can it take away somebody who isn't in it.
  expect(new URL(page.url()).pathname).toBe("/x/sealed");
});

test("only who may do all of its reads is shown one", async ({ page }) => {
  await install(page, [made("books", ["menu", "trip"], ["accounting.accounts.list"])]);
  await signIn(page, await someone("dispatcher"), "/x/books");
  await heading(page, "Page not found");
  await expect(page.getByRole("link", { name: "Test page" })).toHaveCount(0);
  await page.goto(`/trips/${world.trips.late}`);
  await expect(page.getByRole("heading", { name: "Stops" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("a list with a mistake is not used, and About says why", async ({ page }) => {
  await install(page, [made("books", ["menu"], ["trips.update"])]);
  await signIn(page, await someone("owner"));
  await page.goto("/about");
  await expect(page.getByText(/"trips.update" in "reads" is not a server read/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Test page" })).toHaveCount(0);
});

test("one that never answers is said not to have opened", async ({ page }) => {
  await install(page, [made("silent", ["menu"])]);
  await page.route("**/extensions/silent/index.html", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Hello" }),
  );
  await signIn(page, await someone("dispatcher"), "/x/silent");
  await expect(page.getByRole("alert")).toContainText("Test page didn't open.", { timeout: 25_000 });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("iframe")).toBeVisible();
});

test("a path with a backslash is refused, and every other page still opens", async ({ request }) => {
  for (const path of ["/a%5cb", "/extensions%5cdetention%5cindex.html", "/extensions/detention%5cindex.html"])
    expect((await request.get(path)).status(), path).toBe(404);
  for (const path of ["/", "/trips/a", "/config.json"])
    expect((await request.get(path)).status(), path).toBe(200);
});
