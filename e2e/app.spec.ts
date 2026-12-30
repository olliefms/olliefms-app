import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, leftBehind, PASSWORD, signedOut, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

// The app keeps refreshing: a stand-in still answering when a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** The menu's entries, whichever way this screen shows them. */
async function menu(page: Page): Promise<string[]> {
  // A count of what waits may follow the name.
  return (await entries(page)).map((entry) => entry.split("\n")[0] ?? "");
}
async function entries(page: Page): Promise<string[]> {
  const phone = page.getByRole("button", { name: "More" });
  if (await phone.isVisible()) {
    const bar = await page
      .getByRole("navigation", { name: "Main sections" })
      .getByRole("link")
      .allInnerTexts();
    await phone.click();
    const more = await page.getByRole("navigation", { name: "More" }).getByRole("link").allInnerTexts();
    await page.keyboard.press("Escape");
    return [...bar, ...more];
  }
  return [
    ...(await page.getByRole("navigation", { name: "Sections" }).getByRole("link").allInnerTexts()),
    ...(await page.getByRole("navigation", { name: "Account and app" }).getByRole("link").allInnerTexts()),
  ];
}

test("signs in, comes back to the page asked for, opens on Home, and signs out", async ({ page }) => {
  await signIn(page, await someone(), "/billing?view=month");
  await heading(page, "Billing");
  expect(page.url()).toBe("http://localhost:4173/billing?view=month");
  await page.goto("/");
  await heading(page, "Home");
  expect(page.url()).toBe("http://localhost:4173/home");
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signedOut(page);
  expect(await leftBehind(page)).toEqual([]);
  // The server's own session ended too: signing in asks for the password again.
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator('input[name="password"]')).toBeVisible();
});

test("a link to /sign-in starts the sign-in once, and going back or a refusal doesn't start it again", async ({
  page,
}) => {
  const who = await someone();
  const button = page.getByRole("button", { name: "Sign in" });
  await page.goto("/about");
  await page.goto("/sign-in");
  await page.waitForURL(`${SERVER}/**`);
  await expect(page.locator('input[name="username"]')).toBeVisible();
  await page.goBack();
  await expect(button).toBeEnabled();
  expect(page.url()).toBe("http://localhost:4173/");
  await page.reload();
  await expect(button).toBeEnabled();

  // Refused, as when somebody cancels.
  await page.goto("/callback?error=access_denied&state=x");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(button).toBeEnabled();

  await page.goto("/sign-in");
  await page.waitForURL(`${SERVER}/**`);
  await page.locator('input[name="username"]').fill(who);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await heading(page, "Home");
});

test("a link to /sign-in signs in anew where an earlier sign-in is kept, which stays until then", async ({
  page,
  context,
}) => {
  await signIn(page, await someone());
  await heading(page, "Home");
  const id = () =>
    page.evaluate(
      () => Object.entries(localStorage).find(([key]) => key.startsWith("olliefms.sign-in-id"))?.[1],
    );
  const first = await id();
  // The server no longer knows this browser, as after a new password.
  await context.clearCookies();
  await page.goto("/sign-in/");
  await page.waitForURL(`${SERVER}/**`);
  await page.goBack();
  await heading(page, "Home");
  expect(await id()).toBe(first);
  await page.goto("/sign-in");
  await page.waitForURL(`${SERVER}/**`);
  await page.locator('input[name="username"]').fill(await someone("driver"));
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await heading(page, "Your trips");
  expect(await id()).not.toBe(first);
  await page.route(`${SERVER}/.well-known/**`, (route) => route.abort());
  await page.goto("/sign-in");
  await heading(page, "Your trips");
});

