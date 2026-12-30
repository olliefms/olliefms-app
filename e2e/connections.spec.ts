import { createServer } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";

const SERVER = "http://localhost:3000";
const press = (page: Page, name: string | RegExp) => button(page, name, typeof name === "string").click();
const sheet = (page: Page) => page.getByRole("dialog");
const send = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const row = (page: Page, words: string | RegExp) => page.getByRole("listitem").filter({ hasText: words });
const tag = () => crypto.randomUUID().slice(0, 8);

test("a program is added, connects with what it was given, and is shut out", async ({ page }) => {
  const name = `Tracker ${tag()}`;
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Integrations" }).click();
  await heading(page, "Integrations");
  await press(page, "Add integration");
  await sheet(page).getByLabel("Name").fill(name);
  await send(page, "Add");
  await expect(sheet(page).getByRole("alert")).toContainText("Select at least one");
  const trucks = sheet(page).getByRole("group", { name: "Trucks and trailers", exact: true });
  await trucks.getByRole("checkbox", { name: "Edit" }).check();
  await expect(trucks.getByRole("checkbox", { name: "View" })).toBeChecked();
  await trucks.getByRole("checkbox", { name: "Edit" }).uncheck();
  const where = sheet(page).getByRole("group", { name: "Truck positions", exact: true });
  await where.getByRole("checkbox", { name: "Report" }).check();
  await expect(where.getByRole("checkbox", { name: "View" })).not.toBeChecked();
  await send(page, "Add");

  const given = async (label: string) => sheet(page).getByLabel(label, { exact: true }).inputValue();
  await expect(sheet(page).getByLabel("Token URL", { exact: true })).toBeVisible();
  const id = await given("Client ID");
  const secret = await given("Secret");
  const doors = { token: await given("Token URL"), resource: await given("Resource") };
  const connect = (secret: string) =>
    fetch(doors.token, {
      method: "POST",
      headers: { authorization: `Basic ${btoa(`${id}:${secret}`)}` },
      body: new URLSearchParams({ grant_type: "client_credentials", resource: doors.resource }),
    });
  const answer = await connect(secret);
  expect(answer.status).toBe(200);
  const { access_token: token } = await answer.json();
  const trucksSeen = () =>
    fetch(`${SERVER}/v1/trucks`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.status);
  expect(await trucksSeen()).toBe(200);
  expect((await fetch(`${SERVER}/v1/loads`, { headers: { authorization: `Bearer ${token}` } })).status).toBe(
    403,
  );
  await send(page, "Done");

  await row(page, name).getByRole("link").click();
  await heading(page, name);
  await expect(page.locator(".facts > div").filter({ hasText: "Trucks and trailers" })).toContainText("View");
  await press(page, "New secret");
  await send(page, "Create");
  const next = await given("Secret");
  expect(next).not.toBe(secret);
  await send(page, "Done");
  expect((await connect(secret)).status).toBe(401);
  expect((await connect(next)).status).toBe(200);

  await press(page, "Turn off");
  await send(page, "Turn off");
  await said(page, "is off");
  await expect(page.getByText("Off: no access.")).toBeVisible();
  expect(await trucksSeen()).toBe(403);
  await press(page, "Turn on");
  await send(page, "Turn on");
  await said(page, "is on");
  await press(page, "Remove");
  await send(page, "Remove");
  await heading(page, "Integrations");
  await expect(row(page, name)).toHaveCount(0);
});

