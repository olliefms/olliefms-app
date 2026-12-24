import { mkdir, readFile, writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { zipOf } from "../test/zip.js";
import { button, meanwhile, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

// The company has one theme, which everybody sees at once. So this runs after all other tests, once.
const press = (page: Page, name: string) => button(page, name, true).click();
const said = (page: Page, words: string) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
const menu = (page: Page) => page.locator(".menu .home");

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await meanwhile("DELETE", "system/brand/theme");
  await meanwhile("PATCH", "system/brand", { mainColor: null });
});

/** The example theme, with a font: the app's own under another name. */
async function example(change: object = {}) {
  const folder = "examples/themes/tallgrass/";
  const theme = JSON.parse(await readFile(`${folder}theme.json`, "utf8"));
  const font = { family: "Tall Sans", files: [{ src: "tall.woff2", weight: "300 900" }] };
  const files: Record<string, string | Uint8Array> = {
    "theme.json": JSON.stringify({ ...theme, font, ...change }),
    "tall.woff2": await readFile(
      "node_modules/@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
    ),
  };
  for (const name of ["logo.svg", "logo-dark.svg", "icon.svg"]) files[name] = await readFile(folder + name);
  return files;
}
const zipped = (files: Record<string, string | Uint8Array>) => ({
  name: "theme.zip",
  mimeType: "application/zip",
  buffer: zipOf(Object.fromEntries(Object.entries(files).map(([name, file]) => [`tallgrass/${name}`, file]))),
});
const hasFont = (page: Page, family: string) =>
  page.evaluate(
    (family) =>
      [...document.fonts].some(
        (face) => face.family.replaceAll('"', "") === family && face.status === "loaded",
      ),
    family,
  );

test("a theme is opened, previewed, saved, worn by everybody, and taken off", async ({ page, browser }) => {
  test.slow();
  await signIn(page, await someone("owner"), "/settings/appearance");
  await expect(page.getByText("Default look")).toBeVisible();
  await expect(menu(page)).toHaveText("OllieFMS");

  await page.getByLabel("Theme ZIP file").setInputFiles(zipped({ "theme.json": '{"format": 1, "nope": 2}' }));
  await expect(page.getByRole("alert")).toContainText('unknown entry, "nope"');
  await expect(save(page)).toBeDisabled();

  await page.getByLabel("Theme ZIP file").setInputFiles(zipped(await example()));
  await expect(page.getByText("Tallgrass 1.0")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // It is only in the preview: its menu along the top, its logo and its font. No colors were chosen, so its own are.
  const sample = page.locator(".sample.themed");
  await expect(sample).toHaveAttribute("data-navigation", "top");
  await expect(sample.locator("img")).toBeVisible();
  await expect(sample).toHaveCSS("font-family", /OllieFMS preview/);
  await expect(page.getByRole("textbox", { name: "Main color", exact: true })).toHaveValue("#a8430f");
  await expect(menu(page)).toHaveText("OllieFMS");
  // Its font is served to anybody, so somebody has to say that it may be.
  await save(page).click();
  await expect(page.getByRole("checkbox", { name: /font license/ })).toBeFocused();
  expect((await meanwhile("GET", "system/brand/theme")).theme).toBeNull();
  await page.getByRole("checkbox", { name: /font license/ }).check();
  // Another copy of the server that hasn't heard of the change yet doesn't take it off again.
  const old = page.waitForResponse(`${SERVER}/v1/brand`);
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({
      json: { brand: null, theme: null },
      headers: { "access-control-allow-origin": "http://localhost:4173" },
    }),
  );
  await save(page).click();
  await said(page, "Appearance saved.");
  await old;

  const worn = async (page: Page) => {
    const logo = page.locator("img.brand").first();
    await expect(logo).toHaveAttribute("src", new RegExp(`^${SERVER}/brand/theme/.*\\.png$`));
    await expect(logo).toHaveAttribute("alt", "Tallgrass Freight");
    await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(720);
    await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
    await expect(page.locator("body")).toHaveCSS("font-family", /Tall Sans/);
    await expect.poll(() => hasFont(page, "Theme Tall Sans")).toBe(true);
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", /\/brand\/theme\//);
  };
  await worn(page);
  await page.unroute(`${SERVER}/v1/brand`);
  await expect(page).toHaveTitle("Appearance · Tallgrass Freight");
  await expect(page.locator(".shell")).toHaveAttribute("data-navigation", "top");
  await page.getByRole("link", { name: "About" }).first().click();
  await expect(page.getByText("Tallgrass 1.0, by Tallgrass Freight")).toBeVisible();
  await expect(page.getByRole("link", { name: /source/i }).first()).toBeVisible();

  // The notices keep the app's own font: a theme's may have no letters in it.
  await expect(page.locator(".legal")).toHaveCSS("font-family", /^"Figtree Variable"/);

  // Somebody signed out sees it, and can still open About.
  const theirs = await (await browser.newContext()).newPage();
  await theirs.goto("/");
  await expect(theirs.locator("html")).toHaveAttribute("data-density", "compact");
  await theirs.getByRole("link", { name: "About" }).click();
  await expect(theirs.getByRole("heading", { name: "About this app" })).toBeVisible();

  // It is on from the start, with no server. A logo that can't be had gives way to the name.
  await page.route(`${SERVER}/**`, (route) => route.abort());
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-density", "compact");
  await expect(menu(page)).toHaveText("Tallgrass Freight");
  await page.unroute(`${SERVER}/**`);
  await page.goto("/settings/appearance");

  await press(page, "Default look");
  await page.getByRole("dialog").getByRole("button", { name: "Remove theme" }).click();
  await said(page, "Theme removed.");
  await expect(menu(page)).toHaveText("OllieFMS");
  await expect(page.locator("body")).toHaveCSS("font-family", /Figtree/);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute("href", "/icon.svg");
  // The colors stay.
  await expect(page.getByRole("textbox", { name: "Main color", exact: true })).toHaveValue("#a8430f");
  await theirs.context().close();
});

