import { clientCredentials, createClient } from "@olliefms/sdk";
import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

// The app keeps refreshing: a stand-in still answering when a test ends would fail it.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Nobody reads these pages on the fleet's own clock, so a time shown on the reader's would be seen.
test.use({ timezoneId: "Pacific/Auckland" });

const press = (page: Page, name: string | RegExp) => button(page, name, typeof name === "string").click();
const sheet = (page: Page) => page.getByRole("dialog");
const card = (page: Page, name: string | RegExp) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { level: 2, name }) });
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words })).toBeVisible();

/**
 * A return is the whole fleet's, so each test has a quarter that no other counts miles or fuel in.
 * A filing is for good, so these tests need a database they haven't run in.
 */
function quarterFor(n: number) {
  const back = 3 + n * 2 + (test.info().project.name === "phone" ? 1 : 0);
  const now = new Date();
  const at = now.getUTCFullYear() * 4 + Math.floor(now.getUTCMonth() / 3) - back;
  const [year, q] = [Math.floor(at / 4), (at % 4) + 1];
  const name = `${year}-Q${q}`;
  const on = (date: number) =>
    `${year}-${String(q * 3 - 1).padStart(2, "0")}-${String(date).padStart(2, "0")}`;
  return { name, title: `Q${q} ${year}`, on };
}
const drove = (truckId: string, on: string, miles: Record<string, number>) =>
  meanwhile("POST", "ifta/trip-sheets", {
    truckId,
    startOn: on,
    endOn: on,
    lines: Object.entries(miles).map(([jurisdiction, n]) => ({ jurisdiction, miles: n })),
  });
const fueled = (truckId: string, on: string, more: object = {}) =>
  meanwhile("POST", "expenses", {
    category: "fuel",
    amount: 400,
    paidBy: "company",
    incurredOn: on,
    truckId,
    quantity: 100,
    unit: "gal",
    fuelType: "diesel",
    jurisdiction: "TN",
    ...more,
  });

test.beforeAll(async () => {
  await expect(async () => {
    // Two workers can set it up at the same moment, and one of them is refused.
    await meanwhile("PUT", "ifta/profile", { baseJurisdiction: "TN" });
    const { items } = await meanwhile("GET", `ifta/rates?quarter=${new Date().getUTCFullYear()}-Q1`);
    expect(items.length).toBeGreaterThan(0);
  }).toPass({ timeout: 30_000 });
});

test("a return is put right, recorded as filed, and amended", async ({ page }) => {
  const { name, title, on } = quarterFor(0);
  const { truck } = await equipment();
  await drove(truck.id, on(10), { TN: 400, AR: 200 });
  await fueled(truck.id, on(10), { jurisdiction: null });
  await signIn(page, await someone("fleet_manager"), `/fuel-tax/returns/${name}`);
  // Fuel tax was set up here only now, so nobody says this older quarter is late.
  await heading(page, "No filing on record");
  await expect(card(page, "By state")).toContainText("Tennessee");
  const check = card(page, "Check before filing");
  await expect(check).toContainText("1 fuel purchase without a state");
  await expect(card(page, "Total")).toContainText("6.00");

  await check.getByRole("button", { name: /Edit expense/ }).click();
  await sheet(page).getByLabel("State or province").fill("TN");
  await press(page, "Save");
  await expect(check).toHaveCount(0);
  // 67 gallons burned in Tennessee and 100 bought there, and 33 burned in Arkansas.
  await expect(card(page, "By state").getByRole("row", { name: /^Tennessee/ })).toContainText("-$8.91");

  await press(page, "Record filing");
  await sheet(page).getByLabel("Confirmation number").fill("TN-4471");
  await press(page, "Record");
  await said(page, `${title} marked filed.`);
  await heading(page, /^Filed/);
  await expect(card(page, "Filing")).toContainText("TN-4471");
  await expect(page.getByRole("button", { name: /^Record (an? )?(amended )?filing/ })).toHaveCount(0);

  await press(page, "Edit filing record");
  await sheet(page).getByLabel("Confirmation number").fill("TN-4472");
  await sheet(page)
    .getByLabel(/^Amount paid/)
    .fill("12.50");
  await press(page, "Save");
  await said(page, "Filing record saved.");
  await expect(card(page, "Filing")).toContainText("TN-4472");
  await expect(card(page, "Filing")).toContainText("$12.50");

  await drove(truck.id, on(11), { AR: 300 });
  await page.reload();
  await heading(page, /^Changed since it was filed/);
  await expect(card(page, "Changes since filing")).toContainText("+300");
  await press(page, "Record amended filing");
  await press(page, "Record");
  await heading(page, /^Filed/);
  await page.getByRole("link", { name: /^First filing/ }).click();
  await heading(page, /^As filed/);
  await expect(card(page, "By state").getByRole("row", { name: /^Arkansas/ })).toContainText("200");
  const file = page.waitForEvent("download");
  await press(page, "Download PDF");
  expect((await file).suggestedFilename()).toBe(`ifta-${name}-v1.pdf`);
});