test("a link to /sign-in says so where the server can't be reached or knows no company", async ({ page }) => {
  await page.route(`${SERVER}/**`, (route) => route.abort());
  await page.goto("/sign-in");
  await expect(page.getByRole("alert")).toContainText("The sign-in page could not be opened.");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
  await page.route(`${SERVER}/v1/brand`, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/sign-in");
  await heading(page, "There is no company at this address.");
});

test("before sign-in, shows the company as the server does, and offline as it was", async ({ page }) => {
  await expect(async () => expect((await fetch(`${SERVER}/v1/brand`)).status).toBe(200)).toPass();
  const logo = `/brand/logo/${"a".repeat(64)}.png`;
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({
      json: { brand: { name: "Summit Freight", mainColor: "#ffd400", menuColor: "#1a1a1a", logoUrl: logo } },
    }),
  );
  await page.route(`${SERVER}${logo}`, (route) =>
    route.fulfill({ contentType: "image/png", body: readFileSync("public/icon-192.png") }),
  );
  await page.goto("/");
  await heading(page, "Summit Freight");
  await expect(page.locator(`img[src="${SERVER}${logo}"]`)).toBeVisible();
  await expect(page.getByRole("contentinfo")).toContainText("OllieFMS");
  const button = page.getByRole("button", { name: "Sign in" });
  await expect(button).toHaveCSS("background-color", "rgb(255, 212, 0)");
  await expect(button).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(page.locator(".outside")).toHaveCSS("background-image", /rgb\(26, 26, 26\)/);
  await page.route(`${SERVER}/v1/brand`, (route) => route.abort());
  await page.reload();
  await heading(page, "Summit Freight");
});