test("a folder will do, a company's colors stay, and Cancel leaves everything", async ({ page }, info) => {
  await meanwhile("PATCH", "system/brand", { mainColor: "#1c62d1" });
  await signIn(page, await someone("owner"), "/settings/appearance");
  const folder = info.outputPath("tallgrass");
  await mkdir(folder, { recursive: true });
  for (const [name, file] of Object.entries(await example({ font: undefined })))
    await writeFile(`${folder}/${name}`, file);
  await page.getByLabel("Theme folder").setInputFiles(folder);
  await expect(page.getByText("Tallgrass 1.0")).toBeVisible();
  const main = page.getByRole("textbox", { name: "Main color", exact: true });
  await expect(main).toHaveValue("#1c62d1");
  await press(page, "Use theme colors");
  await expect(main).toHaveValue("#a8430f");
  await press(page, "Cancel");
  await expect(main).toHaveValue("#1c62d1");
  await expect(page.getByText("Default look")).toBeVisible();
  expect((await meanwhile("GET", "system/brand/theme")).theme).toBeNull();

  // Pressed before the theme is read, Cancel holds too.
  await page.getByLabel("Theme folder").evaluate((input) =>
    input.addEventListener("change", () =>
      setTimeout(() => {
        for (const button of document.querySelectorAll("button"))
          if (button.textContent === "Cancel") button.click();
      }),
    ),
  );
  await page.getByLabel("Theme folder").setInputFiles(folder);
  await page.waitForTimeout(1_000);
  await expect(page.getByText("Default look")).toBeVisible();
  await expect(save(page)).toBeDisabled();
});

test("a theme that somebody else saved meanwhile is neither replaced nor removed unseen", async ({
  page,
}) => {
  await signIn(page, await someone("owner"), "/settings/appearance");
  await expect(page.getByText("Default look")).toBeVisible();
  await meanwhile("PUT", "system/brand/theme", { theme: { format: 1, name: "Theirs" } });
  await page.getByLabel("Theme ZIP file").setInputFiles(zipped(await example({ font: undefined })));
  await expect(page.getByText("Tallgrass 1.0")).toBeVisible();
  await save(page).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this theme");
  expect(await meanwhile("GET", "system/brand/theme")).toMatchObject({ theme: { name: "Theirs" } });
  await press(page, "Cancel");
  await expect(page.getByText("Theirs", { exact: true })).toBeVisible();
  await meanwhile("PUT", "system/brand/theme", { theme: { format: 1, name: "Theirs again" } });
  await press(page, "Default look");
  await page.getByRole("dialog").getByRole("button", { name: "Remove theme" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Someone else changed the theme");
  expect(await meanwhile("GET", "system/brand/theme")).toMatchObject({ theme: { name: "Theirs again" } });
});

test("one that this version can't use changes nothing, and About says why", async ({ page }) => {
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({
      json: { brand: null, theme: { format: 2, name: "Later", radius: 0 } },
      headers: { "access-control-allow-origin": "http://localhost:4173" },
    }),
  );
  await page.goto("/about");
  await expect(page.getByText(/company's theme couldn't be used: format must be 1/)).toBeVisible();
  await expect(page.locator("html")).toHaveCSS("--radius", "14px");
});

test.describe("with a custom layout", () => {
  // The service worker would answer for the description by itself.
  test.use({ serviceWorkers: "block" });
  test("it takes on a theme that is saved while it is open", async ({ page }) => {
    await page.route("**/config.json", async (route) =>
      route.fulfill({
        json: { ...(await (await route.fetch()).json()), chrome: "/extensions/one-line/chrome.json" },
      }),
    );
    await signIn(page, await someone("owner"), "/settings/appearance");
    const bar = page.frameLocator('iframe[title="Page bar"]').locator("html");
    const font = () => bar.evaluate((html) => html.style.getPropertyValue("--font"));
    const accent = () => bar.evaluate((html) => html.style.getPropertyValue("--button"));
    await expect.poll(font).toBe('"Figtree"');
    const before = await accent();
    await page.getByLabel("Theme ZIP file").setInputFiles(zipped(await example()));
    await page.getByRole("checkbox", { name: /font license/ }).check();
    await save(page).click();
    await said(page, "Appearance saved.");
    await expect.poll(font).toBe('"Tall Sans"');
    await expect.poll(accent).not.toBe(before);
  });
});