test("a filing isn't recorded with other figures than those shown", async ({ page }) => {
  const { name, on } = quarterFor(1);
  const { truck } = await equipment();
  await drove(truck.id, on(3), { TN: 300 });
  await fueled(truck.id, on(3));
  await signIn(page, await someone("safety"), `/fuel-tax/returns/${name}`);
  await press(page, "Record filing");
  await drove(truck.id, on(4), { AR: 150 });
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toContainText("The figures changed");
  expect((await meanwhile("GET", `ifta/returns/${name}`)).versions).toEqual([]);
});

test.describe("where it is another day than at the office", () => {
  test.use({ timezoneId: new Date().getUTCHours() < 12 ? "Etc/GMT+12" : "Pacific/Kiritimati" });
  test("a filing is dated by the office's day, even before that is known", async ({ page }) => {
    // Not recorded, so the quarter of the test before this one is still free.
    const { name, on } = quarterFor(1);
    const { truck } = await equipment();
    await drove(truck.id, on(5), { TN: 300 });
    await fueled(truck.id, on(5));
    await page.route(
      (url) => url.pathname === "/v1/terminals",
      async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        await route.continue();
      },
    );
    await signIn(page, await someone("safety"), `/fuel-tax/returns/${name}`);
    await press(page, "Record filing");
    const filed = sheet(page).getByLabel("Filed on");
    const day = await filed.inputValue();
    // By now it is known, and a day after the latest one allowed would keep the form from being sent.
    await page.waitForTimeout(4_000);
    await expect(filed).toHaveAttribute("max", day);
  });
});

test("a filing whose answer is lost is recorded once", async ({ page }) => {
  const { name, title, on } = quarterFor(2);
  const { truck } = await equipment();
  await drove(truck.id, on(3), { TN: 300 });
  await fueled(truck.id, on(3));
  await signIn(page, await someone("owner"), `/fuel-tax/returns/${name}`);
  await press(page, "Record filing");
  const lost = (url: URL) => url.pathname.endsWith("/filings");
  await page.route(lost, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fetch();
    await route.abort();
  });
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll();
  await press(page, "Record");
  await said(page, `${title} marked filed.`);
  await expect(sheet(page)).toHaveCount(0);
  await heading(page, /^Filed/);
  expect((await meanwhile("GET", `ifta/returns/${name}`)).versions).toHaveLength(1);

  // Left out of the figures, so the return still stands as filed.
  await fueled(truck.id, on(5), { truckId: null });
  await page.reload();
  await heading(page, /^Filed/);
  await expect(card(page, "New since it was filed")).toContainText("1 fuel purchase without a truck");
});

test("a filing tried again isn't recorded once its figures have changed", async ({ page }) => {
  const { name, on } = quarterFor(5);
  const { truck } = await equipment();
  await drove(truck.id, on(3), { TN: 300 });
  await fueled(truck.id, on(3));
  await signIn(page, await someone("owner"), `/fuel-tax/returns/${name}`);
  await press(page, "Record filing");
  await page.route(
    (url) => url.pathname.endsWith("/filings"),
    (route) => route.abort(),
  );
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toBeVisible({ timeout: 20_000 });
  await page.unrouteAll();
  await drove(truck.id, on(4), { AR: 150 });
  await press(page, "Record");
  await expect(sheet(page).getByRole("alert")).toContainText("The figures changed");
  expect((await meanwhile("GET", `ifta/returns/${name}`)).versions).toEqual([]);
});

