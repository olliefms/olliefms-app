import { createServer } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";

const SERVER = "http://localhost:3000";
const press = (page: Page, name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" }).click();
const sheet = (page: Page) => page.getByRole("dialog");
const send = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const row = (page: Page, words: string | RegExp) => page.getByRole("listitem").filter({ hasText: words });
const tag = () => crypto.randomUUID().slice(0, 8);

test("a program is added, connects with what it was given, and is shut out", async ({ page }) => {
  const name = `Tracker ${tag()}`;
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Connected programs" }).click();
  await heading(page, "Connected programs");
  await press(page, "Add a program");
  await sheet(page).getByLabel("What to call it").fill(name);
  await send(page, "Add it");
  await expect(sheet(page).getByRole("alert")).toContainText("Tick at least one");
  const trucks = sheet(page).getByRole("group", { name: "Trucks and trailers", exact: true });
  await trucks.getByRole("checkbox", { name: "Change" }).check();
  await expect(trucks.getByRole("checkbox", { name: "See" })).toBeChecked();
  await trucks.getByRole("checkbox", { name: "Change" }).uncheck();
  const where = sheet(page).getByRole("group", { name: "Where trucks are", exact: true });
  await where.getByRole("checkbox", { name: "Report" }).check();
  await expect(where.getByRole("checkbox", { name: "See" })).not.toBeChecked();
  await send(page, "Add it");

  const given = async (label: string) => sheet(page).getByLabel(label, { exact: true }).inputValue();
  await expect(sheet(page).getByLabel("Token address", { exact: true })).toBeVisible();
  const id = await given("Client id");
  const secret = await given("Secret");
  const doors = { token: await given("Token address"), resource: await given("Resource") };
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
  await send(page, "I have it, close this");

  await row(page, name).getByRole("link").click();
  await heading(page, name);
  await expect(page.locator(".facts > div").filter({ hasText: "Trucks and trailers" })).toContainText("See");
  await press(page, "Make a new secret");
  await send(page, "Make it");
  const next = await given("Secret");
  expect(next).not.toBe(secret);
  await send(page, "I have it, close this");
  expect((await connect(secret)).status).toBe(401);
  expect((await connect(next)).status).toBe(200);

  await press(page, "Turn off");
  await send(page, "Turn it off");
  await said(page, "is turned off");
  await expect(page.getByText("This program is turned off")).toBeVisible();
  expect(await trucksSeen()).toBe(403);
  await press(page, "Turn on");
  await send(page, "Turn it on");
  await said(page, "is on again");
  await press(page, "Remove");
  await send(page, "Remove it");
  await heading(page, "Connected programs");
  await expect(row(page, name)).toHaveCount(0);
});

test("an app people sign in to is added, and this app can't shut itself out", async ({ page }) => {
  const name = `Reports ${tag()}`;
  await signIn(page, await someone("owner"), "/settings/programs");
  await press(page, "Add an app people sign in to");
  await sheet(page).getByLabel("What people see it called").fill(name);
  await sheet(page)
    .getByLabel(/^The address it comes back to/)
    .fill("https://reports.example.com/callback");
  await sheet(page)
    .getByLabel(/^In a browser/)
    .check();
  await send(page, "Add it");
  await expect(sheet(page).getByLabel("Client id", { exact: true })).not.toHaveValue("");
  await expect(sheet(page).getByLabel("Secret", { exact: true })).toHaveCount(0);
  await send(page, "I have it, close this");
  await row(page, name).getByRole("link").click();
  await expect(page.getByText("https://reports.example.com/callback")).toBeVisible();
  await page.goto("/settings/programs/olliefms-app");
  await expect(page.getByText("This is the app you are using now")).toBeVisible();
  await expect(page.getByRole("button", { name: "Turn off" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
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
  await press(page, "Change");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("Howdy");
  await sheet(page).getByLabel(/^Loud/).check();
  await sheet(page)
    .getByLabel(/^Api token/)
    .fill("a secret");
  await send(page, "Save");
  await said(page, "settings are saved");
  await expect(fact("Greeting")).toContainText("Howdy");
  await expect(fact("Loud")).toContainText("Yes");
  await expect(fact("Api token")).toContainText("Set, and not shown");

  // Saved again, the secret nobody typed stays. Forgotten, it goes.
  await press(page, "Change");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("");
  await send(page, "Save");
  await expect(fact("Greeting")).toContainText("Hello");
  await expect(fact("Api token")).toContainText("Set, and not shown");
  await press(page, "Change");
  await sheet(page)
    .getByRole("checkbox", { name: /^Forget it/ })
    .check();
  await send(page, "Save");
  await expect(fact("Api token")).toContainText("Not set");

  // Changed by somebody else meanwhile, nothing is written over.
  await press(page, "Change");
  await sheet(page)
    .getByLabel(/^Greeting/)
    .fill("Hey");
  await meanwhile("PUT", "modules/hello/settings", { greeting: "Hiya" });
  await send(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("Somebody else changed");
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
  await expect(page.getByRole("alert")).toContainText("That didn't connect");
  refuse = false;
  await press(page, "Connect");
  await expect(page.getByText(/^Connected to Acme Books since/)).toBeVisible();
  await press(page, "Disconnect");
  await send(page, "Disconnect it");
  await expect(page.getByText(/^Not connected/)).toBeVisible();

  await press(page, "Turn on");
  await send(page, "Turn it on");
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
    await press(page, "Add a webhook");
    await sheet(page).getByLabel("The address to send to").fill(`http://127.0.0.1:${port}/hook`);
    await sheet(page).getByLabel("What to call it, if you like").fill(name);
    await sheet(page).getByLabel("Only what I tick").check();
    await send(page, "Add it");
    await expect(sheet(page).getByRole("alert")).toContainText("Tick at least one");
    await sheet(page).getByLabel("A trip is running late").check();
    await send(page, "Add it");
    await expect(sheet(page).getByLabel("Secret", { exact: true })).toHaveValue(/^whsec_/);
    await send(page, "I have it, close this");
    await row(page, name).getByRole("link").click();
    await heading(page, name);
    await expect(page.locator(".facts > div").filter({ hasText: "What" })).toContainText(
      "A trip is running late",
    );
    await press(page, "Send a test");
    await expect(page.getByText(/not today/)).toBeVisible();
    status = 200;
    await press(page, "Send a test");
    await expect(page.getByText("Arrived")).toBeVisible();
    expect(got[0]).toEqual({ url: "/hook", signed: true });

    await press(page, "Change");
    await sheet(page)
      .getByLabel(/^Everything/)
      .check();
    await send(page, "Save");
    await expect(page.getByText("Everything you hear about")).toBeVisible();

    // What goes by webhook is chosen beside the rest.
    await page.goto("/notifications/choices");
    await page.getByLabel("A trip is running late, by webhook").uncheck();
    await press(page, "Save");
    await said(page, "Your choices are saved.");
    await page.goto("/notifications/webhooks");
    await row(page, name).getByRole("link").click();

    const theirs = await browser.newContext();
    const owner = await theirs.newPage();
    await signIn(owner, await someone("owner"), "/settings/programs");
    await row(owner, name)
      .getByRole("button", { name: /^Turn off/ })
      .click();
    await send(owner, "Turn it off");
    await said(owner, "The webhook is turned off");
    await theirs.close();

    await page.reload();
    await expect(page.getByText(/^Turned off/)).toBeVisible();
    await press(page, "Turn on");
    await send(page, "Turn it on");
    await said(page, "is on");
    await press(page, "Remove");
    await send(page, "Remove it");
    await heading(page, "Webhooks");
    await expect(row(page, name)).toHaveCount(0);
  } finally {
    there.close();
  }
});

test("somebody who isn't an owner has no programs or modules to look at", async ({ page }) => {
  await signIn(page, await someone("fleet_manager"), "/settings");
  await heading(page, "Settings");
  await expect(page.getByRole("link", { name: "Connected programs" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Modules" })).toHaveCount(0);
  await page.goto("/settings/modules");
  await expect(page.getByRole("heading", { name: "Modules" })).toHaveCount(0);
});
