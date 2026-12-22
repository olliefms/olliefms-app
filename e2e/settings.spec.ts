import { expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { heading, meanwhile, PASSWORD, signIn, someone } from "./people.js";

const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).click();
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
  await page.getByRole("link", { name: "People" }).click();
  await press(page, "Add somebody");
  await sheet(page).getByLabel("Name", { exact: true }).fill(`Dana Whitfield ${id}`);
  await sheet(page)
    .getByLabel(/^User name/)
    .fill(`Dana.${id}`);
  await send(page, "Add them");
  await expect(sheet(page).getByRole("alert")).toContainText("Tick at least one");
  await sheet(page)
    .getByRole("checkbox", { name: /^Dispatcher/ })
    .check();
  await send(page, "Add them");
  await send(page, "Make the link");
  const link = await sheet(page).getByLabel("Link", { exact: true }).inputValue();
  // Escape by mistake doesn't lose it.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(sheet(page).getByLabel("Link", { exact: true })).toHaveValue(link);
  await send(page, "I have it, close this");
  await expect(row(page, `Dana Whitfield ${id}`)).toContainText("Dispatcher");

  const theirs = await browser.newContext();
  const tab = await theirs.newPage();
  await tab.goto(link);
  for (const box of await tab.locator('input[type="password"]').all()) await box.fill(PASSWORD);
  await tab.locator('button[type="submit"]').first().click();
  await expect(tab.locator('input[type="password"]').nth(1)).toHaveCount(0);
  await signIn(tab, `dana.${id}`, "/trips");
  await heading(tab, "Trips");
  await tab.goto("/settings");
  await expect(tab.getByRole("link", { name: "Trips", exact: true }).first()).toBeVisible();
  await expect(tab.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await theirs.close();
});

test("roles, more access, and an account turned off and on", async ({ page }) => {
  const username = await someone("billing");
  const { id } = await accountOf(username);
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  const line = (label: string) => page.locator(".facts > div").filter({ hasText: label });
  await expect(line("Customers' payments")).toContainText("See, change");
  await press(page, "Give more access");
  const drivers = sheet(page).getByRole("group", { name: "Drivers", exact: true });
  await drivers.getByRole("checkbox", { name: "Change" }).check();
  await expect(drivers.getByRole("checkbox", { name: "See" })).toBeChecked();
  await drivers.getByRole("checkbox", { name: "Change" }).uncheck();
  // What comes with the role can't be taken away here.
  await expect(
    sheet(page).getByRole("group", { name: "Loads", exact: true }).getByRole("checkbox", { name: "See" }),
  ).toBeDisabled();
  await send(page, "Save");
  await said(page, /access is saved/);
  await expect(page.getByText("And besides: drivers (see)")).toBeVisible();

  await press(page, "Change roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Safety/ })
    .check();
  await send(page, "Save");
  await said(page, /roles are saved/);
  await expect(page.getByText("Billing, Safety")).toBeVisible();
  expect((await accountOf(username)).extraScopes).toEqual(["olliefms:drivers:read"]);

  await press(page, "Turn the account off");
  await send(page, "Turn it off");
  await said(page, /is turned off/);
  await expect(page.getByRole("button", { name: "Make a sign-in link" })).toHaveCount(0);
  expect((await accountOf(username)).status).toBe("disabled");
  await press(page, "Turn the account on");
  await send(page, "Turn it on");
  await said(page, /can sign in again/);
  expect((await accountOf(username)).status).toBe("active");
});

test("a lost phone: somebody is signed out everywhere, and can sign in again", async ({ page, browser }) => {
  const username = await someone("billing");
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, username, "/billing");
  await signIn(page, await someone("owner"), `/settings/people/${(await accountOf(username)).id}`);
  const facts = page.locator(".facts").filter({ hasText: "Signed in" });
  await expect(facts).toContainText(/Signed inIn \d+ browser/);
  await expect(facts).toContainText("Last seen");
  await press(page, "Sign them out everywhere");
  await send(page, "Sign them out");
  await said(page, /is being signed out everywhere/);
  await expect(facts).toContainText("Signed inNowhere");
  expect((await accountOf(username)).status).toBe("active");
  await theirs.context().close();
});

