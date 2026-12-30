import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { button, filed, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});

const row = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const card = (page: Page, name: string) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { name, exact: true }) });
const pick = async (page: Page, label: string, words: string) => {
  await page.getByRole("combobox", { name: label, exact: true }).fill(words);
  await page.getByRole("listbox").getByRole("option", { name: words }).first().click();
};
const search = (page: Page, words: string) => page.getByRole("searchbox", { name: "Search" }).fill(words);
const read = (id: string) => meanwhile("GET", `documents/${id}`);

test("a paper filed with nothing is found, linked, shared with drivers and archived", async ({ page }) => {
  const title = `Yard rules ${world.tag}`;
  const { id } = await filed({ type: "policy", title });
  await signIn(page, await someone("fleet_manager"), "/documents");
  await heading(page, "Documents");
  await search(page, title);
  await expect(row(page, title)).toBeVisible();
  await row(page, title).getByRole("link", { name: title }).click();
  await heading(page, title);
  await expect(card(page, "Linked to")).toContainText(/Nothing|No links/);

  await button(page, "Link record").click();
  await page.getByRole("combobox", { name: "Link to" }).selectOption("customer");
  await page.getByRole("combobox", { name: "Customer" }).click();
  await page.getByRole("listbox").getByRole("option").first().click();
  await button(page, "Link", true).click();
  await expect(page.getByText(/^Linked to /)).toBeVisible();
  await expect(card(page, "Linked to").getByRole("link", { name: /./ })).toBeVisible();
  expect((await read(id)).links).toHaveLength(1);

  await button(page, "Share with drivers").click();
  await button(page, "Share", true).click();
  await expect(card(page, "Shared with drivers")).toContainText("All drivers");
  await button(page, "Share with drivers").click();
  await page.getByRole("combobox", { name: "Share with" }).selectOption("driver");
  await pick(page, "Driver", "Marcus");
  await button(page, "Share", true).click();
  await expect(card(page, "Shared with drivers").getByRole("listitem")).toHaveCount(2);
  await button(page, "Remove sharing with All drivers").click();
  await button(page, "Stop sharing").click();
  await expect(card(page, "Shared with drivers").getByRole("listitem")).toHaveCount(1);
  expect((await read(id)).audience).toMatchObject([{ kind: "driver" }]);

  await button(page, /^Remove link to/).click();
  await button(page, "Remove", true).click();
  await expect(card(page, "Linked to")).toContainText(/Nothing|No links/);

  await button(page, "Archive").click();
  await button(page, "Archive", true).click();
  await expect(page.getByText(/^Archived /)).toBeVisible();
  await expect(button(page, "Edit", true)).toHaveCount(0);
  await page.goto("/documents?show=archived");
  await search(page, title);
  await expect(row(page, title)).toBeVisible();
});

test("a new document is added from the list, and edited", async ({ page }) => {
  const title = `Form 2290 ${world.tag}`;
  await signIn(page, await someone("fleet_manager"), "/documents");
  await button(page, "New document").click();
  await page.getByLabel("PDF or page images").setInputFiles("e2e/files/scan.pdf");
  await page.getByRole("combobox", { name: "Document type" }).selectOption("registration");
  await page.getByLabel("Title, optional").fill(title);
  await page.getByRole("combobox", { name: "Link to" }).selectOption("driver");
  await pick(page, "Driver", "Marcus");
  await button(page, "Add", true).click();
  await heading(page, title);
  await expect(card(page, "Linked to").getByRole("link", { name: /Driver|Marcus/ })).toBeVisible();

  await button(page, "Edit", true).click();
  await page.getByLabel("Expires, optional").fill("2020-01-31");
  await page.getByLabel("Tags, separated by commas").fill("Tax, 2290, tax");
  await page.getByLabel("Notes, optional").fill("Stamped copy.");
  await button(page, "Save", true).click();
  await expect(card(page, "Details")).toContainText("Expired");
  await expect(card(page, "Details")).toContainText("tax, 2290");
  await expect(card(page, "Details")).toContainText("Stamped copy.");
});

test("what this person can't do is said, and what they can't see isn't offered", async ({ page }) => {
  const title = `Rate con ${world.tag}`;
  await filed({ type: "rate_confirmation", title });
  await signIn(page, await someone("dispatcher"), "/documents");
  await search(page, title);
  await row(page, title).getByRole("link", { name: title }).click();
  await button(page, "Share with drivers").click();
  await expect(page.getByRole("dialog")).toContainText("drivers never see documents of this type");
  await button(page, "Close", true).click();
  await button(page, "Archive").click();
  await expect(page.getByRole("dialog")).toContainText("within a day of adding them");
});

test("a paper on a load leads to its own page, and a driver has no list of them", async ({
  page,
  browser,
}) => {
  const title = `Signed BOL ${world.tag}`;
  await filed({ type: "bol", title, links: [{ kind: "load", id: world.loads.delivered }] });
  await signIn(page, await someone("fleet_manager"), `/loads/${world.loads.delivered}`);
  await page.getByRole("link", { name: title }).click();
  await heading(page, title);
  await card(page, "Linked to").getByRole("link", { name: /Load/ }).click();
  await expect(page).toHaveURL(new RegExp(world.loads.delivered));

  const other = await (await browser.newContext()).newPage();
  await signIn(other, await someone("driver"), "/documents");
  await expect(other.getByRole("navigation").getByRole("link", { name: "Documents" })).toHaveCount(0);
  await expect(other.getByRole("button", { name: "New document" })).toHaveCount(0);
});

test("the papers linked to nothing are listed by themselves, without a bill's own", async ({ page }) => {
  const [loose, linked] = [`Loose scan ${world.tag}`, `Linked scan ${world.tag}`];
  await filed({ type: "other", title: loose });
  await filed({ type: "other", title: linked, links: [{ kind: "load", id: world.loads.delivered }] });
  await signIn(page, await someone("fleet_manager"), "/documents");
  await page.getByRole("combobox", { name: "Show" }).selectOption("unlinked");
  await search(page, world.tag);
  await expect(row(page, loose)).toBeVisible();
  await expect(row(page, linked)).toHaveCount(0);
  await page.getByRole("combobox", { name: "Show" }).selectOption("");
  await expect(row(page, linked)).toContainText(/Load \S/);
});
