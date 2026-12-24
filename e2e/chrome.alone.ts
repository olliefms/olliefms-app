import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

// The company has one chrome module, which everybody gets at once. So this runs after all other tests, once.
const MODULE = "/extensions/one-line/chrome.json";
/** As whoever runs the server does it, with the settings of server.sh that the command needs. */
const operator = (...words: string[]) =>
  execFileSync("node", ["--import", "tsx", "src/cli/index.ts", "tenant", "chrome", ...words], {
    cwd: process.env.SERVER_DIR ?? "../olliefms-server",
    env: {
      DATABASE_URL: "postgres://olliefms:olliefms@localhost:5432/olliefms",
      PUBLIC_BASE_URL: SERVER,
      RP_ID: "localhost",
      AUTH_SECRET: "end-to-end-tests-only-end-to-end-tests-only",
      ...process.env,
    },
  });
const press = (page: Page, name: string) => button(page, name, true).click();
const bar = (page: Page) => page.locator('iframe[title="Page bar"]');
const named = async () => (await (await fetch(`${SERVER}/v1/brand`)).json()).chrome;

test.use({ serviceWorkers: "block" });
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  operator("remove");
  // Its last answer stays for a moment, which the next test would get.
  await expect.poll(named, { timeout: 15_000 }).toBeNull();
});

test("a company gets its own module, and its administrator turns it off and on", async ({
  page,
  browser,
}) => {
  test.slow();
  const owner = await someone("owner");
  const read = page.waitForResponse("**/v1/settings/chrome");
  await signIn(page, owner, "/settings/appearance");
  await read;
  await heading(page, "Appearance");
  await expect(page.getByRole("heading", { name: "Colors" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Custom layout" })).toHaveCount(0);

  operator("set", MODULE);
  await expect.poll(named, { timeout: 15_000 }).toBe(MODULE);
  await page.reload();
  await expect(bar(page)).toBeVisible();
  const card = page.getByRole("region", { name: "Custom layout" });
  await expect(card).toContainText("On, One-line bar 1.0 by OllieFMS examples");

  // Somebody who has never been here gets it with the page before sign-in, and so from their first page on.
  const theirs = await browser.newContext({ serviceWorkers: "block" });
  const other = await theirs.newPage();
  await signIn(other, await someone("dispatcher"), "/loads/all");
  await expect(bar(other)).toBeVisible();
  await theirs.close();

  // Another copy of the server that hasn't heard of it yet doesn't bring it back, not after a reload either.
  await page.route("**/v1/brand", (route) =>
    route.fulfill({
      json: { brand: null, theme: null, chrome: MODULE },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await card.getByRole("button", { name: "Turn off" }).click();
  await press(page, "Turn off");
  await expect(page.getByText("Custom layout turned off.")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  await heading(page, "Appearance");
  await expect(card).toContainText("Off");
  const again = page.waitForResponse("**/v1/brand");
  await page.evaluate(() => dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(1_000);
  await expect(bar(page)).toHaveCount(0);
  await page.unrouteAll();
  await again;
  expect((await meanwhile("GET", "settings/chrome")).chrome).toEqual({ path: MODULE, on: false });

  await card.getByRole("button", { name: "Turn on" }).click();
  await press(page, "Turn on");
  await expect(bar(page)).toBeVisible();
  await expect(card).toContainText("One-line bar 1.0");
});

test("another version takes over at once, and Back doesn't bring the old one back", async ({ page }) => {
  const version = (n: number) => `/extensions/made/${n}/chrome.json`;
  for (const n of [1, 2]) {
    const areas = { line: { url: "index.html", height: 40 } };
    const json = { format: 1, id: "made", name: "Acme bar", publisher: "Acme", version: `${n}`, areas };
    await page.route(`**${version(n)}`, (route) => route.fulfill({ json }));
    await page.route(`**/extensions/made/${n}/index.html`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><html lang="en"><title>x</title><button>Version ${n}</button><script>
          addEventListener("message", ({ ports: [port] }) => {
            port.onmessage = ({ data }) => data.type === "ping" && port.postMessage({ type: "pong" });
            port.postMessage({ type: "ready" });
          });
        </script></html>`,
      }),
    );
  }
  let now = 1;
  await page.route("**/v1/brand", (route) =>
    route.fulfill({
      json: { brand: null, theme: null, chrome: version(now) },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await signIn(page, await someone("dispatcher"), "/trips");
  const inside = page.frameLocator('iframe[title="Page bar"]').getByRole("button");
  await expect(inside).toHaveText("Version 1");
  await page.getByRole("link", { name: /^Loads/ }).click();
  await expect(page).toHaveURL(/\/loads/);
  await inside.focus();
  now = 2;
  // It asks every five minutes. This is the same, sooner.
  await page.evaluate(() => {
    const later = Date.now() + 6 * 60_000;
    Date.now = () => later;
    dispatchEvent(new Event("visibilitychange"));
  });
  await expect(inside).toHaveText("Version 2");
  // The keyboard was in the bar that went.
  await expect(page.locator("main")).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/\/trips/);
  await expect(inside).toHaveText("Version 2");
});