test("roles somebody else changed meanwhile aren't written over", async ({ page }) => {
  const { id } = await accountOf(await someone("billing"));
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  await press(page, "Change roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Safety/ })
    .check();
  await meanwhile("PUT", `idp/users/${id}/roles`, { roles: ["driver"] });
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Somebody else changed");
  expect((await meanwhile("GET", `idp/users/${id}`)).roles).toEqual(["driver"]);
});

test("a fleet manager can't touch an owner, nor make one, nor see the company's settings", async ({
  page,
}) => {
  const owner = await accountOf(await someone("owner"));
  await signIn(page, await someone("fleet_manager"), "/settings");
  await heading(page, "Settings");
  await expect(page.getByRole("link", { name: "Truck tablets" })).toBeVisible();
  for (const name of ["Company", "Email", "How the fleet is run"])
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
  await page.goto(`/settings/people/${owner.id}`);
  await expect(page.getByText("can do more here than you can")).toBeVisible();
  await expect(page.getByRole("button", { name: /Change roles|sign-in link|account off/ })).toHaveCount(0);
  await page.goto("/settings/people");
  await press(page, "Add somebody");
  await expect(sheet(page).getByRole("checkbox", { name: /^Fleet manager/ })).toBeVisible();
  await expect(sheet(page).getByRole("checkbox", { name: /^Owner/ })).toHaveCount(0);
});

test("somebody who may change access can't give what they lack, and is told why", async ({ page }) => {
  const { id } = await accountOf(await someone("driver"));
  await signIn(page, await someone(["users:read", "users:write"]), `/settings/people/${id}`);
  await press(page, "Change roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Billing/ })
    .check();
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("access that you don't have yourself");
});

test("someone who gives up their own role is warned", async ({ page }) => {
  const username = await someone("owner");
  await signIn(page, username, `/settings/people/${(await accountOf(username)).id}`);
  await press(page, "Change roles");
  await sheet(page)
    .getByRole("checkbox", { name: /^Owner/ })
    .uncheck();
  await expect(sheet(page).getByText("taking this away from yourself")).toBeVisible();
});

test("nobody turns off their own account", async ({ page }) => {
  const username = await someone("owner");
  await signIn(page, username, `/settings/people/${(await accountOf(username)).id}`);
  await expect(page.getByRole("heading", { name: "What you can do" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn the account off" })).toHaveCount(0);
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
  await expect(page.getByText("Your identity provider keeps")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add somebody" })).toHaveCount(0);
  await press(page, `Turn off ${username}`);
  await send(page, "Turn it off");
  await said(page, /is kept out/);
  expect((await meanwhile("GET", `principals/${principalId}`)).status).toBe("disabled");
});

test("a truck's tablet is added, given a new secret and retired", async ({ page }) => {
  const { tag: name, truck } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/settings/tablets");
  await press(page, "Add a tablet");
  await sheet(page).getByRole("combobox", { name: "Truck" }).fill(truck.unitNumber);
  await page.getByRole("option", { name: new RegExp(truck.unitNumber) }).click();
  await sheet(page)
    .getByLabel(/^What to call it/)
    .fill(`Cab ${name}`);
  await send(page, "Add it");
  const secret = sheet(page).getByLabel("Secret", { exact: true });
  const first = await secret.inputValue();
  expect(first.length).toBeGreaterThan(20);
  await send(page, "I have it, close this");
  await expect(row(page, `Cab ${name}`)).toContainText(`Truck ${truck.unitNumber}`);
  await expect(row(page, `Cab ${name}`)).toContainText("Not set up yet");
  await press(page, `New secret for Cab ${name}`);
  await send(page, "Make it");
  await expect(secret).not.toHaveValue(first);
  await send(page, "I have it, close this");
  await press(page, `Retire Cab ${name}`);
  await send(page, "Retire it");
  await said(page, /is retired/);
  await expect(row(page, `Cab ${name}`)).toHaveCount(0);
  await page.getByLabel(/^Show/).selectOption("true");
  await expect(row(page, `Cab ${name}`)).toContainText("Retired");
});

test("a terminal is added, changed and closed", async ({ page }) => {
  const name = `Yard ${tag()}`;
  // One of its own is never the main one, so the fleet's clock stays as it is for the other tests.
  if (!(await meanwhile("GET", "terminals?limit=1")).items.length)
    await meanwhile("POST", "terminals", { name: `First ${tag()}`, timezone: "UTC" });
  await signIn(page, await someone("fleet_manager"), "/settings/terminals");
  await press(page, "Add a terminal");
  await sheet(page).getByLabel("Name", { exact: true }).fill(name);
  await sheet(page).getByLabel("Time zone").selectOption({ label: "Mountain" });
  await send(page, "Add it");
  await said(page, `${name} is added.`);
  await expect(row(page, name)).toContainText("Mountain time");
  await press(page, `Edit ${name}`);
  await sheet(page).getByLabel("Time zone").selectOption({ label: "Central" });
  await send(page, "Save");
  await said(page, `${name} is saved.`);
  await expect(row(page, name)).toContainText("Central time");
  await press(page, `Close ${name}`);
  await send(page, "Close it");
  await said(page, `${name} is closed.`);
  await expect(row(page, name)).toHaveCount(0);
});

test("a fleet setting is the company's own until it goes back to the server's", async ({ page }, {
  project,
}) => {
  // The two sizes run at once, so each has one of its own.
  const [label, value] =
    project.name === "phone" ? ["After the load is delivered", 11] : ["At most, whatever happens", 45];
  await signIn(page, await someone("owner"), "/settings/rules");
  const line = page.locator(".rules > div").filter({ hasText: label });
  await press(page, "Change customers' tracking links");
  const sent: unknown[] = [];
  page.on("request", (request) => request.method() === "PATCH" && sent.push(request.postDataJSON()));
  await sheet(page)
    .getByLabel(new RegExp(`^${label}`))
    .fill(String(value));
  await send(page, "Save");
  await said(page, "Customers' tracking links: saved.");
  await expect(line).toContainText(`${value} days`);
  await expect(line).toContainText("Your choice. The server says");
  expect(Object.values(sent[0] as object)).toEqual([String(value)]);
  await press(page, "Change customers' tracking links");
  await sheet(page)
    .getByLabel(new RegExp(`^${label}`))
    .fill("");
  await send(page, "Save");
  await expect(line).not.toContainText("Your choice");
  expect(Object.values(sent[1] as object)).toEqual([null]);
});

test("a big logo is made smaller, and the company's name is saved", async ({ page }, { project }) => {
  test.skip(project.name === "phone", "The company has one logo, so only one of the two sizes changes it.");
  await signIn(page, await someone("owner"), "/settings/company");
  const picture = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 2400, height: 800 });
    const pen = canvas.getContext("2d");
    if (pen) pen.fillStyle = "#0a5";
    pen?.fillRect(0, 0, 2400, 800);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  await page
    .getByLabel("A picture of your logo")
    .setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
  await said(page, "Your logo is saved.");
  const logo = page.getByRole("img", { name: /'s logo$/ });
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1024);
  await press(page, "Change");
  await sheet(page)
    .getByLabel(/^Name your customers/)
    .fill("Blue Mesa Freight");
  await sheet(page).getByLabel("Send replies to").fill("office@example.com");
  await send(page, "Save");
  await said(page, "Your company's details are saved.");
  await expect(page.getByText("office@example.com")).toBeVisible();
  // Invoices are PDFs, which can't show a WebP.
  const webp = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 100 });
    canvas.getContext("2d")?.fillRect(0, 0, 300, 100);
    return canvas.toDataURL("image/webp").split(",")[1] ?? "";
  });
  const kept = page.waitForRequest((asked) => asked.method() === "PUT" && asked.url().endsWith("/logo"));
  await page
    .getByLabel("A picture of your logo")
    .setInputFiles({ name: "logo.webp", mimeType: "image/webp", buffer: Buffer.from(webp, "base64") });
  expect((await kept).headers()["content-type"]).toContain("image/png");
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(300);
  await press(page, "Remove");
  await send(page, "Remove it");
  await said(page, "Your logo is removed.");
  await meanwhile("PATCH", "system/brand", { displayName: null, replyTo: null });
});

test("email: what is wrong is said, and a kept password never goes to another server", async ({ page }) => {
  let own: object | null = null;
  const sent: object[] = [];
  const cors = { "access-control-allow-origin": "http://localhost:4173" };
  await signIn(page, await someone("owner"), "/settings");
  await expect(row(page, "How invoices, statements")).toContainText("Not set up");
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
  await expect(page.getByText("can't be emailed yet")).toBeVisible();
  await press(page, "Use your own mail server");
  await sheet(page)
    .getByLabel(/^Server/)
    .fill("smtp.example.com");
  await sheet(page)
    .getByLabel(/^User name/)
    .fill("bills");
  await sheet(page).getByLabel("Password").fill("s3cret-one");
  await sheet(page).getByLabel("Send from the address").fill("bills@example.com");
  await send(page, "Save");
  await said(page, /mail server is saved/);
  expect(sent[0]).toEqual({
    host: "smtp.example.com",
    port: 587,
    tls: "starttls",
    user: "bills",
    fromAddress: "bills@example.com",
    password: "s3cret-one",
  });
  await press(page, "Change your mail server");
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
  await press(page, "Change your mail server");
  await sheet(page).getByLabel("Send from the address").fill("office@example.com");
  own = { ...(own ?? {}), host: "smtp.other.example", updatedAt: new Date(Date.now() + 1000).toISOString() };
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Somebody else changed");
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
  await expect(page.getByRole("button", { name: /Change your name|Sign out everywhere/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
});

test("a name is changed, and one signs out everywhere", async ({ page, browser }) => {
  const username = await someone("dispatcher");
  await signIn(page, username, "/account");
  await press(page, "Change your name");
  await sheet(page).getByLabel(/^Name/).fill("Sam Okafor");
  await send(page, "Save");
  await said(page, "Your name is saved.");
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
  await press(page, "Usual papers");
  const scale = sheet(page).getByRole("checkbox", { name: "Scale ticket" });
  await expect(scale).not.toBeChecked();
  await scale.check();
  await send(page, "Save");
  await said(page, "The usual papers are saved.");
  const made = await meanwhile("POST", "customers", { name: `Papers ${tag()}` });
  expect(made.requiredDocuments).toContain("scale_ticket");
  await meanwhile("PUT", "settings/required-documents", was);
});