test("a return with no tax rate, or with miles on the move, can't be filed yet", async ({ page }) => {
  const { name, on } = quarterFor(3);
  const { truck } = await equipment();
  await drove(truck.id, on(3), { TN: 300 });
  await fueled(truck.id, on(3), { fuelType: "gasoline" });
  await signIn(page, await someone("owner"), `/fuel-tax/returns/${name}`);
  await expect(page.getByText("A tax rate is missing.")).toBeVisible();
  await expect(card(page, "Check before filing")).toContainText("your server operator");
  await expect(page.getByRole("button", { name: /^Record (amended )?filing/ })).toHaveCount(0);

  const other = quarterFor(6);
  await drove(truck.id, other.on(3), { TN: 300 });
  await fueled(truck.id, other.on(3));
  await page.goto(`/fuel-tax/returns/${other.name}`);
  await expect(page.getByRole("button", { name: /^Record (amended )?filing/ })).toBeVisible();
  await page.route(
    (url) => url.pathname.endsWith(`/ifta/returns/${other.name}`),
    async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), recomputing: true } });
    },
  );
  await page.reload();
  await expect(page.getByText("Recalculating miles")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Record (amended )?filing/ })).toHaveCount(0);
});

/** An hour west through Memphis yesterday at noon, with 20 minutes in it that nothing was heard. */
async function crossed(truckId: string) {
  const start = Date.parse(`${day(-1)}T12:00:00Z`);
  // Only a telematics service may say where any truck was.
  const { client, clientSecret } = await meanwhile("POST", "idp/clients", {
    kind: "service",
    name: `Telematics ${truckId.slice(0, 8)}`,
    scopes: ["olliefms:positions:write"],
  });
  const telematics = createClient({
    baseUrl: SERVER,
    auth: clientCredentials({ server: SERVER, clientId: client.clientId, clientSecret }),
  });
  await telematics.positions.send({
    positions: [0, 1, 2, 3, 4, 5, 6, 7, 11, 12].map((n) => ({
      truckId,
      recordedAt: new Date(start + n * 300_000).toISOString(),
      lat: 35.14,
      lng: -89.6 - n * 0.085,
    })),
  });
  await meanwhile("POST", "ifta/distance/recompute", { from: day(-1), to: day(-1), truckId });
  await expect(async () => {
    const { items } = await meanwhile("GET", `ifta/trucks/${truckId}/days?from=${day(-1)}&to=${day(-1)}`);
    expect(items).toHaveLength(1);
  }).toPass({ timeout: 30_000 });
}
const quarterOf = (on: string) => `${on.slice(0, 4)}-Q${Math.ceil(Number(on.slice(5, 7)) / 3)}`;

