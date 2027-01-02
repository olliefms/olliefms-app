import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
const row = (page: Page, number: string) =>
  page.getByRole("listitem").filter({ hasText: `L-${number}-${world.tag}` });
const group = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });

test("Loads opens on what needs somebody, and where every load stands", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads");
  await heading(page, "Loads");
  const needs = page.getByRole("region", { name: /need/ });
  await expect(needs.getByRole("listitem").filter({ hasText: `L-10499-${world.tag}` })).toContainText(
    "Dallas to Fort Worth, pickup unassigned",
  );
  await expect(needs.getByRole("listitem").filter({ hasText: `L-10478-${world.tag}` })).toContainText(
    "needs proof of delivery",
  );
  await expect(row(page, "10499").and(group(page, /^Unassigned/).getByRole("listitem"))).toBeVisible();
  await expect(row(page, "10482").and(group(page, /^In transit/).getByRole("listitem"))).toContainText(
    `T-2291-${world.tag}`,
  );
  await expect(row(page, "10478").and(group(page, /^Delivered/).getByRole("listitem"))).toContainText(
    "Needs Proof of delivery",
  );
  await expect(row(page, "10503").and(group(page, /^Awaiting pickup/).getByRole("listitem"))).toContainText(
    "$2,345.00",
  );
});

test("a load without a trip is put on the nearest truck that is free", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.uncovered}`);
  await page.getByRole("button", { name: "Plan trip" }).last().click();
  const dialog = page.getByRole("dialog");
  const more = dialog.getByRole("button", { name: /^Show \d+ more$/ });
  await expect(dialog.getByRole("radio").nth(1)).toBeVisible();
  if (await more.isVisible()) await more.click();
  // Grace's truck stands in Dallas, and Marcus's is on the road then.
  const grace = dialog.locator("label").filter({ hasText: `112-${world.tag}` });
  await expect(grace).toContainText(/Free now, ~\d+ mi away/, { timeout: 15_000 });
  await expect(dialog.locator("label").filter({ hasText: `130-${world.tag}` })).toContainText(
    `On T-2299-${world.tag} at that time`,
  );
  await expect(grace).toContainText("no driver seated");
  const driver = dialog.getByRole("combobox", { name: "Driver" }).locator("option:checked");
  const luis = dialog.locator("label").filter({ hasText: `130-${world.tag}` });
  await expect(luis).toContainText(`no driver seated (Luis Moreno ${world.tag} on T-2299-${world.tag})`);
  // Luis is on another trip then, and Grace drove hers last.
  await luis.getByRole("radio").check();
  await expect(driver).toHaveText("Unassigned");
  await grace.getByRole("radio").check();
  await expect(driver).toHaveText(`Grace Kim ${world.tag}`);
  await dialog.getByRole("combobox", { name: "Driver" }).selectOption(`Grace Kim ${world.tag}`);
  await dialog.getByRole("button", { name: "Create trip" }).click();
  await expect(page.getByRole("status").filter({ hasText: "created, with truck" })).toContainText(
    `truck 112-${world.tag} and Grace Kim ${world.tag}`,
  );
  await expect(group(page, "Trip").getByRole("listitem")).toContainText(`truck 112-${world.tag}`);
});

test("one load shows the order, the money and its trip, and takes a paper", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.delivered}`);
  await heading(page, "Fort Worth to Dallas, $2,345.00");
  await expect(page.getByText(`T-2288-${world.tag}`).first()).toBeVisible();
  await page.getByRole("button", { name: "Add proof of delivery" }).click();
  await page.getByLabel("PDF or page images").setInputFiles({
    name: "pod.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(group(page, "Documents").getByRole("listitem")).toContainText("Proof of delivery");
  await expect(page.getByRole("heading", { name: "Next steps" })).toHaveCount(0);
  await group(page, "Documents").getByRole("button", { name: /^View/ }).click();
  await expect(page.getByRole("dialog", { name: "Proof of delivery" })).toBeVisible();
});

