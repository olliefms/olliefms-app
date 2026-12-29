import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { button, heading, meanwhile, PASSWORD, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

// The app keeps refreshing: a stand-in still answering when a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const press = (page: Page, name: string | RegExp) => button(page, name, typeof name === "string").click();
const sheet = (page: Page) => page.getByRole("dialog");
const send = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const row = (page: Page, words: string | RegExp) => page.getByRole("listitem").filter({ hasText: words });
const tag = () => crypto.randomUUID().slice(0, 8);

const accountOf = async (username: string) =>
  (await meanwhile("GET", `idp/users?username=${username}`)).items[0];

test("somebody new is added, chooses a password by their link, and signs in", async ({ page, browser }) => {
  const id = tag();
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Users" }).click();
  await press(page, "Add user");
  await sheet(page).getByLabel("Name", { exact: true }).fill(`Dana Whitfield ${id}`);
  await sheet(page)
    .getByLabel(/^Username/)
    .fill(`Dana.${id}`);
  await send(page, "Add user");
  await expect(sheet(page).getByRole("alert")).toContainText("Select at least one");
  await sheet(page)
    .getByRole("checkbox", { name: /^Dispatcher/ })
    .check();
  await send(page, "Add user");
  await send(page, "Create link");
  const link = await sheet(page).getByLabel("Link", { exact: true }).inputValue();
  // Escape by mistake doesn't lose it.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(sheet(page).getByLabel("Link", { exact: true })).toHaveValue(link);
  await send(page, "Done");
  // The other tests made more than a page of users.
  await page.getByLabel("Search").fill(id);
  await expect(page.getByRole("row").filter({ hasText: `Dana Whitfield ${id}` })).toContainText("Dispatcher");

  const theirs = await browser.newContext();
  const tab = await theirs.newPage();
  await tab.goto(link);
  for (const box of await tab.locator('input[type="password"]').all()) await box.fill(PASSWORD);
  await tab.locator('button[type="submit"]').first().click();
  await expect(tab.locator('input[type="password"]').nth(1)).toHaveCount(0);
  await signIn(tab, `dana.${id}`, "/trips");
  await heading(tab, "Trips");
  await tab.goto("/settings");
  await expect(tab.getByRole("link", { name: /^Trips/ }).first()).toBeVisible();
  await expect(tab.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await theirs.close();
});

test("roles, more access, and an account turned off and on", async ({ page }) => {
  const username = await someone("billing");
  const { id } = await accountOf(username);
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  const line = (label: string) => page.locator(".facts > div").filter({ hasText: label });
  await expect(line("Payments and carrier statements")).toContainText("View, edit");
  await press(page, "Edit extra access");
  const drivers = sheet(page).getByRole("group", { name: "Drivers", exact: true });
  await drivers.getByRole("checkbox", { name: "Edit" }).check();
  await expect(drivers.getByRole("checkbox", { name: "View" })).toBeChecked();
  await drivers.getByRole("checkbox", { name: "Edit" }).uncheck();
  // What comes with the role can't be taken away here.
  await expect(
    sheet(page).getByRole("group", { name: "Loads", exact: true }).getByRole("checkbox", { name: "View" }),
  ).toBeDisabled();
  await send(page, "Save");
  await said(page, /^Access saved/);
  await expect(page.getByText("Extra access: drivers (view)")).toBeVisible();

  await press(page, "Edit roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Safety/ })
    .check();
  await send(page, "Save");
  await said(page, /^Roles saved/);
  await expect(page.getByText("Billing, Safety")).toBeVisible();
  expect((await accountOf(username)).extraScopes).toEqual(["olliefms:drivers:read"]);

  await press(page, "Deactivate");
  await send(page, "Deactivate");
  await said(page, /deactivated/);
  await expect(page.getByRole("button", { name: "Create sign-in link" })).toHaveCount(0);
  expect((await accountOf(username)).status).toBe("disabled");
  await press(page, "Reactivate");
  await send(page, "Reactivate");
  await said(page, /reactivated/);
  expect((await accountOf(username)).status).toBe("active");
});

test("a lost phone: somebody is signed out everywhere, and can sign in again", async ({ page, browser }) => {
  const username = await someone("billing");
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, username, "/billing");
  await signIn(page, await someone("owner"), `/settings/people/${(await accountOf(username)).id}`);
  const facts = page.locator(".facts").filter({ hasText: "Sessions" });
  await expect(facts).toContainText(/SessionsIn \d+ browser/);
  await expect(facts).toContainText("Last seen");
  await press(page, "Sign out everywhere");
  await send(page, "Sign out");
  await said(page, /will be signed out everywhere/);
  await expect(facts).toContainText("SessionsNone");
  expect((await accountOf(username)).status).toBe("active");
  await theirs.context().close();
});

test("roles somebody else changed meanwhile aren't written over", async ({ page }) => {
  const { id } = await accountOf(await someone("billing"));
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  await press(page, "Edit roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Safety/ })
    .check();
  await meanwhile("PUT", `idp/users/${id}/roles`, { roles: ["driver"] });
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Someone else changed");
  expect((await meanwhile("GET", `idp/users/${id}`)).roles).toEqual(["driver"]);
});

test("a fleet manager can't touch an owner, nor make one, nor see the company's settings", async ({
  page,
}) => {
  const owner = await accountOf(await someone("owner"));
  await signIn(page, await someone("fleet_manager"), "/settings");
  await heading(page, "Users");
  await expect(page.getByRole("link", { name: "Truck tablets" })).toBeVisible();
  for (const name of ["Company", "Email", "Fleet rules"])
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await page.goto(`/settings/people/${owner.id}`);
  await expect(page.getByText("has more access than you")).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit roles|sign-in link|Deactivate/ })).toHaveCount(0);
  await page.goto("/settings/people");
  await press(page, "Add user");
  await expect(sheet(page).getByRole("checkbox", { name: /^Fleet manager/ })).toBeVisible();
  await expect(sheet(page).getByRole("checkbox", { name: /^Owner/ })).toHaveCount(0);
});