test("a day the positions got wrong is corrected with a trip sheet", async ({ page }) => {
  const { truck } = await equipment();
  await crossed(truck.id);
  await signIn(page, await someone("fleet_manager"), `/fuel-tax/miles?quarter=${quarterOf(day(-1))}`);
  await page.getByRole("link", { name: `Truck ${truck.unitNumber}` }).click();
  await heading(page, `Truck ${truck.unitNumber}'s miles`);
  const days = card(page, "By day");
  await expect(days).toContainText("estimated");
  await days.getByText("1 border crossed").click();
  await expect(days).toContainText("Tennessee to Arkansas");
  const { items } = await meanwhile("GET", `ifta/trucks/${truck.id}/days?from=${day(-1)}&to=${day(-1)}`);
  const terminals = await meanwhile("GET", "terminals");
  const home = terminals.items.find(({ isDefault }: { isDefault: boolean }) => isDefault);
  const at = new Intl.DateTimeFormat("en-US", {
    timeZone: home?.timezone ?? "UTC",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(items[0].crossings[0].at));
  await expect(days).toContainText(at.toLowerCase().replace(/\s/, " "), { ignoreCase: true });
  await days.getByRole("button", { name: /^Correct/ }).click();
  await expect(sheet(page).getByLabel("State or province").first()).not.toHaveValue("");
  await sheet(page).getByLabel("Miles", { exact: true }).first().fill("44");
  await sheet(page).getByLabel("Miles", { exact: true }).last().fill("21");
  await expect(sheet(page)).toContainText("65 miles total");
  await sheet(page).getByLabel("Includes non-taxable miles").first().check();
  await sheet(page).getByLabel("Non-taxable miles", { exact: true }).fill("4");
  await sheet(page)
    .getByLabel(/^Reason, such/)
    .fill("Quarry road");
  await press(page, "Save");
  await said(page, "Trip sheet added.");
  await expect(card(page, "By state")).toContainText("65");
  await expect(days).toContainText("Trip sheet used.");

  await card(page, "Trip sheets").getByRole("button", { name: /^Edit/ }).click();
  await press(page, "Add state");
  await sheet(page).getByLabel("State or province").last().selectOption("TN");
  await sheet(page).getByLabel("Miles", { exact: true }).last().fill("5");
  await press(page, "Save changes");
  await expect(sheet(page).getByRole("alert")).toContainText("TN is listed twice");
  await press(page, "Remove state 3");
  await sheet(page).getByLabel("Routes").fill("I-40");
  await press(page, "Save changes");
  await said(page, "Trip sheet saved.");
  await expect(card(page, "Trip sheets")).toContainText("I-40");

  await press(page, "Add trip sheet");
  await sheet(page).getByLabel("First day").fill(day(-1));
  await sheet(page).getByLabel("Last day").fill(day(-1));
  await sheet(page).getByLabel("State or province").selectOption("TN");
  await sheet(page).getByLabel("Miles", { exact: true }).fill("9");
  await press(page, "Save");
  await expect(sheet(page).getByRole("alert")).toContainText("overlaps these days");
  await press(page, "Cancel");

  await press(page, /^Exclude/);
  await press(page, "Exclude");
  await said(page, "Trip sheet excluded.");
  await expect(days).toContainText("estimated");
  await press(page, "Recalculate miles");
  await press(page, "Recalculate");
  await expect(page.getByText("Recalculating miles.").first()).toBeVisible();
});

test("the section opens on this quarter, what is due, and how it is set up", async ({ page }) => {
  await signIn(page, await someone("owner"), "/fuel-tax");
  await heading(page, "Fuel tax");
  await expect(page.getByRole("heading", { name: /this quarter$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /so far$/ })).toBeVisible();
  await expect(card(page, "Setup")).toContainText("Tennessee");
  await page.getByRole("link", { name: "Returns" }).click();
  await expect(card(page, "Returns by quarter").getByRole("heading", { level: 3 })).toHaveCount(5);
  await press(page, "Show earlier year");
  await expect(card(page, "Returns by quarter").getByRole("heading", { level: 3 })).toHaveCount(9);
});

test("a fleet with no fuel tax set-up is offered one", async ({ page }) => {
  let sent: unknown;
  await page.route(
    (url) => url.pathname.endsWith("/ifta/profile"),
    async (route) => {
      if (route.request().method() === "PUT") {
        sent = route.request().postDataJSON();
        return route.fulfill({ json: {} });
      }
      return route.fulfill({
        status: 404,
        contentType: "application/problem+json",
        json: { type: "about:blank", title: "Not found", status: 404, code: "not-found" },
      });
    },
  );
  await signIn(page, await someone("owner"), "/fuel-tax");
  await press(page, "Set up");
  await sheet(page).getByLabel("Base state").selectOption("AR");
  await sheet(page).getByRole("button", { name: "Set up" }).click();
  await said(page, "Fuel tax set up.");
  expect(sent).toEqual({ baseJurisdiction: "AR", licenseRecordId: null, notes: null });
});

test("what a carrier charged for fuel tax is held against the truck's own miles", async ({ page }) => {
  const { name, on } = quarterFor(4);
  const { truck } = await equipment({ truck: { iftaCoverage: "carrier" } });
  await drove(truck.id, on(5), { AR: 600 });
  await fueled(truck.id, on(5));
  await fueled(truck.id, on(6), {
    category: "fuel_tax",
    amount: 80,
    quantity: null,
    unit: null,
    fuelType: null,
    jurisdiction: null,
  });
  // Whoever keeps the bills isn't told where trucks are, and learns their numbers from the miles.
  await signIn(page, await someone("billing"), `/fuel-tax/returns/${name}`);
  const row = card(page, "Trucks filed by another carrier").getByRole("row", {
    name: new RegExp(truck.unitNumber),
  });
  // 100 gallons burned in Arkansas, less the tax paid on as many in Tennessee.
  await expect(row).toContainText("$1.50");
  await expect(row).toContainText("$78.50 too much");
  await row.getByRole("link", { name: new RegExp(truck.unitNumber) }).click();
  await heading(page, `Truck ${truck.unitNumber}'s miles`);
  await expect(page.getByText("not on your return")).toBeVisible();
  await expect(page.getByRole("button", { name: "Download positions" })).toHaveCount(0);
});