test("a load is made, then only what changed is sent", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads/new");
  const pick = async (label: string, q: string, nth = 0) => {
    const box = page.getByRole("combobox", { name: label }).nth(nth);
    await box.fill(q);
    await page.getByRole("option", { name: q }).first().click();
    await expect(box).toHaveValue(q);
  };
  await pick("Customer", `Northgate Foods ${world.tag}`);
  await page.getByLabel("Load number").fill(`L-NEW-${test.info().project.name}-${world.tag}`);
  await pick("Place", `Northgate Dallas ${world.tag}`, 0);
  await pick("Place", `Northgate Memphis ${world.tag}`, 1);
  await page.getByLabel("Time (local)").nth(0).fill("2031-03-04T08:00");
  await page.getByRole("combobox", { name: "Time" }).nth(1).selectOption("Not scheduled");
  await page.getByLabel("Amount, $").fill("1500.5");
  await page.getByRole("button", { name: "Create load" }).click();
  await heading(page, "Dallas to Memphis, $1,500.50");
  await expect(page.getByText("Tue, Mar 4 2031, 8:00 am")).toBeVisible();
  await expect(page.getByText("No appointment")).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Commodity").fill("Paper");
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await sent).postDataJSON()).toEqual({ commodity: "Paper" });
  await expect(page.getByText("Paper", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Cancel load" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel load" }).click();
  await expect(page.getByRole("heading", { name: /^Canceled/ })).toBeVisible();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("heading", { name: /^Canceled/ })).toHaveCount(0);
});

const newLoad = (number: string, more: object = {}) =>
  meanwhile("POST", "loads", {
    loadNumber: `L-${number}-${crypto.randomUUID().slice(0, 6)}`,
    customerId: world.customer,
    ...more,
  });

test("a change somebody else made is not written over, and one that meets no other is saved", async ({
  page,
}) => {
  const { id } = await newLoad("EDIT", { notes: "Old note" });
  await signIn(page, await someone("dispatcher"), `/loads/${id}`);
  await expect(page.getByText("Old note")).toBeVisible();
  // Changed after the page read it: the form opens on how it is now.
  await meanwhile("PATCH", `loads/${id}`, { notes: "The gate moved" });
  await page.getByRole("link", { name: "Edit" }).click();
  const notes = page.getByLabel("Internal notes");
  await expect(notes).toHaveValue("The gate moved");
  await notes.fill("The gate moved, and mine");
  await meanwhile("PATCH", `loads/${id}`, { notes: "The gate moved twice" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this load");
  await expect(notes).toHaveValue("The gate moved, and mine");
  await notes.fill("The gate moved");
  await page.getByLabel("Commodity").fill("Paper");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("The gate moved twice")).toBeVisible();
  await expect(page.getByText("Paper", { exact: true })).toBeVisible();
});

test("saving again after a lost answer is the same save", async ({ page }) => {
  const { id } = await newLoad("LOST");
  await signIn(page, await someone("dispatcher"), `/loads/${id}/edit`);
  await page.getByLabel("Commodity").fill("Paper");
  let lost = 0;
  await page.route(`**/v1/loads/${id}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.continue();
    await route.fetch();
    lost++;
    await route.abort();
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
  expect(lost).toBeGreaterThan(0);
  await page.unroute(`**/v1/loads/${id}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(`/loads/${id}`);
  await expect(page.getByText("Paper", { exact: true })).toBeVisible();
});

test("a customer's page doesn't write over others either", async ({ page }) => {
  const { id } = await meanwhile("POST", "customers", { name: `Shared ${crypto.randomUUID().slice(0, 8)}` });
  await signIn(page, await someone("owner"), `/customers/${id}/edit`);
  await page.getByRole("textbox", { name: /^Invoice emails/ }).fill("mine@example.com");
  await meanwhile("PATCH", `customers/${id}`, { invoiceEmails: ["theirs@example.com"] });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this customer");

  // Papers others asked for meanwhile stay when only the phone is changed here.
  await page.goto(`/customers/${id}/edit`);
  await page.getByRole("textbox", { name: "Phone" }).fill("555-0123");
  await meanwhile("PATCH", `customers/${id}`, { requiredDocuments: ["pod", "bol"] });
  await page.waitForTimeout(3_000);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: "555-0123" })).toBeVisible();
  expect((await meanwhile("GET", `customers/${id}`)).requiredDocuments).toEqual(["pod", "bol"]);
});