test("before sign-in, offers the driver app where it has an address, and the last chosen first", async ({
  page,
  context,
}) => {
  // The service worker reads config.json too, so the context answers for it.
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Driver app" })).toHaveCount(0);
  const driverApp = "http://driver.localhost:4199/";
  await context.route("**/config.json", (route) => route.fulfill({ json: { server: SERVER, driverApp } }));
  await context.route(`${driverApp}**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Drivers</h1>" }),
  );
  const ways = page.getByRole("group", { name: "Sign in to" }).locator("a, button");
  await page.reload();
  await expect(ways).toHaveText(["Office app", "Driver app"]);
  await ways.last().click();
  await heading(page, "Drivers");
  await page.goto("/");
  await expect(ways).toHaveText(["Driver app", "Office app"]);
  await page.goto("/?from=mail");
  await expect(ways).toHaveText(["Driver app", "Office app"]);
  // A link to one of the office app's own pages is for the office app.
  await page.goto("/trips/all");
  await expect(ways).toHaveText(["Office app", "Driver app"]);
  await ways.first().click();
  await expect(page.locator('input[name="username"]')).toBeVisible();
  await page.goto("/");
  await expect(ways).toHaveText(["Office app", "Driver app"]);
});

test("an installed app offers no other", async ({ page, context }) => {
  await context.route("**/config.json", (route) =>
    route.fulfill({ json: { server: SERVER, driverApp: "https://driver.example.com" } }),
  );
  await page.addInitScript(() => Object.defineProperty(navigator, "standalone", { value: true }));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Driver app" })).toHaveCount(0);
});

test("says so where no company has the address", async ({ page }) => {
  await page.route(`${SERVER}/v1/brand`, (route) => route.fulfill({ status: 404, body: "" }));
  await page.goto("/");
  await heading(page, "There is no company at this address.");
  await expect(page.getByText("Check the spelling.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
});

test("shows each person only the sections their scopes allow", async ({ page, browser }, info) => {
  await signIn(page, await someone());
  await heading(page, "Home");
  const all = [
    ...["Home", "Trips", "Loads", "Map", "Customers", "Facilities", "Documents"],
    ...["Equipment & drivers", "Maintenance", "Compliance"],
    ...["Billing", "Driver pay", "Expenses", "Fuel tax", "Accounting"],
    ...["Notifications", "Settings", expect.any(String), "About"],
  ];
  expect(await menu(page)).toEqual(all);
  if (info.project.name === "phone") await page.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("group", { name: "Finance" }).getByRole("link")).toHaveCount(5);

  const theirs = await (await browser.newContext(info.project.use)).newPage();
  await signIn(theirs, await someone("billing"));
  await heading(theirs, "Home");
  const seen = await menu(theirs);
  expect(seen).toContain("Billing");
  expect(seen).not.toContain("Map");
  expect(seen).not.toContain("Settings");
  await theirs.goto("/map");
  await heading(theirs, "No access");
  await theirs.context().close();
});

test("a tab follows another tab that signs out", async ({ page, context }) => {
  await signIn(page, await someone());
  const other = await context.newPage();
  await other.goto("/loads");
  await heading(other, "Loads");
  await page.goto("/account");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await signedOut(other);
});

test("a sign-in the server has ended asks to sign in again", async ({ page }) => {
  await signIn(page, await someone(), "/loads");
  await heading(page, "Loads");
  await page.evaluate(() => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("olliefms.tokens:"))
        localStorage.setItem(
          key,
          JSON.stringify({
            ...JSON.parse(localStorage.getItem(key) ?? ""),
            access_token: "x",
            refresh_token: "x",
          }),
        );
  });
  await page.reload();
  await expect(page.getByText("You were signed out.")).toBeVisible();
});

test("opens offline as the person last signed in, and says so", async ({ page, context }) => {
  await signIn(page, await someone());
  await heading(page, "Home");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await page.reload(); // now served, and its settings kept, by the service worker
  await heading(page, "Home");
  await expect
    .poll(() => page.evaluate(async () => (await caches.match("/config.json")) !== undefined))
    .toBe(true);
  await context.setOffline(true);
  await page.reload();
  await heading(page, "Home");
  await expect(page.getByText("You're offline.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("You're offline.")).toBeHidden();
});

test("the About screen is open to anyone, and links to this version's source", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByText("Copyright © 2026 OG Holdings US, Inc.")).toBeVisible();
  await expect(page.getByText("no warranty")).toBeVisible();
  await expect(page.getByRole("link", { name: /source code/i })).toHaveAttribute(
    "href",
    /\/tree\/[0-9a-f]{40}$/,
  );
  await expect(page.getByText(/localhost:3000, version \d/)).toBeVisible();
  for (const file of ["LICENSE.txt", "LICENSE-EXTENSION-EXCEPTION.txt", "third-party.txt"])
    expect((await page.request.get(`/licenses/${file}`)).status()).toBe(200);
  await page.getByRole("link", { name: "GNU Affero" }).click();
  await expect(page.getByText("GNU AFFERO GENERAL PUBLIC LICENSE").first()).toBeVisible();
});

test.describe("with a theme", () => {
  test.use({ serviceWorkers: "block" });
  const install = (page: Page, change: (theme: Record<string, unknown>) => void = () => {}) =>
    Promise.all([
      page.route("**/config.json", (route) =>
        route.fulfill({ json: { server: SERVER, theme: "/themes/tallgrass/theme.json" } }),
      ),
      page.route("**/themes/tallgrass/*", (route) => {
        const file = `examples/themes/tallgrass/${new URL(route.request().url()).pathname.split("/").pop()}`;
        if (!file.endsWith(".json")) return route.fulfill({ path: file });
        const theme = JSON.parse(readFileSync(file, "utf8"));
        change(theme);
        return route.fulfill({ json: theme });
      }),
    ]);

  test("wears its name, logo, colours and menu, and keeps the notices", async ({ page }) => {
    await install(page);
    // Another test may give the one company colors, which go over the theme's.
    await page.route(`${SERVER}/v1/me`, async (route) => {
      const answer = await route.fetch();
      const me = await answer.json();
      await route.fulfill({ response: answer, json: { ...me, brand: { ...me.brand, palette: null } } });
    });
    await signIn(page, await someone());
    await expect(page).toHaveTitle("Home · Tallgrass Freight");
    await expect(page.locator(".shell")).toHaveAttribute("data-navigation", "top");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(
      "rgb(247, 244, 238)",
    );
    await page.goto("/about");
    await expect(page.getByText("Tallgrass 1.0, by Tallgrass Freight")).toBeVisible();
    await expect(page.getByText("Copyright © 2026 OG Holdings US, Inc.")).toBeVisible();
    await page.goto("/account");
    await page.getByLabel("Dark").check();
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe(
      "rgb(23, 19, 13)",
    );
  });

  for (const navigation of ["side", "top"])
    test(`fits its menu at the ${navigation}, with every name and count`, async ({ page }, info) => {
      await install(page, (theme) => {
        theme.navigation = navigation;
      });
      const long = "Detention and layover tracker";
      await page.route("**/config.json", (route) =>
        route.fulfill({
          json: {
            server: SERVER,
            theme: "/themes/tallgrass/theme.json",
            extensions: "/extensions/list.json",
          },
        }),
      );
      await page.route("**/extensions/list.json", (route) =>
        route.fulfill({
          json: {
            format: 1,
            extensions: [
              {
                id: "long",
                name: long,
                publisher: "Acme",
                version: "1.0.0",
                url: "/extensions/long/index.html",
                places: ["menu"],
                reads: [],
              },
            ],
          },
        }),
      );
      await page.route(
        (url) => url.pathname === "/v1/attention/counts",
        async (route) => {
          const answer = await route.fetch();
          const json = await answer.json();
          for (const section of json.sections) section.total = 120;
          await route.fulfill({ response: answer, json });
        },
      );
      // Home would count for itself what it lists.
      await page.route(
        (url) => url.pathname === "/v1/attention",
        (route) => route.abort(),
      );
      await signIn(page, await someone());
      const phone = info.project.name === "phone";
      const menu = phone ? page.getByRole("navigation", { name: "More" }) : page.locator(".menu");
      for (const width of phone ? [320, 390] : [800, 1024, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        if (phone && !(await menu.isVisible())) await page.getByRole("button", { name: "More" }).click();
        await expect(menu.getByText(long)).toBeVisible();
        // The widest count, and only once it is there is a name short of room.
        await expect(menu.getByRole("link", { name: "Equipment & drivers" })).toContainText("99+");
        const wide = await menu.evaluate((box) =>
          [document.documentElement, box, ...box.querySelectorAll(".name")]
            .filter((one) => one.scrollWidth > one.clientWidth && one.clientWidth > 1)
            .map((one) => one.textContent),
        );
        // Only what the company or the person is called can be too long.
        expect(wide.filter((name) => name !== long && !name?.startsWith("owner-"))).toEqual([]);
        const lost = await menu
          .getByRole("link")
          .evaluateAll(
            (links) =>
              links
                .map((link) => link.getBoundingClientRect())
                .filter(({ left, right }) => left < 0 || right > innerWidth).length,
          );
        expect(lost).toBe(0);
      }
      if (phone) await expect(menu.getByText("Finance")).toBeVisible();
    });

  test("is left out, with the reason, when it can't be used", async ({ page }) => {
    await install(page, (theme) => {
      theme.radius = 99;
    });
    await page.goto("/about");
    await expect(page.getByText("radius must be a number from 0 to 24")).toBeVisible();
    await expect(page).toHaveTitle("About · OllieFMS");
  });
});

test("the menu at the side has room for each of our names, on a tablet too", async ({ page }) => {
  await signIn(page, await someone());
  const names = page.locator(".menu nav a .name");
  for (const width of [820, 1024, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(names.getByText("Equipment & drivers")).toBeVisible();
    const cut = await names.evaluateAll((all) =>
      all.filter((one) => one.scrollWidth > one.clientWidth).map((one) => one.textContent),
    );
    // Only what the person is called can be too long.
    expect(cut.filter((name) => !name?.startsWith("owner-"))).toEqual([]);
  }
});

test("says what is wrong when the install isn't set up", async ({ page }) => {
  await page.route("**/config.json", (route) =>
    route.fulfill({ json: { server: "http://fleet.example.com" } }),
  );
  await page.goto("/");
  await heading(page, "The app isn't set up yet");
  await expect(page.getByText("must start with https://")).toBeVisible();
});

test("shows the notices when the app can't start, whatever the reason", async ({ page, context }) => {
  const notices = async () => {
    await expect(page.getByText("Copyright © 2026 OG Holdings US, Inc.")).toBeVisible();
    await expect(page.getByRole("link", { name: /source code/i })).toBeVisible();
  };
  await page.route("**/config.json", (route) => route.fulfill({ status: 502 }));
  await page.goto("/about");
  await heading(page, "The app can't open");
  await notices();
  await context.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new Error("blocked");
      },
    });
  });
  await page.goto("/");
  await expect(page.getByText("blocks storage")).toBeVisible();
  await notices();
});

test("stays signed in when signing out can't reach the server, until told otherwise", async ({ page }) => {
  await signIn(page, await someone(), "/account");
  await heading(page, "Your account");
  await page.route(`${SERVER}/**`, (route) => route.abort());
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByText("you're still signed in")).toBeVisible();
  await page.getByRole("button", { name: "this device only" }).click();
  await signedOut(page);
  expect(await leftBehind(page)).toEqual([]);
});

test("offers a new version, and leaves the page alone until told", async ({ page }) => {
  await page.route("**/version.json", (route) => route.fulfill({ json: { build: "newer" } }));
  await page.clock.install();
  await page.goto("/about");
  await heading(page, "About");
  await page.clock.runFor(61 * 60 * 1000);
  const offer = page.getByText("New version available.");
  await expect(offer).toBeVisible();
  await page.getByRole("button", { name: "Later" }).click();
  await expect(offer).toBeHidden();
});

test("a server that moved is reached after one reload of the first page", async ({ page, context }) => {
  const moved = "http://localhost:3999";
  let server = SERVER;
  const asked: string[] = [];
  // The page, and the copy of it that the service worker keeps.
  await context.route(/^http:\/\/localhost:4173\/(index\.html.*)?$/, async (route) => {
    const response = await route.fetch();
    const policy = `connect-src 'self' ${server}`;
    return route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
  });
  await context.route("**/config.json", (route) => route.fulfill({ json: { server } }));
  await context.route(`${moved}/**`, (route) => {
    asked.push(route.request().url());
    return route.abort();
  });
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await page.reload();
  server = moved;
  await page.reload();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect.poll(() => asked.length).toBeGreaterThan(0);
});

test("once kept, the first page opens when the host doesn't answer in time", async ({ page, context }) => {
  await page.goto("/");
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.route("http://localhost:4173/", () => {}); // never answered
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("once kept, pages still come from the host with its current headers", async ({ page, context }) => {
  await page.goto("/about");
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  // The worker's own requests, so this is what an installed app gets.
  let status = 200;
  await context.route("**/about", async (route) => {
    if (status !== 200) return route.fulfill({ status, body: "down" });
    const response = await route.fetch();
    return route.fulfill({ response, headers: { ...response.headers(), "x-settings": "changed" } });
  });
  const page1 = await page.reload();
  expect(page1?.fromServiceWorker()).toBe(true);
  expect(page1?.headers()["x-settings"]).toBe("changed");
  status = 502;
  const page2 = await page.reload();
  expect(page2?.headers()["x-settings"]).toBeUndefined();
  await heading(page, "About");
});

test("the menu shrinks to icons, and stays that way in this browser", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) < 761, "a phone has its menu at the bottom");
  await signIn(page, await someone("owner"), "/trips");
  const menu = page.locator("header.menu");
  const wide = (await menu.boundingBox())?.width ?? 0;
  await menu.getByRole("button", { name: "Collapse menu" }).click();
  expect((await menu.boundingBox())?.width).toBeLessThan(wide / 2);
  await page.reload();
  await expect(menu.getByRole("button", { name: "Expand menu" })).toBeVisible();
  expect((await menu.boundingBox())?.width).toBeLessThan(wide / 2);
  await menu.getByRole("link", { name: "Loads" }).hover();
  await expect(page.locator(".tip")).toHaveText(/Loads/);
  await menu.getByRole("link", { name: "Loads" }).click();
  await expect(page).toHaveURL(/loads/);
  await menu.getByRole("button", { name: "Expand menu" }).click();
  expect((await menu.boundingBox())?.width).toBe(wide);
});
