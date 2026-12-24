import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

// The description is a stand-in, which the service worker would answer for by itself.
test.use({ serviceWorkers: "block" });
let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
test.beforeEach(({ context }) => context.route("https://tiles.openfreemap.org/**", (route) => route.abort()));
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const EXAMPLE = "/extensions/one-line/chrome.json";
const MADE = "/extensions/made/chrome.json";
const install = (page: Page, chrome: string) =>
  page.route("**/config.json", async (route) =>
    route.fulfill({ json: { ...(await (await route.fetch()).json()), chrome } }),
  );
/** An install with a module of one page, which every area shows. */
async function installMade(page: Page, areas: object, script: string) {
  await install(page, MADE);
  const json = { format: 1, id: "made", name: "Acme layout", publisher: "Acme", version: "3.1", areas };
  await page.route(`**${MADE}`, (route) => route.fulfill({ json }));
  await page.route("**/extensions/made/index.html", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html lang="en"><title>x</title><body><p></p><script>
        const said = document.querySelector("p");
        addEventListener("message", ({ data, ports: [port] }) => { ${script} });
      </script></body></html>`,
    }),
  );
}
const ANSWERS = `said.textContent = "This is the " + data.area;
  port.onmessage = ({ data }) => data.type === "ping" && port.postMessage({ type: "pong" });
  port.postMessage({ type: "ready" });`;
const frameOf = (page: Page, title: string) => page.frameLocator(`iframe[title="${title}"]`);

test("the example puts a page's title, tabs and buttons on its line", async ({ page, isMobile }) => {
  await install(page, EXAMPLE);
  await signIn(page, await someone("owner"), "/loads/all");
  const bar = frameOf(page, "Page bar");
  await expect(bar.getByText("Loads", { exact: true })).toBeVisible();
  // The title is still there for a screen reader, once on the screen.
  await expect(page.getByRole("heading", { level: 1, name: "Loads" })).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const pages = page.getByRole("main").getByRole("link", { name: "Today" });
  if (isMobile) return expect(pages).toBeVisible();
  await expect(pages).toBeHidden();
  await bar.getByRole("button", { name: "Today" }).click();
  await expect(page).toHaveURL(/\/loads$/);
  await expect(bar.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("button", { name: "New load" }).click();
  await expect(page).toHaveURL(/\/loads\/new$/);
});

test("a record's number and name are on the line, and not again below it", async ({ page, isMobile }) => {
  await signIn(page, await someone("owner"), `/trips/${world.trips.late}`);
  const main = page.getByRole("main");
  const number = main.locator("header.top").getByText(`T-2291-${world.tag}, `);
  await expect(number).toBeVisible();
  await install(page, EXAMPLE);
  await page.reload();
  const bar = frameOf(page, "Page bar");
  await expect(bar.getByText(`T-2291-${world.tag}`)).toBeVisible();
  await expect(number).toBeHidden();
  await expect(main.locator("header.top p").first()).toHaveText(
    /^Marcus Bell.* in truck .+\. In transit\.$/,
    {
      useInnerText: true,
    },
  );
  await expect(main.getByRole("heading", { level: 1 })).toContainText("late to");
  // Paper has no bar.
  await page.emulateMedia({ media: "print" });
  await expect(number).toBeVisible();
  await page.emulateMedia({ media: "screen" });

  // Where the headline is only the name, it is left to screen readers. A phone's line cuts long names, so it stays.
  await page.goto("/fleet/trucks");
  await main
    .getByRole("link", { name: new RegExp(`114-${world.tag}`) })
    .first()
    .click();
  await expect(bar.getByText(`Truck 114-${world.tag}`)).toBeVisible();
  const name = main.getByRole("heading", { level: 1, name: `Truck 114-${world.tag}` });
  await expect(name).toHaveCount(1);
  const width = (await name.boundingBox())?.width ?? 0;
  if (isMobile) expect(width).toBeGreaterThan(100);
  else expect(width).toBeLessThanOrEqual(1);
});

test("its search finds records and opens one", async ({ page, isMobile }) => {
  await install(page, EXAMPLE);
  await signIn(page, await someone("dispatcher"), "/loads/all");
  const trip = await (
    await fetch(`${SERVER}/v1/trips/${world.trips.loading}`, {
      headers: { authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}` },
    })
  ).json();
  const bar = frameOf(page, "Page bar");
  await expect(bar.getByRole("button", { name: /^Account/ })).toBeVisible();
  if (isMobile) await bar.getByRole("button", { name: "Search" }).click();
  else await page.keyboard.press("/");
  const words = bar.getByRole("combobox", { name: "Search" });
  await expect(words).toBeFocused();
  await words.pressSequentially(trip.tripNumber);
  await expect(bar.getByRole("option").first()).toContainText(trip.tripNumber);
  await words.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/trips/${world.trips.loading}$`));
  await expect(bar.getByRole("listbox")).toBeHidden();
  // A record keeps its own headline and buttons, and has one way back.
  await expect(bar.locator("#title")).toContainText(trip.tripNumber);
  await expect(page.getByRole("main").getByRole("link", { name: "Trips", exact: true })).toBeHidden();
  await bar.getByRole("button", { name: "Trips" }).click();
  await expect(page).toHaveURL(/\/trips$/);
});

test("its breadcrumbs lead back from a deeper page, on one line of one size", async ({ page, isMobile }) => {
  await install(page, EXAMPLE);
  await signIn(page, await someone("owner"), "/settings/people");
  await page.getByRole("main").locator('a[href^="/settings/people/"]').first().click();
  await expect(page).toHaveURL(/\/settings\/people\/.+/);
  const crumbs = frameOf(page, "Page bar").getByRole("navigation", { name: "Breadcrumb" });
  await expect(crumbs.getByRole("button")).toHaveText(isMobile ? [""] : ["Settings", "Users"]);
  if (!isMobile) {
    const seen = await crumbs.locator("button, strong").evaluateAll((parts) =>
      parts.map((part) => {
        const words = document.createRange();
        words.selectNodeContents(part);
        return `${getComputedStyle(part).fontSize} ${Math.round(words.getBoundingClientRect().top)}`;
      }),
    );
    expect(new Set(seen).size).toBe(1);
    // On a narrow screen they keep off what is beside them, and the name stays readable.
    const size = page.viewportSize();
    for (const width of [764, 800, 900, 1000]) {
      await page.setViewportSize({ width, height: 800 });
      await expect
        .poll(() =>
          crumbs.evaluate((title) => {
            const name = title.querySelector("strong") as HTMLElement;
            const next = [...(title.parentElement?.children ?? [])].find(
              (one) => one !== title && one.getClientRects().length,
            );
            const right = name.getBoundingClientRect().right;
            return right <= (next?.getBoundingClientRect().left ?? 0) && name.clientWidth >= 60;
          }),
        )
        .toBe(true);
    }
    if (size) await page.setViewportSize(size);
  }
  await crumbs.getByRole("button", { name: isMobile ? "Back to Users" : "Users" }).click();
  await expect(page).toHaveURL(/\/settings\/people$/);
  // Settings itself has no page to go back to.
  await expect(crumbs.locator("strong")).toHaveText("Users");
  await expect(crumbs.getByRole("button")).toHaveCount(0);
});

test("it lists the company's apps, and signs out", async ({ page, context }) => {
  await context.route("https://handbook.example.com/**", (route) => route.fulfill({ body: "The handbook" }));
  await install(page, EXAMPLE);
  // No billing for a driver, so not the app that goes with it.
  await signIn(page, await someone("driver"), "/account");
  const bar = frameOf(page, "Page bar");
  await bar.getByRole("button", { name: "Apps" }).click();
  await expect(bar.getByRole("button", { name: "Handbook" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Books" })).toHaveCount(0);
  // The frame reaches over the page now, and what isn't drawn on closes it.
  await page.mouse.click(300, 600);
  await expect(bar.getByRole("button", { name: "Handbook" })).toBeHidden();
  await bar.getByRole("button", { name: "Apps" }).click();
  const opened = context.waitForEvent("page");
  await bar.getByRole("button", { name: "Handbook" }).click();
  const handbook = await opened;
  await handbook.waitForURL("https://handbook.example.com/");
  expect(await handbook.evaluate(() => [opener, document.referrer])).toEqual([null, ""]);
  await handbook.close();
  await bar.getByRole("button", { name: /^Account/ }).click();
  await bar.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("it lists the person's own apps where the company's sign-in server sends them", async ({
  page,
  context,
}) => {
  await context.route("https://fuel.example.com/**", (route) => route.fulfill({ body: "Fuel cards" }));
  const icon =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const url = "https://fuel.example.com/start?from=fleet";
  let apps: object[] = [{ name: "Fuel cards", url, icon }];
  let ready = Promise.resolve();
  await context.route("**/v1/me/apps", async (route) => {
    await ready;
    await route.fulfill({ json: { apps }, headers: { "access-control-allow-origin": "*" } });
  });
  await install(page, EXAMPLE);
  await signIn(page, await someone("dispatcher"), "/loads/all");
  const bar = frameOf(page, "Page bar");
  await expect(bar.locator("#app-list button")).toHaveCount(1);
  await bar.getByRole("button", { name: "Apps" }).click();
  await expect(bar.getByRole("button", { name: "Handbook" })).toHaveCount(0);
  await expect
    .poll(() => bar.locator("#app-list img").evaluate((img) => (img as HTMLImageElement).naturalWidth))
    .toBe(1);
  const opened = context.waitForEvent("page");
  await bar.getByRole("button", { name: "Fuel cards" }).click();
  const fuel = await opened;
  await fuel.waitForURL(url);
  await fuel.close();
  // Somebody with no apps gets no selector, whatever else the module lists, and not for a moment either.
  apps = [];
  let answer = () => {};
  ready = new Promise((resolve) => {
    answer = resolve;
  });
  const asked = page.waitForRequest("**/v1/me/apps");
  await page.reload();
  await asked;
  await expect(bar.getByRole("button", { name: /^Account/ })).toBeVisible();
  expect(await bar.getByRole("button", { name: "Apps" }).isVisible()).toBe(false);
  const answered = page.waitForResponse("**/v1/me/apps");
  answer();
  await answered;
  await expect(bar.getByRole("button", { name: "Apps" })).toBeHidden();
});

test("the next person in the same tab gets their own apps", async ({ page }) => {
  let name = "First";
  await page.route("**/v1/me/apps", (route) =>
    route.fulfill({
      json: { apps: [{ name, url: "https://fuel.example.com/", icon: null }] },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await install(page, EXAMPLE);
  const bar = frameOf(page, "Page bar");
  await signIn(page, await someone("dispatcher"), "/loads/all");
  await bar.getByRole("button", { name: "Apps" }).click();
  await expect(bar.getByRole("button", { name: "First" })).toBeVisible();
  name = "Second";
  await bar.getByRole("button", { name: /^Account/ }).click();
  await bar.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await signIn(page, await someone("dispatcher"), "/loads/all");
  await bar.getByRole("button", { name: "Apps" }).click();
  await expect(bar.getByRole("button", { name: "Second" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "First" })).toHaveCount(0);
});

test("a server without such lists leaves the module its own", async ({ page }) => {
  await page.route("**/v1/me/apps", (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/problem+json",
      body: JSON.stringify({ type: "about:blank", title: "Not Found", status: 404 }),
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await install(page, EXAMPLE);
  await signIn(page, await someone("dispatcher"), "/loads/all");
  const bar = frameOf(page, "Page bar");
  await bar.getByRole("button", { name: "Apps" }).click();
  await expect(bar.getByRole("button", { name: "Handbook" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a module can draw every bar and the menu, and people can go back", async ({ page, isMobile }) => {
  const url = "index.html";
  const areas = { top: { url, height: 40 }, menu: { url, width: 200 }, line: { url, height: 40 } };
  await installMade(page, { ...areas, bottom: { url, height: 56 } }, ANSWERS);
  await signIn(page, await someone("dispatcher"), "/loads/all");
  const shown = ["Top bar", "Page bar", isMobile ? "Bottom bar" : "Menu"];
  for (const title of shown) await expect(frameOf(page, title).getByText("This is the")).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(3);
  await expect(page.getByRole("navigation", { name: isMobile ? "Main sections" : "Sections" })).toHaveCount(
    0,
  );
  await page.getByRole("contentinfo").getByRole("link", { name: "About" }).click();
  await expect(page.getByText("Acme layout 3.1, by Acme")).toBeVisible();
  await page.getByRole("button", { name: "Use the standard layout" }).click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Loads/ }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Use the custom layout" })).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.getByRole("button", { name: "Use the custom layout" }).click();
  await expect(page.locator("iframe")).toHaveCount(3);
  await page.goto("/loads/all?layout=standard&order=oldest");
  await expect(page).toHaveURL(/\/loads\/all\?order=oldest$/);
  await heading(page, "Loads");
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("one that never answers gives way to the standard layout", async ({ page }) => {
  await installMade(page, { line: { url: "index.html", height: 40 } }, "");
  await signIn(page, await someone("owner"), "/loads/all");
  await expect(page.locator("iframe")).toHaveCount(1);
  await expect(page.getByText("Acme layout didn't open.")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("iframe")).toHaveCount(0);
  await heading(page, "Loads");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("iframe")).toHaveCount(1);
});

test("one that stops answering does too", async ({ page }) => {
  await installMade(
    page,
    { line: { url: "index.html", height: 40 } },
    `port.postMessage({ type: "ready" });`,
  );
  await signIn(page, await someone("owner"), "/loads/all");
  await expect(page.getByText("Acme layout didn't open.")).toBeVisible({ timeout: 25_000 });
});

test("it does nothing by itself", async ({ page }) => {
  const script = `port.postMessage({ type: "ready" });
    for (const message of [{ type: "sign-out" }, { type: "open", path: "/settings" }, { type: "grow", open: true },
      { type: "tab", id: "0:Today" }, { type: "link", url: "https://example.com/" }]) port.postMessage(message);
    said.textContent = "Asked";`;
  await installMade(page, { line: { url: "index.html", height: 40, takes: ["tabs"] } }, script);
  await signIn(page, await someone("owner"), "/loads/all");
  await expect(frameOf(page, "Page bar").getByText("Asked")).toBeVisible();
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe("/loads/all");
  expect((await page.locator("iframe").boundingBox())?.height).toBe(40);
});

test("a description with a mistake is not used, and About says why", async ({ page }) => {
  await installMade(page, { line: { url: "https://example.com/bar.html", height: 40 } }, "");
  await signIn(page, await someone("owner"));
  await page.goto("/about");
  await expect(page.getByText(/"url" must be under \/extensions\//)).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(0);
});

test("the pages fit beside its bars", async ({ page, isMobile }) => {
  const url = "index.html";
  await installMade(page, { top: { url, height: 40 }, line: { url, height: 44 } }, ANSWERS);
  await signIn(page, await someone("owner"), "/map");
  await expect(frameOf(page, "Page bar").getByText("This is the line")).toBeVisible();
  await expect(page.locator(".map-page")).toBeVisible();
  if (!isMobile)
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - innerHeight),
    ).toBeLessThanOrEqual(0);
  // What the keyboard goes back to is not under them.
  await page.goto("/customers/new");
  const name = page.getByRole("textbox", { name: "Name", exact: true }).first();
  await expect(name).toBeVisible();
  await expect(frameOf(page, "Page bar").getByText("This is the line")).toBeVisible();
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await name.focus();
  expect((await name.boundingBox())?.y).toBeGreaterThanOrEqual(84);
});

test("a menu across the top stays one, under a module's bar", async ({ page, isMobile }) => {
  test.skip(isMobile, "A phone has its menu at the bottom");
  const url = "index.html";
  await installMade(page, { top: { url, height: 40 }, line: { url, height: 44 } }, ANSWERS);
  await page.route("**/config.json", async (route) =>
    route.fulfill({
      json: { server: SERVER, clientId: "olliefms-app", chrome: MADE, theme: "/themes/top/theme.json" },
    }),
  );
  const theme = { format: 1, name: "Top", navigation: "top" };
  await page.route("**/themes/top/theme.json", (route) => route.fulfill({ json: theme }));
  await signIn(page, await someone("owner"), "/loads/all");
  await expect(frameOf(page, "Top bar").getByText("This is the top")).toBeVisible();
  expect((await page.locator("header.menu").boundingBox())?.height).toBeLessThan(120);
  expect((await page.locator("main").boundingBox())?.y).toBeLessThan(300);
});

test("the / key brings the keyboard, does nothing else, and can be turned off", async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, "A phone has no keys");
  const script = `port.onmessage = ({ data }) => {
      if (data.type === "ping") port.postMessage({ type: "pong" });
      if (data.type !== "slash") return;
      port.postMessage({ type: "sign-out" });
      port.postMessage({ type: "tab", id: "0:Today" });
      said.textContent = "Slashed";
    };
    port.postMessage({ type: "ready" });
    said.textContent = "Here";`;
  await installMade(page, { line: { url: "index.html", height: 40, takes: ["tabs"], slash: true } }, script);
  await signIn(page, await someone("owner"), "/loads/all");
  const bar = frameOf(page, "Page bar");
  await expect(bar.getByText("Here")).toBeVisible();
  await page.keyboard.press("/");
  await expect(bar.getByText("Slashed")).toBeVisible();
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe("/loads/all");
  await page.goto("/account");
  await page.getByRole("checkbox", { name: "Press / to search" }).uncheck();
  await expect(bar.getByText("Here")).toBeVisible();
  await page.keyboard.press("/");
  await page.waitForTimeout(300);
  await expect(bar.getByText("Here")).toBeVisible();
});
