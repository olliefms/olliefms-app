import { expect, type Page, test } from "@playwright/test";
import { button, signIn, someone } from "./people.js";

const ISSUER = "https://127.0.0.1:4443";
const press = (page: Page, name: string) => button(page, name, true).click();
const sheet = (page: Page) => page.getByRole("dialog");
const save = (page: Page) => sheet(page).getByRole("button", { name: "Save", exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();

test("it is required of everyone, and loosened knowingly", async ({ page }) => {
  // Requiring it would lock out everybody the other tests sign in as, so the server is played here.
  const headers = { "access-control-allow-origin": "http://localhost:4173" };
  const sent: Record<string, unknown>[] = [];
  let settings: Record<string, unknown> | null = {
    name: "Acme",
    issuer: ISSUER,
    clientId: "olliefms",
    hasSecret: true,
    enabled: true,
    required: false,
    matchEmail: true,
    recheckDays: 7,
    provenAt: "2026-12-20T15:00:00.000Z",
    updatedAt: "2026-12-20T15:00:00.000Z",
  };
  await page.route(
    (url) => url.pathname === "/v1/idp/company-sign-in",
    async (route) => {
      const method = route.request().method();
      if (method === "PUT") {
        const body = route.request().postDataJSON();
        sent.push(body);
        settings = { ...settings, ...body, updatedAt: new Date().toISOString() };
      } else if (method !== "GET") return route.fallback();
      await route.fulfill({
        headers,
        json: {
          settings,
          redirectUri: "http://localhost:3000/idp/sign-in/company/callback",
          canStoreSecret: true,
          connected: 4,
          withoutOwnSignIn: 2,
        },
      });
    },
  );
  await signIn(page, await someone("owner"), "/settings/sign-on");
  await expect(page.getByText("No, passwords and passkeys work too")).toBeVisible();
  await press(page, "Edit single sign-on");
  await sheet(page)
    .getByLabel(/^Require for everyone/)
    .check();
  await sheet(page).getByLabel("Sign in again after, in days").fill("14");
  await expect(sheet(page)).toContainText("are signed out now");
  // Somebody else changed it meanwhile, and that isn't undone unseen.
  const before = settings;
  settings = { ...settings, matchEmail: false, updatedAt: "2026-12-21T15:00:00.000Z" };
  await save(page);
  await expect(page.getByRole("alert")).toContainText("changed");
  expect(sent).toEqual([]);
  settings = before;
  await press(page, "Cancel");

  await press(page, "Edit single sign-on");
  await sheet(page)
    .getByLabel(/^Require for everyone/)
    .check();
  await sheet(page).getByLabel("Sign in again after, in days").fill("14");
  await save(page);
  await said(page, "Single sign-on saved.");
  // The secret isn't known here, and leaving it out keeps it.
  expect(sent).toEqual([
    {
      name: "Acme",
      issuer: ISSUER,
      clientId: "olliefms",
      enabled: true,
      required: true,
      matchEmail: true,
      recheckDays: 14,
    },
  ]);
  await expect(page.getByText("For everyone but administrators, every 14 days")).toBeVisible();

  // A shorter time signs people out as well, and a stored secret can be dropped.
  await press(page, "Edit single sign-on");
  await sheet(page).getByLabel("Sign in again after, in days").fill("1");
  await expect(sheet(page)).toContainText("are signed out now");
  await sheet(page).getByLabel("No client secret").check();
  await save(page);
  await expect(page.getByText("For everyone but administrators, every 1 day", { exact: true })).toBeVisible();
  expect(sent[1]).toMatchObject({ clientSecret: null, required: true, recheckDays: 1 });

  // The days aren't asked for any more, so an empty box can't be in the way.
  await press(page, "Edit single sign-on");
  await sheet(page).getByLabel("Sign in again after, in days").fill("");
  await sheet(page).getByLabel("On", { exact: true }).uncheck();
  await expect(sheet(page)).toContainText("Passwords work again for everyone");
  await expect(sheet(page)).toContainText("2 users without a password or passkey");
  await save(page);
  await expect(page.getByText("Off", { exact: true })).toBeVisible();
  expect(sent[2]).toMatchObject({ enabled: false, required: false, recheckDays: 1 });

  // This server didn't know of app lists so far, and would refuse the setting.
  await press(page, "Edit single sign-on");
  await expect(sheet(page).getByLabel(/^Additional scope/)).toHaveCount(0);
  await press(page, "Cancel");
  settings = { ...settings, appsScope: null };
  await page.reload();
  await press(page, "Edit single sign-on");
  const scope = sheet(page).getByLabel(/^Additional scope/);
  await scope.fill("two scopes");
  await save(page);
  expect(await scope.evaluate((box: HTMLInputElement) => box.validity.patternMismatch)).toBe(true);
  await scope.fill("apps");
  await save(page);
  await expect(page.locator(".facts")).toContainText("Additional scopeapps");
  expect(sent[3]).toMatchObject({ appsScope: "apps" });
  // Another client may not be allowed the scope, so it isn't carried over.
  await press(page, "Edit single sign-on");
  await expect(scope).toHaveValue("apps");
  await sheet(page).getByLabel("Client ID").fill("another");
  await expect(scope).toHaveValue("");
  await sheet(page).getByLabel("Client ID").fill("olliefms");
  await expect(scope).toHaveValue("apps");
  await scope.fill("");
  await save(page);
  await expect(page.locator(".facts")).not.toContainText("Additional scope");
  expect(sent[4]).toMatchObject({ appsScope: null });

  // Nothing says yet whether the server knows of it, so an empty box isn't sent.
  settings = null;
  await page.reload();
  await press(page, "Set up");
  await sheet(page).getByLabel(/^Name/).fill("Acme");
  await sheet(page).getByLabel("Issuer address").fill(ISSUER);
  await sheet(page).getByLabel("Client ID").fill("olliefms");
  await save(page);
  await said(page, /^Single sign-on saved/);
  expect(sent[5]).not.toHaveProperty("appsScope");
});