test("somebody who may change access can't give what they lack, and is told why", async ({ page }) => {
  const { id } = await accountOf(await someone("driver"));
  await signIn(page, await someone(["users:read", "users:write"]), `/settings/people/${id}`);
  await press(page, "Edit roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Billing/ })
    .check();
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("access you don't have");
});

test("someone who gives up their own role is warned", async ({ page }) => {
  const username = await someone("owner");
  await signIn(page, username, `/settings/people/${(await accountOf(username)).id}`);
  await press(page, "Edit roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Owner/ })
    .uncheck();
  await expect(sheet(page).getByText("This removes your own access.")).toBeVisible();
});

test("nobody turns off their own account", async ({ page }) => {
  const username = await someone("owner");
  await signIn(page, username, `/settings/people/${(await accountOf(username)).id}`);
  await expect(page.getByRole("heading", { name: "Access" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Deactivate" })).toHaveCount(0);
});

test("where an outside identity provider keeps the accounts, people can only be kept out", async ({
  page,
}) => {
  const username = await someone("dispatcher");
  const { principalId } = await accountOf(username);
  await signIn(page, await someone("owner"), "/account");
  await heading(page, "Your account");
  await page.route(
    (url) => url.pathname === "/v1/idp/users",
    (route) =>
      route.fulfill({
        status: 404,
        contentType: "application/problem+json",
        headers: { "access-control-allow-origin": "http://localhost:4173" },
        body: JSON.stringify({ type: "not-found", title: "Not Found", status: 404 }),
      }),
  );
  await page.goto("/settings/people");
  await expect(page.getByText("Managed by your identity provider.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add user" })).toHaveCount(0);
  await page.getByLabel("Search").fill(username);
  await press(page, new RegExp(`^Block access.*${username}`));
  await send(page, "Block access");
  await said(page, /Access blocked/);
  expect((await meanwhile("GET", `principals/${principalId}`)).status).toBe("disabled");
});

/** What the tablet itself does with a code. */
const pairAs = async (code: string) => {
  const answer = await fetch(`${SERVER}/v1/devices/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  return { status: answer.status, said: await answer.json() };
};

/** A tablet telling the server how it is doing. */
const reports = async ({ device, secret }: { device: { id: string }; secret: string }, health: object) => {
  const tell = (path: string, method: string, body: object, token?: string) =>
    fetch(`${SERVER}/v1/${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
  const { token } = await (await tell(`devices/${device.id}/unlock`, "POST", { secret })).json();
  return (await tell("me/health", "PUT", health, token)).status;
};

test("a truck's tablet is paired by a code, paired again and retired", async ({ page }) => {
  const { tag: name, truck } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/settings/tablets");
  await press(page, "Add tablet");
  await sheet(page).getByRole("combobox", { name: "Truck" }).fill(truck.unitNumber);
  await page.getByRole("option", { name: new RegExp(truck.unitNumber) }).click();
  await sheet(page).getByLabel("Tablet name").fill(`Cab ${name}`);
  await send(page, "Get pairing code");
  await expect(sheet(page).getByRole("img", { name: /QR code/ })).toBeVisible();
  const code = sheet(page).locator(".code");
  const first = (await code.textContent()) ?? "";
  expect(first).toMatch(/^[A-Z0-9]{5}-[A-Z0-9]{5}$/);
  await expect(sheet(page).getByRole("status")).toHaveText("Waiting for the tablet…");
  const paired = await pairAs(first);
  expect(paired.status).toBe(200);
  const health = { batteryPercent: 62, onPower: false, appVersion: "1.4.0", unsent: 3 };
  expect(await reports(paired.said, health)).toBe(204);
  await expect(sheet(page).getByRole("status")).toHaveText(`Cab ${name} is paired.`, { timeout: 10_000 });
  await send(page, "Done");
  await expect(row(page, `Cab ${name}`)).toContainText(`Truck ${truck.unitNumber}`);
  await expect(row(page, `Cab ${name}`)).toContainText("Battery 62% · Not on power · App 1.4.0 · 3 unsent");
  // The same tablet, by a second code. One that is cancelled can't be used.
  await press(page, `Pair again Cab ${name}`);
  await send(page, "Get pairing code");
  await expect(code).not.toHaveText(first);
  const second = (await code.textContent()) ?? "";
  await send(page, "Cancel code");
  await expect(sheet(page)).toHaveCount(0);
  expect((await pairAs(second)).status).toBeGreaterThanOrEqual(400);
  await press(page, `Retire Cab ${name}`);
  await send(page, "Retire");
  await said(page, /is retired/);
  await expect(row(page, `Cab ${name}`)).toHaveCount(0);
  await page.getByLabel(/^Show/).selectOption("true");
  await expect(row(page, `Cab ${name}`)).toContainText("Retired");
});

test("one truck's tablet gets features of its own, and goes back to the company's", async ({ page }) => {
  const { tag: name, truck } = await equipment();
  await meanwhile("POST", "devices", { truckId: truck.id, name: `Cab ${name}` });
  await signIn(page, await someone("fleet_manager"), `/fleet/trucks/${truck.id}`);
  await expect(page.getByText(`Cab ${name} · Not seen yet`)).toBeVisible();
  await page.goto("/settings/tablets");
  await expect(page.getByRole("heading", { name: "Company features" })).toBeVisible();
  await press(page, `Edit features for Truck ${truck.unitNumber}`);
  await sheet(page).getByLabel("Defect reports").selectOption({ label: "On" });
  await sheet(page).getByLabel("Seconds between locations").fill("30");
  await send(page, "Save");
  await said(page, /saved/);
  const own = page.getByRole("region", { name: "Trucks with their own features" }).getByRole("listitem");
  const mine = own.filter({ hasText: `Truck ${truck.unitNumber}` });
  await expect(mine).toContainText("Defect reports on, Seconds between locations: 30");
  expect((await meanwhile("GET", `trucks/${truck.id}/tablet-settings`)).own).toEqual({
    defects: true,
    locationSeconds: 30,
  });
  await mine.getByRole("button", { name: /^Reset to company/ }).click();
  await send(page, "Reset");
  await said(page, /follows the company/);
  await expect(mine).toHaveCount(0);
  expect((await meanwhile("GET", `trucks/${truck.id}/tablet-settings`)).own).toEqual({});
});

test("a terminal is added, changed and closed", async ({ page }) => {
  const name = `Yard ${tag()}`;
  // One of its own is never the main one, so the fleet's clock stays as it is for the other tests.
  if (!(await meanwhile("GET", "terminals?limit=1")).items.length)
    await meanwhile("POST", "terminals", { name: `First ${tag()}`, timezone: "UTC" });
  await signIn(page, await someone("fleet_manager"), "/settings/terminals");
  await press(page, "Add terminal");
  await sheet(page).getByLabel("Name", { exact: true }).fill(name);
  await sheet(page).getByLabel("Time zone").selectOption({ label: "Mountain" });
  await send(page, "Add");
  await said(page, `${name} added.`);
  await expect(row(page, name)).toContainText("Mountain time");
  await press(page, `Edit ${name}`);
  await sheet(page).getByLabel("Time zone").selectOption({ label: "Central" });
  await send(page, "Save");
  await said(page, `${name} saved.`);
  await expect(row(page, name)).toContainText("Central time");
  await press(page, `Close ${name}`);
  await send(page, "Close");
  await said(page, `${name} closed.`);
  await expect(row(page, name)).toHaveCount(0);
});

test("a fleet setting is the company's own until it goes back to the server's", async ({ page }, {
  project,
}) => {
  // The two sizes run at once, so each has one of its own.
  const [label, value] = project.name === "phone" ? ["After delivery", 11] : ["Maximum", 45];
  await signIn(page, await someone("owner"), "/settings/rules");
  const line = page.locator(".rules > div").filter({ hasText: label });
  await press(page, "Edit customer tracking links");
  const sent: unknown[] = [];
  page.on("request", (request) => request.method() === "PATCH" && sent.push(request.postDataJSON()));
  await sheet(page)
    .getByLabel(new RegExp(`^${label}`))
    .fill(String(value));
  await send(page, "Save");
  await said(page, "Customer tracking links: saved.");
  await expect(line).toContainText(`${value} days`);
  await expect(line).toContainText("Custom. Default:");
  expect(Object.values(sent[0] as object)).toEqual([String(value)]);
  await press(page, "Edit customer tracking links");
  await sheet(page)
    .getByLabel(new RegExp(`^${label}`))
    .fill("");
  await send(page, "Save");
  await expect(line).not.toContainText("Custom.");
  expect(Object.values(sent[1] as object)).toEqual([null]);
});

// Its name heads the page before sign-in, and its colors are on every page, which other tests see.
// Each test puts back only what it changed: the two run at the same time.
test.afterEach(async ({ page: _ }, { title, project }) => {
  if (project.name !== "desktop") return;
  if (title.startsWith("the company's name"))
    await meanwhile("PATCH", "system/brand", { displayName: null, replyTo: null });
  if (title.startsWith("the company's look")) {
    await meanwhile("PATCH", "system/brand", { mainColor: null });
    if ((await meanwhile("GET", "system/brand")).logo) await meanwhile("DELETE", "system/brand/logo");
  }
});

test("the company's name and reply-to address are saved", async ({ page }, { project }) => {
  test.skip(project.name === "phone", "The company has one name, so only one of the two sizes changes it.");
  await signIn(page, await someone("owner"), "/settings/company");
  await press(page, "Edit");
  await sheet(page)
    .getByLabel(/^Display name/)
    .fill("Blue Mesa Freight");
  await sheet(page).getByLabel("Reply-to address").fill("office@example.com");
  await send(page, "Save");
  await said(page, "Company details saved.");
  await expect(page.getByText("office@example.com")).toBeVisible();
});

/** A logo, drawn in the browser: a block of each color on nothing. */
const drawn = async (page: Page, type: "png" | "webp", width: number, height: number, colors: string[]) => {
  const picture = await page.evaluate(
    ({ type, width, height, colors }) => {
      const canvas = Object.assign(document.createElement("canvas"), { width, height });
      const pen = canvas.getContext("2d");
      const each = width / (colors.length + 1);
      for (const [i, color] of colors.entries()) {
        if (pen) pen.fillStyle = color;
        // The first is the most.
        pen?.fillRect(i ? each * (i + 1) : 0, 0, i ? each : each * 2, height);
      }
      return canvas.toDataURL(`image/${type}`, 1).split(",")[1] ?? "";
    },
    { type, width, height, colors },
  );
  return { name: `logo.${type}`, mimeType: `image/${type}`, buffer: Buffer.from(picture, "base64") };
};
const color = (page: Page, of: "background-color" | "color") =>
  page
    .locator(".menu, .bar")
    .filter({ visible: true })
    .first()
    .evaluate((it, of) => getComputedStyle(it).getPropertyValue(of), of);

test("the company's look: a big logo is made smaller, its colors are offered, and one Save keeps both", async ({
  page,
}, { project }) => {
  test.skip(project.name === "phone", "The company has one logo, so only one of the two sizes changes it.");
  await signIn(page, await someone("owner"), "/settings/appearance");
  const before = await color(page, "background-color");
  const main = page.getByRole("textbox", { name: "Main color", exact: true });
  const menu = page.getByRole("textbox", { name: "Menu color", exact: true });
  const save = page.getByRole("button", { name: "Save", exact: true });
  await expect(save).toBeDisabled();
  await expect(menu).toBeDisabled();
  await page
    .getByLabel("Your logo")
    .setInputFiles(await drawn(page, "png", 2400, 800, ["#d3202f", "#1d2f66"]));
  await expect(main).toHaveValue("#d3202f");
  await expect(menu).toHaveValue("#1d2f66");
  await expect(page.getByRole("button", { name: "From logo" })).toHaveAttribute("aria-pressed", "true");
  // Nothing is changed yet, on the page or on the server.
  expect(await color(page, "background-color")).toBe(before);
  expect(await meanwhile("GET", "system/brand")).toMatchObject({ logo: null, mainColor: null });
  // Colors that the server turns down once: the logo is there by then, and isn't sent again.
  await page.route(`${SERVER}/v1/system/brand`, (route) =>
    route.request().method() === "PATCH" ? route.abort() : route.fallback(),
  );
  const logos: string[] = [];
  page.on("request", (asked) => asked.method() === "PUT" && logos.push(asked.url()));
  await save.click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.unroute(`${SERVER}/v1/system/brand`);
  await expect(main).toHaveValue("#d3202f");
  await save.click();
  await said(page, "Appearance saved.");
  expect(logos).toHaveLength(1);
  await expect(save).toBeDisabled();
  const logo = page.getByRole("img", { name: /'s logo$/ });
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1024);
  // The app itself wears them now, and does from the start when it opens again, with or without a server.
  await expect.poll(() => color(page, "background-color")).toBe("rgb(29, 47, 102)");
  await expect(save).toHaveCSS("background-color", "rgb(211, 32, 47)");
  await page.route(`${SERVER}/**`, (route) => route.abort());
  await page.reload();
  await expect.poll(() => color(page, "background-color")).toBe("rgb(29, 47, 102)");
  await page.unroute(`${SERVER}/**`);
  await page.reload();
  // Another main color takes a menu that goes with it, and the logo's colors are one press away.
  await page.getByRole("button", { name: "Yellow", exact: true }).click();
  await expect(menu).toHaveValue("");
  await expect(page.getByRole("button", { name: "Deep" })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Use logo colors" }).click();
  await expect(main).toHaveValue("#d3202f");
  await expect(save).toBeDisabled();
  // Invoices are PDFs, which can't show a WebP.
  const kept = page.waitForRequest((asked) => asked.method() === "PUT" && asked.url().endsWith("/logo"));
  await page.getByLabel("Your logo").setInputFiles(await drawn(page, "webp", 300, 100, ["#000000"]));
  await save.click();
  expect((await kept).headers()["content-type"]).toContain("image/png");
  await said(page, "Appearance saved.");
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(300);
  await press(page, "Remove");
  await send(page, "Remove");
  await said(page, "Logo removed.");
  await page.getByRole("button", { name: "Default colors" }).click();
  await save.click();
  await expect.poll(() => color(page, "background-color")).toBe(before);
  expect(await meanwhile("GET", "system/brand")).toMatchObject({
    mainColor: null,
    menuColor: null,
    logo: null,
  });
});

/** The company's colors as this page alone sees and changes them, where another test may change the real ones. */
async function ownBrand(page: Page, colors: { mainColor: string | null; menuColor: string | null }) {
  const headers = { "access-control-allow-origin": "http://localhost:4173" };
  const at = { colors, wait: 0, sent: [] as object[] };
  const brand = async () => ({ ...(await meanwhile("GET", "system/brand")), logo: null, ...at.colors });
  await page.route(`${SERVER}/v1/system/brand`, async (route) => {
    const method = route.request().method();
    if (method === "PATCH") {
      const body = route.request().postDataJSON();
      at.sent.push(body);
      await new Promise((done) => setTimeout(done, at.wait));
      at.colors = { ...at.colors, ...body };
    } else if (method !== "GET") return route.fallback();
    await route.fulfill({ json: await brand(), headers });
  });
  return at;
}

test("a color is typed, refused when it isn't one, and taken back by Cancel", async ({ page }) => {
  await ownBrand(page, { mainColor: null, menuColor: null });
  await signIn(page, await someone("owner"), "/settings/appearance");
  const main = page.getByRole("textbox", { name: "Main color", exact: true });
  await main.fill("green");
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  await expect(main).toHaveValue("#1c62d1");
  await main.fill("green");
  expect(await main.evaluate((box: HTMLInputElement) => box.validity.patternMismatch)).toBe(true);
  await main.blur();
  await expect(main).toHaveAccessibleDescription(/Not a color/);
  await main.fill("0A7B55");
  await expect(page.getByLabel("Pick main color")).toHaveValue("#0a7b55");
  await page.getByRole("button", { name: "Charcoal" }).click();
  await expect(main).toHaveValue("#0a7b55");
  await expect(page.getByRole("textbox", { name: "Menu color", exact: true })).toHaveValue(/^#/);
  const sample = page.getByRole("img", { name: "Sample screens in these colors" });
  const light = await sample
    .locator(".sample")
    .first()
    .evaluate((it) => getComputedStyle(it).backgroundColor);
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(sample.locator(".sample").first()).not.toHaveCSS("background-color", light);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Nothing in the samples is cut off, at any width.
  const cut = () =>
    sample.evaluate((it) =>
      [...it.querySelectorAll(".sample, .sample :not(.side > *)")]
        .filter((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth)
        .map((part) => part.className || part.textContent),
    );
  const size = page.viewportSize() ?? { width: 1280, height: 800 };
  for (const width of size.width < 700 ? [320, 390] : [780, 1001, 1100, 1210, 1440]) {
    await page.setViewportSize({ ...size, width });
    await expect.poll(cut, `at ${width}`).toEqual([]);
  }
  await page.setViewportSize(size);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(main).toHaveValue("");
  await expect(page.getByRole("heading", { name: "Appearance" })).toBeFocused();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  // Half a color can be taken back too, and goes when the main color does.
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  const menu = page.getByRole("textbox", { name: "Menu color", exact: true });
  await menu.fill("#22");
  await main.fill("");
  await expect(menu).toHaveValue("");
  await main.fill("#22");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(main).toHaveValue("");
});

test("colors are saved as previewed, and never over somebody else's", async ({ page }) => {
  const at = await ownBrand(page, { mainColor: "#d3202f", menuColor: null });
  await signIn(page, await someone("owner"), "/settings/appearance");
  const main = page.getByRole("textbox", { name: "Main color", exact: true });
  await expect(main).toHaveValue("#d3202f");
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  at.colors = { mainColor: "#d3202f", menuColor: "#1d2f66" };
  const save = page.getByRole("button", { name: "Save", exact: true });
  await save.click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed the colors");
  expect(at.sent).toEqual([]);
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("textbox", { name: "Menu color", exact: true })).toHaveValue("#1d2f66");
  // What is on its way can't be changed under it.
  at.wait = 1500;
  await page.getByRole("button", { name: "Blue", exact: true }).click();
  await save.click();
  await expect(page.locator(".designer")).toHaveAttribute("inert", "");
  await said(page, "Appearance saved.");
  expect(at.sent).toEqual([{ mainColor: "#1c62d1", menuColor: null }]);
  await expect(main).toHaveValue("#1c62d1");
});

test("what was done is said in the company's colors, and not on the next page", async ({ page }) => {
  await ownBrand(page, { mainColor: null, menuColor: null });
  // The palette is this test's own: others change the company's meanwhile.
  const { palette } = await meanwhile("GET", "system/brand/palettes?mainColor=%23d3202f");
  await page.route(
    (url) => url.pathname === "/v1/me",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const me = await response.json();
      await route.fulfill({ response, json: { ...me, brand: { ...me.brand, palette } } });
    },
  );
  await page.addInitScript(() => localStorage.setItem("olliefms.appearance", "dark"));
  await signIn(page, await someone("owner"), "/settings/appearance");
  /** A color of the theme or the company, as the browser writes it. */
  const token = (name: string) =>
    page.evaluate((name) => {
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = `var(${name})`;
      const said = getComputedStyle(probe).color;
      probe.remove();
      return said;
    }, name);
  await page.getByRole("button", { name: "Red", exact: true }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await said(page, "Appearance saved.");
  const notice = page.getByRole("status").filter({ hasText: "Appearance saved." });
  const soft = await token("--accent-soft");
  expect(palette.dark.accentSoft).toBe(
    `#${soft
      .match(/\d+/g)
      ?.map((part) => Number(part).toString(16).padStart(2, "0"))
      .join("")}`,
  );
  await expect(notice).toHaveCSS("background-color", soft);
  await expect(notice).toHaveCSS("color", await token("--text"));
  await page.getByRole("link", { name: "Map", exact: true }).first().click();
  const zoom = page.getByRole("button", { name: "Zoom out" });
  await expect(zoom).toBeVisible();
  await expect(notice).toHaveCount(0);
  // The library's own buttons are white, in the dark too.
  const group = page.locator(".maplibregl-ctrl-group");
  await expect(group).toHaveCSS("background-color", await token("--surface"));
  await expect(zoom).toHaveCSS("color", await token("--text"));
  const [zooms, air] = [
    await group.boundingBox(),
    await page.getByRole("button", { name: "Aerial photos" }).boundingBox(),
  ];
  expect(zooms && air && [air.x - zooms.x, air.width - zooms.width]).toEqual([0, 0]);
  expect(zooms && air && air.y - zooms.y - zooms.height).toBeGreaterThanOrEqual(6);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a preview that can't be read says so, with another try", async ({ page }) => {
  await ownBrand(page, { mainColor: "#d3202f", menuColor: null });
  await page.route(
    (url) => url.pathname.endsWith("/palettes"),
    (route) => route.abort(),
  );
  await signIn(page, await someone("owner"), "/settings/appearance");
  await expect(page.getByRole("alert")).toContainText("The preview can't be shown", { timeout: 20_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Preview" })).toBeVisible();
});

test("with a server from before palettes there is a main color and nothing to preview", async ({ page }) => {
  const old = { name: "Acme", displayName: "Acme", replyTo: null, mainColor: "#0a7b55", logo: null };
  await page.route(`${SERVER}/v1/system/brand`, (route) =>
    route.fulfill({ json: old, headers: { "access-control-allow-origin": "http://localhost:4173" } }),
  );
  await signIn(page, await someone("owner"), "/settings/appearance");
  await expect(page.getByRole("textbox", { name: "Main color", exact: true })).toHaveValue("#0a7b55");
  await expect(page.getByRole("textbox", { name: "Menu color", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Preview" })).toHaveCount(0);
});

test("email: what is wrong is said, and a kept password never goes to another server", async ({ page }) => {
  let own: object | null = null;
  const sent: object[] = [];
  const cors = { "access-control-allow-origin": "http://localhost:4173" };
  await signIn(page, await someone("owner"), "/settings");
  await expect(page.getByRole("link", { name: "Email" })).toContainText("not set up");
  const settings = await meanwhile("GET", "system/email");
  await page.route(
    (url) => url.pathname === "/v1/system/email",
    async (route) => {
      const body = settings;
      const sendsAs = { ...body.sendsAs, address: own ? "bills@example.com" : null };
      await route.fulfill({ headers: cors, json: { ...body, available: !!own, own, sendsAs } });
    },
  );
  await page.route(
    (url) => url.pathname === "/v1/system/email/smtp",
    async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      const { password, ...rest } = route.request().postDataJSON();
      sent.push({ ...rest, password });
      own = { ...rest, hasPassword: true, updatedAt: new Date().toISOString() };
      await route.fulfill({ status: 200, headers: cors, json: own });
    },
  );
  await page.getByRole("link", { name: "Email" }).click();
  await expect(page.getByRole("heading", { name: "Email isn't set up" })).toBeVisible();
  await press(page, "Add mail server");
  await sheet(page)
    .getByLabel(/^Server/)
    .fill("smtp.example.com");
  await sheet(page)
    .getByLabel(/^Username/)
    .fill("bills");
  await sheet(page).getByLabel("Password").fill("s3cret-one");
  await sheet(page).getByLabel("From address").fill("bills@example.com");
  await send(page, "Save");
  await said(page, /^Mail server saved/);
  expect(sent[0]).toEqual({
    host: "smtp.example.com",
    port: 587,
    tls: "starttls",
    user: "bills",
    fromAddress: "bills@example.com",
    password: "s3cret-one",
  });
  await press(page, "Edit mail server");
  const password = sheet(page).getByLabel("Password");
  await expect(password).not.toHaveAttribute("required");
  await sheet(page)
    .getByLabel(/^Server/)
    .fill("smtp.elsewhere.example");
  await expect(password).toHaveAttribute("required");
  await sheet(page)
    .getByLabel(/^Server/)
    .fill("smtp.example.com");
  await sheet(page).getByLabel("Port").selectOption("465");
  await send(page, "Save");
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ port: 465, tls: "implicit" });
  expect((sent[1] as { password?: string }).password).toBeUndefined();

  // Somebody else moves to another service while the form is open: its password must not come here.
  await press(page, "Edit mail server");
  await sheet(page).getByLabel("From address").fill("office@example.com");
  own = { ...(own ?? {}), host: "smtp.other.example", updatedAt: new Date(Date.now() + 1000).toISOString() };
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Someone else changed");
  expect(sent.length).toBe(2);
});

test("with an outside identity provider, the account page says where to go", async ({ page }) => {
  await page.route(
    (url) => url.pathname === "/v1/me",
    async (route) => {
      const answer = await route.fetch();
      const body = { ...(await answer.json()), issuer: "https://login.example.com/tenant" };
      await route.fulfill({ response: answer, json: body });
    },
  );
  await signIn(page, await someone("dispatcher"), "/account");
  await expect(page.getByText("login.example.com")).toBeVisible();
  await expect(page.getByRole("button", { name: /Edit name|Sign out everywhere/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
});

test("a name is changed, and one signs out everywhere", async ({ page, browser }) => {
  const username = await someone("dispatcher");
  await signIn(page, username, "/account");
  await press(page, "Edit name");
  await sheet(page).getByLabel(/^Name/).fill("Sam Okafor");
  await send(page, "Save");
  await said(page, "Name saved.");
  await expect(page.getByRole("heading", { name: "Sam Okafor" })).toBeVisible();
  const other = await browser.newContext();
  const tab = await other.newPage();
  await signIn(tab, username, "/account");
  await press(page, "Sign out everywhere");
  await send(page, "Sign out everywhere");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect((await accountOf(username)).displayName).toBe("Sam Okafor");
  await expect
    .poll(async () => (await meanwhile("GET", `idp/users/${(await accountOf(username)).id}`)).sessions)
    .toBe(0);
  await other.close();
});

test("the usual papers go to a new customer", async ({ page }, { project }) => {
  test.skip(project.name === "phone", "The company has one list, so only one of the two sizes changes it.");
  const was = await meanwhile("GET", "settings/required-documents");
  await signIn(page, await someone("billing"), "/customers");
  await press(page, "Default documents");
  const scale = sheet(page).getByRole("checkbox", { name: "Scale ticket" });
  await expect(scale).not.toBeChecked();
  await scale.check();
  await send(page, "Save");
  await said(page, "Default documents saved.");
  const made = await meanwhile("POST", "customers", { name: `Papers ${tag()}` });
  expect(made.requiredDocuments).toContain("scale_ticket");
  await meanwhile("PUT", "settings/required-documents", was);
});

test("the settings menu shows the page it is on, and never widens the screen", async ({ page }) => {
  await signIn(page, await someone("owner"), "/settings/modules");
  const menu = page.getByRole("navigation", { name: "Settings" });
  await expect(menu.getByRole("link", { name: /^Modules/ })).toBeInViewport({ ratio: 0.95 });
  await menu.getByRole("link", { name: "Company" }).click();
  await heading(page, "Company");
  await expect(menu.getByRole("link", { name: "Company" })).toBeInViewport({ ratio: 0.95 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