test("Enter chooses only from the list for what is typed", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads/new");
  const box = page.getByRole("combobox", { name: "Customer" });
  await box.fill("Northgate Foods");
  await expect(page.getByRole("listbox").getByRole("option").nth(1)).toBeVisible();
  await page.route("**/v1/customers?*", async (route) => {
    await new Promise((done) => setTimeout(done, 1_000));
    await route.continue();
  });
  const name = `Northgate Foods ${world.tag}`;
  await box.fill(name);
  await box.press("Enter");
  await page.waitForTimeout(500);
  await box.press("Enter");
  await expect(box).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(1);
  await box.press("Enter");
  await expect(box).toHaveAttribute("aria-expanded", "false");
  await expect(box).toHaveValue(name);
});

test("a finger that scrolls the list chooses nothing", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "needs a touch screen");
  await Promise.all(
    Array.from({ length: 5 }, () =>
      meanwhile("POST", "customers", { name: `Northgate Foods ${crypto.randomUUID().slice(0, 6)}` }),
    ),
  );
  await signIn(page, await someone("dispatcher"), "/loads/new");
  const box = page.getByRole("combobox", { name: "Customer" });
  const found = page.waitForResponse((answer) => /customers\?.*Northgate/.test(answer.url()));
  await box.fill("Northgate");
  // Until this answers, the list is still the one from before the typing.
  await found;
  const option = page.getByRole("listbox").getByRole("option").nth(3);
  await expect(option).toBeVisible();
  const at = await option.boundingBox();
  if (!at) throw new Error("not on screen");
  const touch = await page.context().newCDPSession(page);
  const finger = (type: string, dy: number) =>
    touch.send("Input.dispatchTouchEvent", {
      type: type as "touchStart",
      touchPoints: type === "touchEnd" ? [] : [{ x: at.x + 40, y: at.y + 10 - dy }],
    });
  await finger("touchStart", 0);
  for (const dy of [15, 40, 80]) await finger("touchMove", dy);
  // Held still before it lifts: a tap on a list that glides on may only stop it.
  await page.waitForTimeout(300);
  await finger("touchMove", 81);
  await finger("touchEnd", 81);
  await expect(box).toHaveAttribute("aria-expanded", "true");
  await expect(box).toHaveValue("Northgate");
  await page.getByRole("listbox").getByRole("option").nth(4).tap();
  await expect(box).toHaveAttribute("aria-expanded", "false");
  await expect(box).toHaveValue(/^Northgate Foods/);
});

