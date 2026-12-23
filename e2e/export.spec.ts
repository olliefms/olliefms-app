import { expect, type Page, test } from "@playwright/test";
import { button, filed, heading, signedOut, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const DAY = 24 * 60 * 60 * 1000;
const from = (days: number) => new Date(Date.now() + days * DAY).toISOString();

/** The server sends one company's records to one person at a time, so only one test at a time can have the real ones. */
const records = (page: Page) =>
  page.route(`${SERVER}/v1/export/records`, (route) =>
    route.fulfill({ contentType: "application/zip", body: "PK" }),
  );

/** Only a server for many companies can close one, so here its answers are put in place of the server's own. */
async function closing(page: Page, status: "active" | "closed", told = true) {
  const state = { status, refused: 0, asked: [] as string[] };
  await page.route(`${SERVER}/v1/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/v1/me" && route.request().method() === "GET") {
      const answer = await route.fetch();
      const me = await answer.json();
      if (!me.id) return route.fulfill({ response: answer });
      return route.fulfill({
        response: answer,
        json: {
          ...me,
          company: {
            status: state.status,
            closing: told
              ? {
                  from: from(state.status === "closed" ? -2 : 5),
                  reason: "canceled",
                  recordsKeptUntil: from(363),
                }
              : null,
            accountUrl: told ? "http://localhost:4173/about?account" : null,
          },
        },
      });
    }
    if (state.status === "active" || /^\/v1\/(export|brand|me\/sign-out)/.test(pathname))
      return route.fallback();
    state.refused += 1;
    state.asked.push(pathname);
    return route.fulfill({
      status: 403,
      contentType: "application/problem+json",
      json: { type: "https://olliefms.org/problems/company-closed", title: "Company Closed", status: 403 },
    });
  });
  return state;
}

test("an owner downloads every record and file, and sees who did", async ({ page }) => {
  test.setTimeout(120_000);
  await filed({ type: "receipt" });
  await signIn(page, await someone(), "/settings/export");
  await heading(page, "Export data");
  const rows = page.getByRole("region", { name: "Downloads", exact: true }).getByRole("listitem");
  await expect(rows.first()).toContainText("Records");
  await expect(rows.nth(1)).toContainText(/Files.* files?, \d/);
  const saved: string[] = [];
  page.on("download", (download) => saved.push(download.suggestedFilename()));
  await button(page, "Download all").click();
  await expect(async () => {
    await expect(rows.first()).toContainText(/Downloaded|Another download/, { timeout: 20_000 });
    if (await rows.first().getByText("Another download").isVisible())
      await rows.first().getByRole("button", { name: "Download Records" }).click();
    await expect(rows.first()).toContainText("Downloaded");
  }).toPass({ timeout: 60_000 });
  await expect(rows.last()).toContainText("Downloaded", { timeout: 20_000 });
  await expect.poll(() => saved.filter((name) => name.endsWith("-records.zip")).length).toBe(1);
  expect(saved.length).toBe(await rows.count());
  const past = page.getByRole("region", { name: "Recent downloads" });
  await expect(past.getByRole("cell", { name: "Records" }).first()).toBeVisible();
});

test("a download the server turns down says why, and can be asked for again", async ({ page }) => {
  await signIn(page, await someone(), "/settings/export");
  await heading(page, "Export data");
  await page.route(`${SERVER}/v1/export/records`, (route) =>
    route.fulfill({ status: 429, json: { type: "export-busy", title: "Busy", detail: "Two at a time." } }),
  );
  const first = page.getByRole("region", { name: "Downloads", exact: true }).getByRole("listitem").first();
  await first.getByRole("button", { name: "Download Records" }).click();
  await expect(first).toContainText("Two at a time.", { timeout: 20_000 });
  await page.unroute(`${SERVER}/v1/export/records`);
  await records(page);
  const download = page.waitForEvent("download");
  await first.getByRole("button", { name: "Download Records" }).click();
  expect((await download).suggestedFilename()).toMatch(/-records\.zip$/);
});

test("somebody else has no export", async ({ page }) => {
  await signIn(page, await someone("fleet_manager"), "/settings/export");
  await heading(page, "Page not found");
});

test("an owner is told ahead that the account closes", async ({ page }) => {
  await closing(page, "active");
  await signIn(page, await someone(), "/trips");
  await heading(page, "Trips");
  await expect(page.getByText(/Canceled\. The account closes/)).toBeVisible();
  await page.getByRole("link", { name: "Export data" }).click();
  await heading(page, "Export data");
  await expect(page.getByRole("link", { name: "Manage account" })).toBeVisible();
});

test("a company that closes shows only that and the export, asks nothing more, and comes back", async ({
  page,
}) => {
  const state = await closing(page, "active");
  await signIn(page, await someone(), "/customers");
  await heading(page, "Customers");
  state.status = "closed";
  await page.reload();
  await heading(page, "This account is closed");
  await expect(page.getByText(/Canceled\. Closed since .* Records are kept until/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Reactivate account" })).toHaveAttribute("href", /account$/);
  await expect(page.getByRole("navigation")).toHaveCount(0);
  await records(page);
  const before = state.refused;
  await page.waitForTimeout(6_000);
  expect(state.refused, state.asked.join()).toBe(before);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download Records" }).click();
  expect((await download).suggestedFilename()).toMatch(/-records\.zip$/);
  await button(page, "Check again").click();
  await expect(page.getByText("Still closed.")).toBeVisible();
  await page.getByRole("link", { name: "About" }).click();
  await heading(page, "About this app");
  await page.goBack();
  state.status = "active";
  await button(page, "Check again").click();
  await heading(page, "Customers");
});

test("a page that is open when the company closes says so at the first refusal", async ({ page }) => {
  const state = await closing(page, "active", false);
  await signIn(page, await someone("dispatcher"), "/facilities");
  await heading(page, "Facilities");
  state.status = "closed";
  // Whatever is asked for next is refused. The page may ask by itself first, and then the menu is gone.
  await page
    .getByRole("link", { name: "Trips" })
    .first()
    .click({ timeout: 3_000 })
    .catch(() => {});
  await heading(page, "This account is closed");
  await expect(page.getByText("ask the account's owner")).toBeVisible();
  await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
  await button(page, "Sign out").click();
  await signedOut(page);
});

test("an owner signed in from before the export is asked to sign in again", async ({ page }) => {
  await page.route(`${SERVER}/v1/me`, async (route) => {
    const answer = await route.fetch();
    const me = await answer.json();
    return route.fulfill({
      response: answer,
      json: { ...me, scopes: me.scopes?.filter((scope: string) => !scope.endsWith("company:export")) },
    });
  });
  await signIn(page, await someone(), "/settings/export");
  await heading(page, "Export data");
  await page.unroute(`${SERVER}/v1/me`);
  await button(page, "Sign in again").click();
  await expect(button(page, "Download all")).toBeVisible();
  expect(page.url()).toMatch(/\/settings\/export$/);
});

test("signing out ends a download without asking, and saves nothing", async ({ page }) => {
  await signIn(page, await someone(), "/settings/export");
  await heading(page, "Export data");
  await page.route(`${SERVER}/v1/export/records`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 60_000));
    await route.abort().catch(() => {});
  });
  const asked: string[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog.type());
    void dialog.accept();
  });
  page.on("download", () => asked.push("download"));
  await page.getByRole("button", { name: "Download Records" }).click();
  await expect(button(page, "Cancel")).toBeVisible();
  // Loading the page anew would end it, so that is asked about.
  await page.reload();
  expect(asked).toEqual(["beforeunload"]);
  await page.getByRole("button", { name: "Download Records" }).click();
  await expect(button(page, "Cancel")).toBeVisible();
  // Within the app it goes on.
  await page
    .getByRole("link", { name: /^owner-/ })
    .or(page.getByRole("button", { name: "More" }))
    .first()
    .click();
  if (!page.url().endsWith("/account"))
    await page
      .getByRole("navigation", { name: "More" })
      .getByRole("link", { name: /^owner-/ })
      .click();
  await button(page, "Sign out", true).click();
  await signedOut(page);
  expect(asked).toEqual(["beforeunload"]);
});

/** How a server answers everything for a company it has suspended. */
const suspended = (page: Page) =>
  page.route(/^http:\/\/localhost:3000\/(v1|idp\/token|\.well-known)/, (route) =>
    // Who is asking is answered first, as on a server: what else was asked is refused after that.
    new Promise((resolve) => setTimeout(resolve, route.request().url().endsWith("/v1/me") ? 0 : 200)).then(
      () =>
        route.fulfill({
          status: 403,
          contentType: "application/problem+json",
          json: {
            type: "https://olliefms.org/problems/tenant-suspended",
            title: "Tenant Suspended",
            status: 403,
            detail: "This fleet's service is suspended",
          },
        }),
    ),
  );

test("says that the account is suspended, before sign-in and after", async ({ page }) => {
  await suspended(page);
  await page.goto("/");
  await heading(page, "This account is suspended");
  await expect(page.getByRole("button", { name: "Sign in" })).toHaveCount(0);
  await page.unrouteAll();
  await signIn(page, await someone(), "/facilities");
  await heading(page, "Facilities");
  await suspended(page);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().startsWith(SERVER)) asked += 1;
  });
  await page
    .getByRole("link", { name: "Trips" })
    .first()
    .click({ timeout: 3_000 })
    .catch(() => {});
  await heading(page, "This account is suspended");
  // It waits to be asked, or for a minute.
  await page.waitForTimeout(2_000);
  const before = asked;
  await page.waitForTimeout(5_000);
  expect(asked).toBe(before);
  // Opened anew it says so too, with a sign-in that is still good or has to be renewed.
  for (const spent of [false, true]) {
    if (spent)
      await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("olliefms.tokens:")) ?? "";
        const tokens = JSON.parse(localStorage.getItem(key) ?? "{}");
        localStorage.setItem(key, JSON.stringify({ ...tokens, expires_at: 1, expiresAt: 1 }));
      });
    await page.reload();
    await heading(page, "This account is suspended");
    await page.waitForTimeout(1_500);
    const after = asked;
    await page.waitForTimeout(4_000);
    expect(asked).toBe(after);
    await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  }
  await page.unrouteAll();
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Trips|Facilities/ })).toBeVisible();
});
