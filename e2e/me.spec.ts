import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { button, filed, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
const driving = (role: string | string[] = "driver") =>
  someone(role, (principalId) => meanwhile("PATCH", `drivers/${world.driver}`, { principalId }));
const day = (ahead: number) => new Date(Date.now() + ahead * 86_400_000).toISOString().slice(0, 10);

test("a driver has their permit book, and its papers to save", async ({ page }) => {
  const { id: truckId } = await meanwhile("POST", "trucks", {
    unitNumber: `CAB-${crypto.randomUUID().slice(0, 8)}`,
  });
  await meanwhile("PUT", `trucks/${truckId}/roster`, { driverIds: [world.driver] });
  const number = `CAB-${world.tag}-${Date.now()}`;
  const scan = await filed({ type: "permit", title: "Cab card" });
  await meanwhile("POST", "compliance/records", {
    kind: "filing",
    type: "irp_cab_card",
    truckId,
    number,
    expiresOn: day(12),
    carryInCab: true,
    documentIds: [scan.id],
  });
  await signIn(page, await driving(), "/me");
  await heading(page, "Permit book");
  const row = page.getByRole("listitem").filter({ hasText: number });
  await expect(row).toContainText(/1[12] days left/);
  // The next term, listed where nothing is in force, isn't good yet.
  await meanwhile("POST", "compliance/records", {
    kind: "permit",
    type: "twic",
    driverId: world.driver,
    number: `TW-${number}`,
    validFrom: day(20),
    expiresOn: day(900),
    carryInCab: true,
  });
  await page.reload();
  const next = page.getByRole("listitem").filter({ hasText: `TW-${number}` });
  await expect(next).toContainText("Starts ");
  await expect(next).not.toContainText("Expires");
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    row.getByRole("button", { name: /^Download/ }).click(),
  ]);
  expect(file.suggestedFilename()).toMatch(/CAB-.*\.pdf$/);
  const [all] = await Promise.all([page.waitForEvent("download"), button(page, "Download all").click()]);
  expect(all.suggestedFilename()).toBe("Permit-book.pdf");
});

test("a driver reads their own record, and changes only what is theirs", async ({ page }) => {
  await meanwhile("PATCH", `drivers/${world.driver}`, {
    licenseNumber: "TX-778",
    medicalCardExpiresOn: day(5),
    notes: "Late twice in May",
  });
  await signIn(page, await driving(), "/me/driver");
  const main = page.getByRole("main");
  await expect(main).toContainText("TX-778");
  await expect(main).toContainText(/[45] days left/);
  await expect(main).not.toContainText(/Late twice|User account/);
  await main.getByRole("link", { name: "Edit contact details" }).click();
  await heading(page, "Edit contact details");
  await expect(page.getByLabel("License number")).toHaveCount(0);
  await page.getByLabel("Email").fill("marcus@example.com");
  // The office changes something else meanwhile, and then the same thing.
  await meanwhile("PATCH", `drivers/${world.driver}`, { phone: "555-0177" });
  await button(page, "Save changes").click();
  await expect(page.getByRole("status").filter({ hasText: "Contact details saved." })).toBeVisible();
  await expect(main).toContainText("marcus@example.com");
  await expect(main).toContainText("555-0177");
  await main.getByRole("link", { name: "Edit contact details" }).click();
  await page.getByLabel("Email").fill("other@example.com");
  await meanwhile("PATCH", `drivers/${world.driver}`, { email: "office@example.com" });
  await button(page, "Save changes").click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this record");
});

test("a driver's reminder opens their own page, and the office's opens the office's", async ({
  page,
  browser,
}, info) => {
  const about = new URLSearchParams({ path: `/drivers/${world.driver}`, self: "/me/driver" });
  await signIn(page, await driving(), `/open?${about}`);
  await expect(page).toHaveURL(/\/me\/driver$/);
  await page.goto(`/open?${new URLSearchParams({ path: "/compliance/records/x", self: "/me/permit-book" })}`);
  await heading(page, "Permit book");
  const office = await browser.newPage(info.project.use as object);
  await signIn(office, await someone("fleet_manager"));
  await heading(office, "Trips");
  await expect(office.getByRole("link", { name: "My records" })).toHaveCount(0);
  await office.goto(`/open?${about}`);
  await expect(office).toHaveURL(new RegExp(`/fleet/drivers/${world.driver}$`));
  await office.goto("/me/driver");
  await heading(office, "No access");
});