test("a form over the page stays when others settle what it was about", async ({ page }) => {
  const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
  const { id, loadNumber, stops } = await newLoad("RACE", {
    stops: await Promise.all(
      ["pickup", "delivery"].map(async (type) => ({
        type,
        facilityId: (await meanwhile("GET", `facilities?q=${world.tag}&limit=1`)).items[0].id,
        appointmentStart: soon,
      })),
    ),
  });
  await signIn(page, await someone("dispatcher"), `/loads/${id}`);
  const next = page.locator("section").filter({ has: page.getByRole("heading", { name: "Next steps" }) });
  await next.getByRole("button", { name: "Plan trip" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText(`Plan trip: ${loadNumber}`);
  await meanwhile("POST", "trips", { stops: stops.map((s: { id: string }) => ({ loadStopId: s.id })) });
  await expect(next).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Create trip" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("main")).toBeFocused();
});

test("the fee of a cancelled load can be put right, and billing-only loads are listed", async ({ page }) => {
  const made = await newLoad("FEE", { rateItems: [{ type: "tonu", amount: 25 }] });
  await meanwhile("PUT", `loads/${made.id}/cancellation`, { reason: "tonu" });
  const extra = await newLoad("EXTRA", {
    kind: "administrative",
    rateItems: [{ type: "other", amount: 99 }],
  });
  await signIn(page, await someone("dispatcher"), `/loads/${made.id}`);
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Amount, $").fill("250");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("$250.00");
  await page.goto("/loads");
  await expect(
    group(page, /^Billing only/)
      .getByRole("listitem")
      .filter({ hasText: extra.loadNumber }),
  ).toContainText("$99.00");
});

test("a place whose time zone isn't known asks for it", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads/new");
  await page.getByRole("button", { name: "Add place" }).first().click();
  const dialog = page.getByRole("dialog");
  const name = `Tennessee Mill ${crypto.randomUUID().slice(0, 8)}`;
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Address").fill("1 Mill Road");
  await dialog.getByLabel("City").fill("Nowhere");
  await dialog.getByLabel("State or province").fill("TN");
  await dialog.getByRole("button", { name: "Add" }).click();
  await page.getByLabel("Time zone").selectOption("Central");
  await page.getByRole("button", { name: "Remove stop" }).last().click();
  await expect(page.getByRole("group", { name: "Stop 1, pickup" })).toBeFocused();
  await page.getByLabel("Time (local)").fill("2031-03-04T08:00");
  const box = page.getByRole("combobox", { name: "Customer" });
  await box.fill(`Northgate Foods ${world.tag}`);
  await page.getByRole("option", { name: `Northgate Foods ${world.tag}` }).click();
  await page.getByRole("button", { name: "Create load" }).click();
  await expect(page.getByText("Tue, Mar 4 2031, 8:00 am")).toBeVisible();
});

test("the week and all loads look further", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads/week");
  await expect(row(page, "10499").first()).toBeVisible();
  await page.getByRole("link", { name: "Earlier" }).click();
  await expect(page.getByRole("link", { name: "Earlier" })).toBeFocused();
  await page.getByRole("link", { name: "All loads", exact: true }).first().click();
  await page.getByLabel("Search").fill(`L-10490-${world.tag}`);
  await expect(page).toHaveURL(/q=L-10490/);
  const found = page.getByRole("main").getByRole("rowheader");
  await expect(found).toHaveCount(1);
  await expect(page.getByRole("row").filter({ hasText: `L-10490-${world.tag}` })).toContainText(
    /Wichita.*Kansas City/,
  );
});

test("a customer shows what it owes and its loads, and can be changed", async ({ page }) => {
  await signIn(page, await someone("owner"), "/customers");
  await page.getByLabel("Search").fill(world.tag);
  await page.getByRole("link", { name: `Northgate Foods ${world.tag}` }).click();
  await heading(page, `Northgate Foods ${world.tag}`);
  await expect(page.getByText("Net 30")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Receivables" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: `L-10482-${world.tag}` })).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Phone" }).fill("555-0199");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: "555-0199" })).toBeVisible();
});

test("people see no loads or money that they may not", async ({ page, browser }) => {
  await signIn(page, await someone("safety"), "/trips");
  await expect(page.getByRole("link", { name: "Loads" }).filter({ visible: true })).toHaveCount(0);

  // Another browser, because the server remembers who signed in.
  const other = await (await browser.newContext()).newPage();
  const driver = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${world.driver}`, { principalId }),
  );
  // A link to a load opens the driver's trip, which says what they need of it at its next stop.
  await signIn(other, driver, `http://localhost:4173/loads/${world.loads.late}`);
  await expect(other).toHaveURL(new RegExp(`/trips/${world.trips.late}$`));
  await expect(other.getByRole("link", { name: "Loads" }).filter({ visible: true })).toHaveCount(0);
  const next = other.getByRole("listitem").filter({ hasText: "Deliver, Northgate Memphis" });
  await expect(next).toContainText(`L-10482-${world.tag}`);
  await expect(next).toContainText("Keep at 34°F");
  await expect(other.getByText("Keep at 34°F")).toHaveCount(1);
  await expect(other.getByRole("main")).not.toContainText("$");
  await other.goto("http://localhost:4173/loads");
  await heading(other, "Your trips");
  await other.context().close();
});