test("an app people sign in to is added, and this app can't shut itself out", async ({ page }) => {
  const name = `Reports ${tag()}`;
  await signIn(page, await someone("owner"), "/settings/programs");
  await press(page, "Add sign-in app");
  await sheet(page).getByLabel("Display name").fill(name);
  await sheet(page)
    .getByLabel(/^Redirect URI/)
    .fill("https://reports.example.com/callback");
  await sheet(page)
    .getByLabel(/^Browser, mobile or desktop/)
    .check();
  await send(page, "Add");
  await expect(sheet(page).getByLabel("Client ID", { exact: true })).not.toHaveValue("");
  await expect(sheet(page).getByLabel("Secret", { exact: true })).toHaveCount(0);
  await send(page, "Done");
  await row(page, name).getByRole("link").click();
  await expect(page.getByText("https://reports.example.com/callback")).toBeVisible();
  await page.goto("/settings/programs/olliefms-app");
  await expect(page.getByText("This is the app you're using.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn off" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("an agent that signs in by its web address is shut out, let in and removed", async ({ page }, {
  project,
}) => {
  const name = `Agent for ${project.name}`;
  const host = `${project.name}.example.com`;
  const id = `https://${host}/oauth%2Fclient/metadata.json`;
  await signIn(page, await someone("owner"), "/settings/programs");
  await expect(row(page, name)).toContainText(`Agent from ${host}`);
  await row(page, name).getByRole("link").click();
  await heading(page, name);
  await expect(page.getByText(id)).toBeVisible();
  await page.reload();
  await heading(page, name);
  await press(page, "Turn off");
  await send(page, "Turn off");
  await said(page, "is off");
  // The page has read it again.
  await expect(page.getByRole("button", { name: "Turn on", exact: true })).toBeVisible();
  await press(page, "Remove");
  await expect(sheet(page)).toContainText("This unblocks it");
  await send(page, "Cancel");
  await press(page, "Turn on");
  await send(page, "Turn on");
  await said(page, "is on");
  await expect(page.getByRole("button", { name: "Turn off", exact: true })).toBeVisible();
  await press(page, "Remove");
  await expect(sheet(page)).toContainText("To block it, turn it off instead.");
  await send(page, "Remove");
  await heading(page, "Integrations");
  await expect(row(page, name)).toHaveCount(0);
});

test("a module is set up, connected and turned on", async ({ page }, { project }) => {
  test.skip(project.name === "phone", "The server has one module, which two at once would fight over");
  await meanwhile("PUT", "modules/hello/settings", {});
  await meanwhile("PATCH", "modules/hello", { enabled: false });
  await meanwhile("DELETE", "modules/hello/connect");
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Modules" }).click();
  await row(page, "Counts terminal events").getByRole("link", { name: "Hello" }).click();
  await heading(page, "Hello");
  const fact = (label: string) => page.locator(".facts > div").filter({ hasText: new RegExp(`^${label}`) });
  await expect(fact("Greeting")).toContainText("Hello");
  await press(page, "Edit");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("Howdy");
  await sheet(page).getByLabel(/^Loud/).check();
  await sheet(page)
    .getByLabel(/^Api token/)
    .fill("a secret");
  await send(page, "Save");
  await said(page, "settings saved");
  await expect(fact("Greeting")).toContainText("Howdy");
  await expect(fact("Loud")).toContainText("Yes");
  await expect(fact("Api token")).toContainText("Set (hidden)");

  // Saved again, the secret nobody typed stays. Forgotten, it goes.
  await press(page, "Edit");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("");
  await send(page, "Save");
  await expect(fact("Greeting")).toContainText("Hello");
  await expect(fact("Api token")).toContainText("Set (hidden)");
  await press(page, "Edit");
  await sheet(page)
    .getByRole("checkbox", { name: /^Clear/ })
    .check();
  await send(page, "Save");
  await expect(fact("Api token")).toContainText("Not set");

  // Changed by somebody else meanwhile, nothing is written over.
  await press(page, "Edit");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("Hey");
  await meanwhile("PUT", "modules/hello/settings", { greeting: "Hiya" });
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Someone else changed");
  await send(page, "Cancel");

  let refuse = true;
  await page.route("https://example.com/authorize**", (route) => {
    const asked = new URL(route.request().url()).searchParams;
    const back = new URL(asked.get("redirect_uri") ?? "");
    back.searchParams.set("state", asked.get("state") ?? "");
    if (!refuse) back.searchParams.set("code", "yes");
    back.searchParams.set("account", "Acme Books");
    return route.fulfill({ status: 302, headers: { location: back.href } });
  });
  await press(page, "Connect");
  await expect(page.getByRole("alert")).toContainText("Connection failed");
  refuse = false;
  await press(page, "Connect");
  await expect(page.getByText(/^Connected to Acme Books since/)).toBeVisible();
  await press(page, "Disconnect");
  await send(page, "Disconnect");
  await expect(page.getByText(/^Not connected/)).toBeVisible();

  await press(page, "Turn on");
  await send(page, "Turn on");
  await said(page, "Hello is on");
  await expect(fact("Status")).toContainText("On");
});

test("a webhook is added, tested, changed and turned off by an owner", async ({ page, browser }) => {
  const got: { url?: string; signed: boolean }[] = [];
  let status = 500;
  const there = createServer((request, response) => {
    got.push({ url: request.url, signed: !!request.headers["webhook-signature"] });
    request.resume();
    response.writeHead(status).end("not today");
  });
  await new Promise<void>((resolve) => there.listen(0, "127.0.0.1", resolve));
  const { port } = there.address() as { port: number };
  const name = `Chat ${tag()}`;
  try {
    await signIn(page, await someone("dispatcher"), "/notifications/choices");
    await page.getByRole("link", { name: "Webhooks" }).click();
    await press(page, "Add webhook");
    await sheet(page).getByLabel("URL").fill(`http://127.0.0.1:${port}/hook`);
    await sheet(page).getByLabel("Name").fill(name);
    await sheet(page).getByLabel("Selected events").check();
    await send(page, "Add");
    await expect(sheet(page).getByRole("alert")).toContainText("Select at least one");
    await sheet(page).getByLabel("Trip running late").check();
    await send(page, "Add");
    await expect(sheet(page).getByLabel("Secret", { exact: true })).toHaveValue(/^whsec_/);
    await send(page, "Done");
    await row(page, name).getByRole("link").click();
    await heading(page, name);
    await expect(page.locator(".facts > div").filter({ hasText: "What" })).toContainText("Trip running late");
    await press(page, "Send test");
    // One that failed is sent again by itself, so there can be more than one by the time it is looked at.
    await expect(page.getByText(/not today/).first()).toBeVisible();
    status = 200;
    await press(page, "Send test");
    await expect(page.getByText("Delivered").first()).toBeVisible();
    expect(got[0]).toEqual({ url: "/hook", signed: true });

    await press(page, "Edit");
    await sheet(page)
      .getByLabel(/^All events/)
      .check();
    await send(page, "Save");
    await expect(page.getByText("All notifications")).toBeVisible();

    // What goes by webhook is chosen beside the rest.
    await page.goto("/notifications/choices");
    await page.getByLabel("Trip running late, by webhook").uncheck();
    await press(page, "Save");
    await said(page, "Preferences saved.");
    await page.goto("/notifications/webhooks");
    await row(page, name).getByRole("link").click();

    const theirs = await browser.newContext();
    const owner = await theirs.newPage();
    await signIn(owner, await someone("owner"), "/settings/programs");
    await row(owner, name)
      .getByRole("button", { name: /^Turn off/ })
      .click();
    await send(owner, "Turn off");
    await said(owner, "Webhook turned off.");
    await theirs.close();

    await page.reload();
    await expect(page.getByText(/^Off\b/)).toBeVisible();
    await press(page, "Turn on");
    await send(page, "Turn on");
    await said(page, "is on");
    await press(page, "Remove");
    await send(page, "Remove");
    await heading(page, "Webhooks");
    await expect(row(page, name)).toHaveCount(0);
  } finally {
    there.close();
  }
});

test("an owner makes the account that brings a company's v2 records in", async ({ page }) => {
  const name = `Move from v2 ${tag()}`;
  await signIn(page, await someone("owner"), "/settings/programs");
  await press(page, "Add integration");
  await sheet(page).getByLabel("Name").fill(name);
  const all = sheet(page).getByRole("group", { name: "All company records", exact: true });
  await all.getByRole("checkbox", { name: "Export" }).check();
  await expect(sheet(page).getByRole("status")).toHaveText(
    "Warning: it can download everything, including pay and license details.",
  );
  await all.getByRole("checkbox", { name: "Export" }).uncheck();
  await all.getByRole("checkbox", { name: "Import from OllieFMS v2" }).check();
  await expect(sheet(page).getByRole("status")).toHaveText("Warning: it can replace the company's records.");
  await send(page, "Add");

  const given = async (label: string) => sheet(page).getByLabel(label, { exact: true }).inputValue();
  await expect(sheet(page).getByLabel("Token URL", { exact: true })).toBeVisible();
  const answer = await fetch(await given("Token URL"), {
    method: "POST",
    headers: { authorization: `Basic ${btoa(`${await given("Client ID")}:${await given("Secret")}`)}` },
    body: new URLSearchParams({ grant_type: "client_credentials", resource: await given("Resource") }),
  });
  const { access_token: token } = await answer.json();
  const seen = (path: string) =>
    fetch(`${SERVER}/v1/${path}`, { headers: { authorization: `Bearer ${token}` } }).then((r) => r.status);
  expect(await seen("imports/v2")).toBe(200);
  expect(await seen("export")).toBe(403);
  await send(page, "Done");
  await row(page, name).getByRole("link").click();
  await expect(page.getByText("All company records")).toBeVisible();
});

test("somebody who isn't an owner may be let export, keeps it when other access changes, and loses it", async ({
  page,
}) => {
  const theirs = await someone("billing");
  const account = async () => (await meanwhile("GET", `idp/users?username=${theirs}`)).items[0];
  const { id } = await account();
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  const all = sheet(page).getByRole("group", { name: "All company records", exact: true });
  const saved = async (scopes: string[]) => {
    await send(page, "Save");
    await expect(sheet(page)).toHaveCount(0);
    expect((await account()).extraScopes.sort()).toEqual(scopes);
  };
  await press(page, "Edit extra access");
  await all.getByRole("checkbox", { name: "Export" }).check();
  await expect(sheet(page).getByRole("status")).toContainText("will be able to download everything");
  await saved(["olliefms:company:export"]);
  await press(page, "Edit extra access");
  await sheet(page)
    .getByRole("group", { name: "Terminals and fleets", exact: true })
    .getByRole("checkbox", { name: "Edit" })
    .check();
  await expect.poll(async () => all.getByRole("checkbox", { name: "Export" }).isChecked()).toBe(true);
  await saved(["olliefms:company:export", "olliefms:terminals:write"]);
  await press(page, "Edit extra access");
  await all.getByRole("checkbox", { name: "Export" }).uncheck();
  await saved(["olliefms:terminals:write"]);
});

test("access can be changed again before the page has read the last change", async ({ page }) => {
  const theirs = await someone("billing");
  const { id } = (await meanwhile("GET", `idp/users?username=${theirs}`)).items[0];
  await signIn(page, await someone("owner"), `/settings/people/${id}`);
  const box = (group: string, name: string) =>
    sheet(page).getByRole("group", { name: group, exact: true }).getByRole("checkbox", { name });
  await press(page, "Edit extra access");
  await box("Terminals and fleets", "Edit").check();
  let reads = 0;
  // The first read is the form's own check. The page's comes after it.
  await page.route(`**/v1/idp/users/${id}`, async (route) => {
    if (reads++) await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await send(page, "Save");
  await expect(sheet(page)).toHaveCount(0);
  await press(page, "Edit extra access");
  await expect(box("Terminals and fleets", "Edit")).toBeChecked({ timeout: 1000 });
  await box("All company records", "Export").check();
  await send(page, "Save");
  await expect(sheet(page)).toHaveCount(0);
});

test("somebody who isn't an owner has no programs or modules to look at", async ({ page }) => {
  await signIn(page, await someone("fleet_manager"), "/settings");
  await heading(page, "Users");
  await expect(page.getByRole("link", { name: "Integrations" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Modules" })).toHaveCount(0);
  await page.goto("/settings/support-access");
  await expect(page.getByRole("heading", { name: "Support access" })).toHaveCount(0);
  await page.goto("/settings/modules");
  await expect(page.getByRole("heading", { name: "Modules" })).toHaveCount(0);
});

test("an owner sees when support looked at the company's setup, and nothing before that", async ({
  page,
}) => {
  let items: { at: string; by: string; reason: string }[] | null = [
    { at: "2026-03-02T15:04:00.000Z", by: "Sam", reason: "You wrote that invoices don't arrive" },
    { at: "2026-02-01T10:00:00.000Z", by: "Kim", reason: "Tablet offline" },
  ];
  await page.route("**/v1/settings/support-access", async (route) => {
    // Only the operator's own service can make a look, so these are stand-ins. Null: a server from before the call.
    if (!items) return route.fulfill({ status: 404, json: { code: "not-found" } });
    const answer = await route.fetch();
    expect(await answer.json()).toEqual({ items: [] });
    await route.fulfill({ response: answer, json: { items } });
  });
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Support access" }).click();
  await heading(page, "Support access");
  await expect(page.getByRole("row").nth(1)).toContainText("Sam");
  await expect(page.getByRole("row").nth(1)).toContainText("invoices don't arrive");
  await expect(page.getByRole("row")).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  for (const none of [[], null]) {
    items = none;
    await page.reload();
    await expect(page.getByText("None yet.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Support access" })).toHaveCount(0);
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a company with no modules has none in its menu", async ({ page }) => {
  await page.route("**/v1/modules", async (route) => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, json: { items: [] } });
  });
  await signIn(page, await someone("owner"), "/settings");
  // Reloading sooner would break off the sign-in.
  await expect(page.getByRole("link", { name: "Integrations" })).toBeVisible();
  const read = page.waitForResponse("**/v1/modules");
  await page.reload();
  await read;
  await expect(page.getByRole("link", { name: "Integrations" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Modules" })).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
