import { expect, type Page, test } from "@playwright/test";
import { button, meanwhile, signIn, someone } from "./people.js";

// While it is on, the server's sign-in page asks everybody for it first. So this runs after all other tests, once.
// The company's own sign-in server is e2e/provider.mjs, with a certificate that no browser knows.
test.use({ ignoreHTTPSErrors: true });

const ISSUER = "https://127.0.0.1:4443";
const press = (page: Page, name: string) => button(page, name, true).click();
const sheet = (page: Page) => page.getByRole("dialog");
const save = (page: Page) => sheet(page).getByRole("button", { name: "Save", exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();

test.afterEach(async () => {
  if ((await meanwhile("GET", "idp/company-sign-in")).settings)
    await meanwhile("DELETE", "idp/company-sign-in");
});

test("the company's sign-in server is set up, lets somebody in, and is removed", async ({
  page,
  browser,
}) => {
  const email = `kim-${crypto.randomUUID().slice(0, 8)}@example.com`;
  const { id } = await meanwhile("POST", "idp/users", {
    username: email.split("@")[0],
    displayName: "Kim Ortiz",
    email,
    roles: ["dispatcher"],
  });
  test.slow();
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Single sign-on" }).click();
  await expect(page.getByRole("heading", { name: "Not set up" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Copy redirect address/ })).toContainText(
    "http://localhost:3000/idp/sign-in/company/callback",
  );
  await press(page, "Set up");
  const issuer = sheet(page).getByLabel("Issuer address");
  await sheet(page).getByLabel(/^Name/).fill("Acme");
  await issuer.fill("https://127.0.0.1:4443/nowhere");
  await sheet(page).getByLabel("Client ID").fill("olliefms");
  await sheet(page).getByLabel("Client secret").fill("for-tests-only");
  await expect(sheet(page).getByLabel(/^Require for everyone/)).toBeDisabled();
  await save(page);
  await expect(page.getByRole("alert")).toContainText("can't be used");
  await issuer.fill(ISSUER);
  await save(page);
  await said(page, /^Single sign-on saved\. Test it/);
  await expect(page.getByText(/^Not used yet/)).toBeVisible();

  // Kim has no password here, and an address that the company's server vouches for.
  const other = await browser.newContext({ ignoreHTTPSErrors: true });
  const kim = await other.newPage();
  await kim.goto("http://localhost:4173/");
  await kim.getByRole("button", { name: "Sign in" }).click();
  await kim.getByRole("button", { name: "Sign in with Acme" }).click();
  await kim.getByLabel("Email").fill(email);
  await kim.getByRole("button", { name: "Continue" }).click();
  await expect(kim.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await other.close();

  await page.reload();
  await expect(page.locator(".facts")).toContainText("Linked users1");
  await expect(page.getByText(/^Not used yet/)).toHaveCount(0);
  await press(page, "Edit single sign-on");
  await expect(sheet(page).getByLabel(/^Require for everyone/)).toBeEnabled();
  // Another client knows nobody here, so nobody can be held to it yet.
  await sheet(page).getByLabel("Client ID").fill("another");
  await expect(sheet(page)).toContainText("unlinks 1 user");
  await expect(sheet(page).getByLabel(/^Require for everyone/)).toBeDisabled();
  await expect(sheet(page).getByLabel("Client secret", { exact: true })).toHaveAttribute("required");
  // The same server, by its discovery address.
  await sheet(page).getByLabel("Client ID").fill("olliefms");
  await sheet(page).getByLabel("Issuer address").fill(`${ISSUER}/.well-known/openid-configuration`);
  await expect(sheet(page)).not.toContainText("unlinks 1 user");
  await expect(sheet(page).getByLabel(/^Require for everyone/)).toBeEnabled();
  await sheet(page)
    .getByLabel(/^Additional scope/)
    .fill("apps");
  await save(page);
  await expect(page.locator(".facts")).toContainText("Additional scopeapps");

  await page.goto(`/settings/people/${id}`);
  await expect(page.getByText(/^Linked by email/)).toBeVisible();
  await press(page, "Unlink");
  await sheet(page).getByRole("button", { name: "Unlink", exact: true }).click();
  await said(page, "Kim Ortiz unlinked.");
  await expect(page.getByText(/^Linked by email/)).toHaveCount(0);

  await page.goto("/settings/sign-on");
  await press(page, "Remove single sign-on");
  await sheet(page).getByRole("button", { name: "Remove", exact: true }).click();
  await said(page, "Single sign-on removed.");
  await expect(page.getByRole("heading", { name: "Not set up" })).toBeVisible();
});