const withStops = async (number: string) => {
  const facilityId = (await meanwhile("GET", `facilities?q=${world.tag}&limit=1`)).items[0].id;
  return newLoad(number, { stops: ["pickup", "delivery"].map((type) => ({ type, facilityId })) });
};
const carrying = (...loads: { stops: { id: string }[] }[]) =>
  meanwhile("POST", "trips", {
    stops: loads.flatMap(({ stops }) => stops.map(({ id }) => ({ loadStopId: id }))),
  });

test("a load is canceled together with the trip that carries only it", async ({ page }) => {
  const load = await withStops("GONE");
  const trip = await carrying(load);
  await signIn(page, await someone("dispatcher"), `/loads/${load.id}`);
  await page.getByRole("button", { name: "Cancel load" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(`${trip.tripNumber} carries only this load and is canceled too.`);
  await dialog.getByRole("button", { name: "Cancel load and trip" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restore" })).toBeVisible({ timeout: 15_000 });
  expect((await meanwhile("GET", `trips/${trip.id}`)).status).toBe("cancelled");
  expect((await meanwhile("GET", `loads/${load.id}`)).status).toBe("cancelled");
});

test("a trip canceled without its load is told, and the load can follow", async ({ page }) => {
  const load = await withStops("HALF");
  const trip = await carrying(load);
  await signIn(page, await someone("dispatcher"), `/loads/${load.id}`);
  await page.route("**/v1/loads/*/cancellation", (route) =>
    route.fulfill({
      status: 409,
      headers: { "access-control-allow-origin": "*" },
      json: { title: "Conflict", status: 409, detail: "The load was just invoiced." },
    }),
  );
  await page.getByRole("button", { name: "Cancel load" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel load and trip" }).click();
  await expect(dialog.getByRole("status")).toHaveText(
    `${trip.tripNumber} is canceled, but ${load.loadNumber} is not.`,
    { timeout: 15_000 },
  );
  await expect(dialog.getByRole("alert")).toHaveText("The load was just invoiced.");
  await page.unroute("**/v1/loads/*/cancellation");
  await dialog.getByRole("button", { name: "Cancel load", exact: true }).click();
  await expect(page.getByText(`${load.loadNumber} and ${trip.tripNumber} canceled.`)).toBeVisible();
  expect((await meanwhile("GET", `loads/${load.id}`)).status).toBe("cancelled");
});

test("a load that can't be canceled yet says which trip has it, and what to do", async ({ page }) => {
  const [one, other] = [await withStops("ONE"), await withStops("TWO")];
  const trip = await carrying(one, other);
  await signIn(page, await someone("dispatcher"), `/loads/${one.id}`);
  await page.getByRole("button", { name: "Cancel load" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toHaveText(`${one.loadNumber} can't be canceled yet`);
  await expect(dialog).toContainText(`${trip.tripNumber} also carries other loads.`);
  await dialog.getByRole("link", { name: "remove this load's stops from it" }).click();
  await expect(page).toHaveURL(new RegExp(`/trips/${trip.id}/edit$`));

  await page.goto(`/loads/${world.loads.late}`);
  await page.getByRole("button", { name: "Cancel load" }).click();
  await expect(dialog).toContainText("has already left with it.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);

  await page.goto(`/trips/${world.trips.late}`);
  await page.getByRole("button", { name: "Cancel trip" }).click();
  await expect(dialog).toContainText("The truck has already left");
  expect((await meanwhile("GET", `trips/${world.trips.late}`)).status).toBe("in_transit");
});
