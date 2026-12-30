import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld } from "./world.js";

// Home: what needs somebody in every section, and how the company did, for whoever may see each.

test.beforeAll(async () => {
  await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const work = (loadedMiles: number, emptyMiles: number, onTime: number) => ({
  trips: 4,
  tripsWithoutMiles: 0,
  loadedMiles,
  emptyMiles,
  pickups: { onTime: 4, of: 4 },
  deliveries: { onTime, of: 4 },
});
const revenue = (total: number, loadsWithoutRevenue = 0) => ({ total, loads: 4, loadsWithoutRevenue });
const spending = (total: number) => ({ total, byCategory: { fuel: total } });
const part = (from: string, to: string, more: object) => ({ from, to, ...more });
const FIGURES = {
  timeZone: "America/Chicago",
  current: part("2026-03-02", "2026-03-15", {
    work: work(900, 100, 3),
    revenue: revenue(2500, 1),
    spending: spending(500),
  }),
  previous: part("2026-02-16", "2026-03-01", {
    work: work(900, 100, 4),
    revenue: revenue(2000),
    spending: spending(500),
  }),
  series: [
    part("2026-03-02", "2026-03-08", { work: work(400, 100, 1), revenue: revenue(1000) }),
    part("2026-03-09", "2026-03-15", { work: work(500, 0, 2), revenue: revenue(1500) }),
  ],
  trucks: [
    { id: "t1", unitNumber: "101", ...work(900, 100, 3) },
    {
      id: "t2",
      unitNumber: "102",
      ...work(0, 0, 0),
      trips: 0,
      pickups: { onTime: 0, of: 0 },
      deliveries: { onTime: 0, of: 0 },
    },
  ],
  customers: [{ id: "c1", name: "Acme Foods", ...revenue(2000) }],
};
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);

test("the app opens on what needs attention in every section, each leading to its record", async ({
  page,
}) => {
  await signIn(page, await someone());
  await heading(page, "Home");
  await expect(page).toHaveURL("http://localhost:4173/home");
  const needs = page.getByRole("region", { name: /needs? attention$/ });
  // Many tests share the company: this trip can be one of several late ones, said in one line.
  await expect(needs.getByRole("link", { name: /late (to|trips?)/ }).first()).toBeVisible();
  await expect(needs.getByRole("link", { name: /unassigned/ }).first()).toBeVisible();
  expect(await wide(page)).toBeLessThanOrEqual(0);
  await expect(page.getByRole("region", { name: /^\d+ trucks$/ })).toContainText("On the road");
  await expect(page.getByRole("heading", { name: "Performance" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);

  await needs
    .getByRole("link", { name: /late (to|trips?)/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/trips/);
  await page.goto("/");
  await heading(page, "Home");
});

test("shows how the company did beside the days before, and says what is missing", async ({ page }) => {
  const asked: URL[] = [];
  await page.route(`${SERVER}/v1/performance?*`, (route) => {
    asked.push(new URL(route.request().url()));
    return route.fulfill({ json: FIGURES, headers: { "access-control-allow-origin": "*" } });
  });
  let items: object[] = [];
  await page.route(`${SERVER}/v1/attention?*`, (route) => {
    const section = new URL(route.request().url()).searchParams.get("section");
    return route.fulfill({
      json: { asOf: new Date().toISOString(), items: section === "loads" ? items : [], nextCursor: null },
      headers: { "access-control-allow-origin": "*" },
    });
  });
  await signIn(page, await someone());
  const performance = page.getByRole("region", { name: "Performance" });
  await expect(performance).toContainText("Mar 2 to Mar 15, compared with Feb 16 to Mar 1");
  const figure = (name: string, group = name) =>
    performance
      .locator("dl")
      .filter({ has: page.getByText(group, { exact: true }) })
      .locator("div")
      .filter({ has: page.getByText(name, { exact: true }) });
  await expect(figure("Revenue")).toContainText(/\$2,500\s*▲ up 25%/);
  await expect(figure("Per mile", "Revenue")).toContainText("$2.50");
  await expect(figure("Empty", "Miles")).toContainText(/10%\s*No change/);
  await expect(figure("On-time deliveries")).toContainText(/75%\s*▼ down 25 pts/);
  await expect(figure("Per mile", "Expenses")).toContainText("$0.50");
  await expect(performance.getByText("Not complete: 1 load with no charges.")).toBeVisible();
  await expect(
    performance.getByRole("listitem").filter({ hasText: "Mar 9 to Mar 15: $1,500, 4 loads" }),
  ).toHaveCount(1);
  await expect(performance.getByRole("region", { name: "Trucks" })).toContainText("No trips completed: 102");
  await expect(performance.getByRole("region", { name: "Top customers" })).toContainText("80%");
  expect(await wide(page)).toBeLessThanOrEqual(0);

  // Without a pointer to put on the bars.
  await performance.getByText("Figures", { exact: true }).first().press("Enter");
  await expect(performance.getByRole("table", { name: "Revenue by week" })).toContainText("$1,500");

  // Said once: not here for whoever is told of it above, where it leads to the load.
  items = [
    {
      key: "load_rate_missing:l1",
      kind: "load_rate_missing",
      section: "loads",
      urgency: "today",
      dueAt: null,
      subject: { type: "load", id: "l1", label: "L-77" },
      related: [],
      facts: { deliveredAt: "2026-03-10T18:00:00Z" },
      operations: ["loads.update"],
    },
  ];
  await page.reload();
  const needs = page.getByRole("region", { name: "1 needs attention" });
  await expect(needs.getByRole("listitem")).toContainText("1 load with no charges L-77");
  await expect(needs.getByRole("link")).toHaveAttribute("href", "/loads/l1");
  await expect(figure("Revenue")).toBeVisible();
  await expect(performance.getByText("Not complete")).toHaveCount(0);

  await performance.getByRole("link", { name: "7 days" }).click();
  await expect(page).toHaveURL(/days=7/);
  await expect(performance.getByRole("link", { name: "7 days" })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => asked.at(-1)?.searchParams.get("every")).toBe("1");
});

test("counts and lists what waits for the office, and asks an older server for none of it", async ({
  page,
}, info) => {
  let newer = true;
  const asked = new Set<string | null>();
  const headers = { "access-control-allow-origin": "*" };
  const asOf = new Date().toISOString();
  const item = (section: string, kind: string, type: string, label: string, facts: object = {}) => ({
    key: `${kind}:x1`,
    kind,
    section,
    urgency: "today",
    dueAt: null,
    subject: { type, id: "x1", label },
    related: [],
    facts,
    operations: [],
  });
  const LISTS: Record<string, object[]> = {
    driver_pay: [item("driver_pay", "settlement_to_pay", "settlement", "Dan", { cost: 900 })],
    fuel_tax: [item("fuel_tax", "ifta_return_due", "ifta_return", "2026-Q3", { dueOn: "2026-10-31" })],
    accounting: [item("accounting", "bank_lines_to_match", "bank_account", "Checking", { lines: 3 })],
    equipment: [item("equipment", "trailer_to_check", "trailer", "T9")],
    facilities: [item("facilities", "tip_to_review", "facility_tip", "Dock", { topic: "hazard" })],
  };
  await page.route(`${SERVER}/v1/attention?*`, (route) => {
    const section = new URL(route.request().url()).searchParams.get("section");
    asked.add(section);
    return route.fulfill({ json: { asOf, items: LISTS[section ?? ""] ?? [], nextCursor: null }, headers });
  });
  await page.route(`${SERVER}/v1/attention/counts`, (route) => {
    const sections = newer ? Object.keys(LISTS) : ["trips", "compliance"];
    return route.fulfill({
      json: {
        asOf,
        sections: sections.map((section) => ({ section, total: newer ? 1 : 0, now: 0, today: 0, soon: 0 })),
      },
      headers,
    });
  });
  await signIn(page, await someone());
  const needs = page.getByRole("region", { name: "5 need attention" });
  await expect(needs.getByRole("listitem")).toHaveCount(5);
  for (const [says, to] of [
    ["1 pay statement to pay Dan, $900.00", "/driver-pay/statements/x1"],
    ["1 fuel tax return due 2026-Q3", "/fuel-tax/returns/x1"],
    ["1 bank account to match Checking, 3 lines", "/accounting/bank/x1"],
    ["1 driver-added trailer to review T9", "/fleet/trailers/x1"],
    ["1 stop tip to review Dock", "/facilities"],
  ] as const) {
    const row = needs.getByRole("listitem").filter({ hasText: says });
    await expect(row.getByRole("link")).toHaveAttribute("href", to);
  }
  if (info.project.name !== "phone")
    for (const name of [/^Driver pay\W*1/, /^Fuel tax\W*1/, /^Accounting\W*1/, /^Equipment & drivers\W*1/])
      await expect(page.getByRole("link", { name })).toBeVisible();

  newer = false;
  asked.clear();
  await page.reload();
  await expect(page.getByRole("region", { name: "Nothing needs attention" })).toBeVisible();
  expect([...asked].filter((section) => section && section in LISTS)).toEqual([]);
});

test("leaves the figures out on a server from before them", async ({ page }) => {
  await page.route(`${SERVER}/v1/performance?*`, (route) =>
    route.fulfill({
      status: 404,
      contentType: "application/problem+json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        type: "https://olliefms.org/problems/not-found",
        title: "Not Found",
        status: 404,
      }),
    }),
  );
  await signIn(page, await someone());
  await expect(page.getByRole("region", { name: /attention$/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Performance" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("shows no money to somebody who may not see rates, and no Home to a driver", async ({
  page,
  browser,
}, info) => {
  await signIn(page, await someone(["trips:read", "stops:read", "loads:read"]));
  await heading(page, "Home");
  const performance = page.getByRole("region", { name: "Performance" });
  await expect(performance).toContainText(/Trips|Nothing recorded/);
  await expect(page.getByText(/Revenue|owed to you|\$/)).toHaveCount(0);

  const theirs = await (await browser.newContext(info.project.use)).newPage();
  await signIn(theirs, await someone("driver"));
  await heading(theirs, "Your trips");
  await expect(theirs.getByRole("link", { name: "Home" })).toHaveCount(0);
  await theirs.goto("/home");
  await heading(theirs, "No access");
  await theirs.context().close();
});
