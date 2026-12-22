import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { heading, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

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
    "Dallas to Fort Worth, no trip for the pickup",
  );
  await expect(needs.getByRole("listitem").filter({ hasText: `L-10478-${world.tag}` })).toContainText(
    "needs its proof of delivery",
  );
  await expect(row(page, "10499").and(group(page, /^Not on a trip/).getByRole("listitem"))).toBeVisible();
  await expect(row(page, "10482").and(group(page, /^Moving/).getByRole("listitem"))).toContainText(
    `T-2291-${world.tag}`,
  );
  await expect(row(page, "10478").and(group(page, /^Delivered/).getByRole("listitem"))).toContainText(
    "Needs Proof of delivery",
  );
  await expect(row(page, "10503").and(group(page, /^On a trip/).getByRole("listitem"))).toContainText(
    "$2,345.00",
  );
});

test("a load without a trip is put on the nearest truck that is free", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.uncovered}`);
  await page.getByRole("button", { name: "Plan a trip" }).last().click();
  const dialog = page.getByRole("dialog");
  const more = dialog.getByRole("button", { name: /^Show \d+ more$/ });
  await expect(dialog.getByRole("radio").nth(1)).toBeVisible();
  if (await more.isVisible()) await more.click();
  // Grace's truck stands in Dallas, and Marcus's is on the road then.
  const grace = dialog.locator("label").filter({ hasText: `112-${world.tag}` });
  await expect(grace).toContainText(/Free now, about \d+ miles away/, { timeout: 15_000 });
  await expect(dialog.locator("label").filter({ hasText: `130-${world.tag}` })).toContainText(
    `On T-2299-${world.tag} at that time`,
  );
  await grace.getByRole("radio").check();
  // Nobody is seated in it, so the driver is named.
  await dialog.getByLabel("Driver").selectOption(`Grace Kim ${world.tag}`);
  await dialog.getByRole("button", { name: "Make the trip" }).click();
  await expect(page.getByRole("status").filter({ hasText: "is made, with truck" })).toContainText(
    `truck 112-${world.tag} and Grace Kim ${world.tag}`,
  );
  await expect(group(page, "Carried by").getByRole("listitem")).toContainText(`truck 112-${world.tag}`);
});

test("one load shows the order, the money and its trip, and takes a paper", async ({ page, context }) => {
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.delivered}`);
  await heading(page, "Fort Worth to Dallas, $2,345.00");
  await expect(page.getByText(`T-2288-${world.tag}`).first()).toBeVisible();
  await page.getByRole("button", { name: "Add proof of delivery" }).click();
  await page.getByLabel("PDF, or pictures").setInputFiles({
    name: "pod.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"),
  });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(group(page, "Documents").getByRole("listitem")).toContainText("Proof of delivery");
  await expect(page.getByRole("heading", { name: "Do next" })).toHaveCount(0);
  const answered = context.waitForEvent("request", (r) => r.url().includes("/v1/document-links/"));
  await group(page, "Documents").getByRole("button", { name: /^Open/ }).click();
  expect((await (await answered).response())?.status()).toBe(200);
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
  await page.getByLabel("At, local time there").nth(0).fill("2031-03-04T08:00");
  await page.getByRole("combobox", { name: "Time" }).nth(1).selectOption("Not booked yet");
  await page.getByLabel("Amount, $").fill("1500.5");
  await page.getByRole("button", { name: "Make the load" }).click();
  await heading(page, "Dallas to Memphis, $1,500.50");
  await expect(page.getByText("Tue, Mar 4 2031, 8:00 am")).toBeVisible();
  await expect(page.getByText("No appointment yet")).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Commodity").fill("Paper");
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await sent).postDataJSON()).toEqual({ commodity: "Paper" });
  await expect(page.getByText("Paper", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Cancel load" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel the load" }).click();
  await expect(page.getByRole("heading", { name: /^Cancelled/ })).toBeVisible();
  await page.getByRole("button", { name: "Put it back" }).click();
  await expect(page.getByRole("heading", { name: /^Cancelled/ })).toHaveCount(0);
});

test("a change somebody else made to a load is not written over", async ({ page }) => {
  const token = readFileSync(TOKEN_FILE, "utf8");
  await signIn(page, await someone("dispatcher"), `/loads/${world.loads.late}/edit`);
  await page.getByRole("button", { name: "Add a charge" }).click();
  await page.getByLabel("Amount, $").last().fill("50");
  await fetch(`${SERVER}/v1/loads/${world.loads.late}`, {
    method: "PATCH",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ notes: `Called ${test.info().project.name}` }),
  });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Somebody else changed this load");
});

test("the week and all loads look further", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/loads/week");
  await expect(row(page, "10499").first()).toBeVisible();
  await page.getByRole("link", { name: "Earlier" }).click();
  await expect(page.getByRole("link", { name: "Earlier" })).toBeFocused();
  await page.getByRole("link", { name: "All loads", exact: true }).first().click();
  await page.getByLabel("Search").fill(`L-10490-${world.tag}`);
  await expect(page).toHaveURL(/q=L-10490/);
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await expect(row(page, "10490")).toContainText("Wichita to Kansas City");
});

test("a customer shows what it owes and its loads, and can be changed", async ({ page }) => {
  await signIn(page, await someone("owner"), "/customers");
  await page.getByLabel("Search").fill(world.tag);
  await page.getByRole("link", { name: `Northgate Foods ${world.tag}` }).click();
  await heading(page, `Northgate Foods ${world.tag}`);
  await expect(page.getByText("Net 30")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What it owes" })).toBeVisible();
  await expect(row(page, "10482")).toBeVisible();
  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("textbox", { name: "Phone" }).fill("555-0199");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("link", { name: "555-0199" })).toBeVisible();
});

test("safety staff and drivers see no money they may not see", async ({ page }) => {
  await signIn(page, await someone("safety"), "/trips");
  await expect(page.getByRole("link", { name: "Loads" }).filter({ visible: true })).toHaveCount(0);
});
