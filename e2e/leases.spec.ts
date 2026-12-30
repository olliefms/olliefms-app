import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { button, filed, heading, meanwhile, signIn, someone } from "./people.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const card = (page: Page, name: string) =>
  page.locator("section.card").filter({ has: page.getByRole("heading", { name, exact: true }) });

/** A carrier, and a truck with a driver of the test's own. */
async function leasing() {
  const units = await equipment();
  const name = `Landmark ${units.tag}`;
  const carrier = await meanwhile("POST", "customers", {
    name,
    mcNumber: "123456",
    dotNumber: "7654321",
    carrier: { legalName: `${name} Inc.`, scac: "LMKA", phone: "904-555-0100" },
  });
  return { ...units, name, carrier };
}

test("a lease is entered, a truck comes off it, and it is renewed", async ({ page }) => {
  const { name, truck, tag } = await leasing();
  const { truck: other } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/compliance/leases");
  await heading(page, "Compliance");
  await button(page, "New lease").click();
  await page.getByRole("combobox", { name: "Carrier (a customer)" }).fill(name);
  await page.getByRole("listbox").getByRole("option", { name }).click();
  await page.getByLabel("Starts", { exact: true }).fill(day(-30));
  await page.getByLabel("Last day (blank: open)").fill(day(300));
  await page.getByLabel("Lease number, optional").fill(`LS-${tag}`);
  const units = page.getByRole("group", { name: /^Trucks/ });
  for (const { unitNumber } of [truck, other]) {
    const search = units.getByRole("searchbox");
    if (await search.isVisible()) await search.fill(unitNumber);
    await units.getByRole("checkbox", { name: unitNumber }).check();
  }
  await expect(units.getByText("Trucks (2 selected)")).toBeVisible();
  await page.getByLabel("Lease agreement, optional").setInputFiles("e2e/files/scan.pdf");
  await button(page, "Add lease").click();
  await heading(page, `Lease to ${name}`);
  await expect(card(page, "Details")).toContainText(`Name${name} Inc.`);
  await expect(card(page, "Details")).toContainText("SCACLMKA");
  await expect(page.getByText("Trucks must carry the lease or a statement of it.")).toBeVisible();
  await expect(page.locator("main")).toContainText("Lease agreement");

  // Whoever drives sees the statement, which says nothing of money.
  await button(page, "Add document").click();
  await page.getByRole("combobox", { name: "Document type" }).selectOption("lease_statement");
  await page.getByLabel("PDF or page images").setInputFiles("e2e/files/scan.pdf");
  await button(page, "Add", true).click();
  await expect(page.getByText("Trucks must carry")).toHaveCount(0);

  const trucks = card(page, "Trucks");
  const row = trucks.getByRole("row").filter({ hasText: other.unitNumber });
  await row.getByRole("button", { name: /^Remove/ }).click();
  await page.getByLabel(/^First day off the lease/).fill(day(5));
  await button(page, "Remove", true).click();
  await expect(row.getByRole("button", { name: /^Edit/ })).toBeVisible();
  // Taken off on the wrong day, which can be put right.
  await row.getByRole("button", { name: /^Edit/ }).click();
  await page.getByLabel(/^First day off the lease/).fill(day(-2));
  await button(page, "Save", true).click();
  await expect
    .poll(async () => {
      const { items } = await meanwhile("GET", `leases?truckId=${other.id}`);
      return items[0].trucks.map(({ removedOn }: { removedOn: string | null }) => removedOn).sort();
    })
    .toEqual([day(-2), null]);

  await button(page, "Renew").click();
  await expect(page.getByLabel("Starts", { exact: true })).toHaveValue(day(301));
  await expect(units.getByText("Trucks (1 selected)")).toBeVisible();
  await button(page, "Add lease").click();
  await expect(page.getByText("Starts later")).toBeVisible();
  await page.goto("/compliance/leases");
  await expect(page.getByRole("row").filter({ hasText: name })).toHaveCount(2);
});

test("a lease is changed and archived, and a refusal says what is in the way", async ({ page }) => {
  const { name, carrier, truck } = await leasing();
  const later = await meanwhile("POST", "customers", { name: `Zephyr ${name}` });
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-9),
    truckIds: [truck.id],
  });
  const second = await meanwhile("POST", "leases", { carrierId: later.id, startsOn: day(-3) });
  await signIn(page, await someone("fleet_manager"), `/compliance/leases/${second.id}`);
  await button(page, "Add trucks").click();
  const units = page.getByRole("group", { name: /^Trucks/ });
  const search = units.getByRole("searchbox");
  if (await search.isVisible()) await search.fill(truck.unitNumber);
  await expect(units).toContainText(`${truck.unitNumber} ${name}`);
  await units.getByRole("checkbox", { name: truck.unitNumber }).check();
  // Enter in the search only searches.
  if (await search.isVisible()) await search.press("Enter");
  await expect(page.locator("dialog[open]")).toBeVisible();
  await button(page, "Add", true).click();
  await expect(page.locator("dialog").getByRole("alert")).toContainText(name);
  await button(page, "Cancel").click();

  await page.goto(`/compliance/leases/${lease.id}`);
  await button(page, "Edit").click();
  await page.getByLabel("Last day (blank: open)").fill(day(90));
  await page.getByRole("checkbox", { name: /^Show drivers the agreement/ }).check();
  await button(page, "Save").click();
  await expect(card(page, "Details")).toContainText("AgreementShown to drivers");
  expect(await meanwhile("GET", `leases/${lease.id}`)).toMatchObject({
    endsOn: day(90),
    agreementInCab: true,
  });
  await button(page, "Archive").click();
  await button(page, "Archive", true).click();
  await expect(button(page, "Restore")).toBeVisible();
  await page.goto("/compliance/leases?show=archived");
  await expect(page.getByRole("row").filter({ hasText: name }).first()).toBeVisible();
});

test("a truck sold meanwhile isn't on the renewed lease", async ({ page }) => {
  const { name, carrier, truck, tag } = await leasing();
  const { truck: sold } = await equipment();
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-60),
    endsOn: day(9),
    number: tag,
    truckIds: [truck.id, sold.id],
  });
  await meanwhile("PATCH", `trucks/${sold.id}`, { archived: true });
  await signIn(page, await someone("fleet_manager"), `/compliance/leases/${lease.id}`);
  await button(page, "Renew").click();
  await expect(page.getByText("Trucks (1 selected)")).toBeVisible();
  await button(page, "Add lease").click();
  await expect(page.getByText("Starts later")).toBeVisible();
  await heading(page, `Lease to ${name}`);
});

test("somebody who sees no rates isn't told that the agreement is broken", async ({ page }) => {
  const { name, carrier, truck } = await leasing();
  const agreement = await filed({ type: "lease_agreement" });
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-9),
    truckIds: [truck.id],
    documentIds: [agreement.id],
  });
  await signIn(page, await someone("safety"), `/compliance/leases/${lease.id}`);
  await heading(page, `Lease to ${name}`);
  await expect(page.getByText("A document with rates isn't shown to you.")).toBeVisible();
  await expect(page.getByText("Trucks must carry the lease or a statement of it.")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  // A carrier leased to already can be found without seeing customers.
  await page.goto("/compliance/leases");
  await button(page, "New lease").click();
  await page.getByRole("combobox", { name: "Carrier" }).fill(name);
  await expect(page.getByRole("listbox").getByRole("option", { name })).toBeVisible();
});

test("a carrier's permit is entered once, and stands behind each truck leased to it", async ({ page }) => {
  const { name, carrier, truck } = await leasing();
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-9),
    truckIds: [truck.id],
  });
  await signIn(page, await someone("fleet_manager"), `/compliance/leases/${lease.id}`);
  await page.getByRole("link", { name: "Carrier's permits and insurance" }).click();
  await heading(page, name);
  await expect(page.locator("main")).toContainText("No records yet.");
  await page.getByRole("link", { name: "Add record" }).click();
  await page.getByRole("combobox", { name: "Kind" }).selectOption("insurance");
  await page.getByRole("combobox", { name: "Type" }).selectOption("auto_liability");
  await expect(page.getByRole("combobox", { name: "Holder" })).toHaveValue("carrier");
  await expect(page.getByRole("combobox", { name: "Carrier" })).toHaveValue(name);
  await page.getByLabel("Policy number").fill("AL-1");
  await page.getByLabel("Expires (blank if never)").fill(day(200));
  await button(page, "Add record").click();
  await heading(page, "Auto liability");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(card(page, "Records")).toContainText("Auto liability");

  await page.goto(`/compliance/trucks/${truck.id}`);
  await expect(page.locator("main")).toContainText(`Leased to ${name}`);
  await page.goto(`/fleet/trucks/${truck.id}`);
  await page.getByRole("link", { name, exact: true }).click();
  await heading(page, `Lease to ${name}`);

  // The lease is over: nothing of the carrier's runs out here any more.
  await meanwhile("PATCH", `leases/${lease.id}`, { endsOn: day(-1) });
  await page.goto(`/compliance/carriers/${carrier.id}`);
  await expect(page.locator("main")).toContainText("has no truck leased to it now");
});

test("a customer's carrier details are kept beside it", async ({ page }) => {
  const { carrier, name } = await leasing();
  await signIn(page, await someone("fleet_manager"), `/customers/${carrier.id}/edit`);
  await expect(page.getByLabel("Legal name")).toHaveValue(`${name} Inc.`);
  const details = page.locator("details").filter({ hasText: "Carrier details" });
  // Folded away, what is wrong in it comes in sight when saving.
  await page.getByLabel("SCAC").fill("7");
  await details.locator("summary").click();
  await expect(page.getByLabel("SCAC")).toBeHidden();
  await button(page, "Save changes").click();
  await expect(page.getByLabel("SCAC")).toBeVisible();
  await page.getByLabel("SCAC").fill("lmkb");
  await page.getByLabel("Based at").fill("1 Main Street");
  await details.getByLabel("City").fill("Jacksonville");
  await details.getByLabel(/^State or province/).fill("FL");
  await button(page, "Save changes").click();
  await expect(card(page, "Carrier")).toContainText("SCACLMKB");
  await expect(card(page, "Carrier")).toContainText("1 Main Street, Jacksonville, FL");
  expect((await meanwhile("GET", `customers/${carrier.id}`)).carrier).toMatchObject({
    legalName: `${name} Inc.`,
    phone: "904-555-0100",
  });
});

test("a driver's permit book says whose authority the truck runs under", async ({ page }) => {
  const { name, carrier, truck, driver } = await leasing();
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  const statement = await filed({ type: "lease_statement" });
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-9),
    truckIds: [truck.id],
  });
  const who = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  await signIn(page, who, "/me/permit-book");
  await expect(card(page, `Leased to ${name} Inc.`)).toContainText("DOT number7654321");
  await expect(card(page, "Not on file")).toContainText(name);
  await meanwhile("PATCH", `leases/${lease.id}`, { documentIds: [statement.id] });
  await page.reload();
  await expect(card(page, `Leased to ${name} Inc.`)).toContainText("Lease statement");
  await button(page, /^View.*Lease statement/).click();
  await expect(page.locator("dialog[open]")).toContainText("Lease statement");
});

test("a paper about a lease is filed from Documents", async ({ page }) => {
  const { name, carrier, tag } = await leasing();
  const lease = await meanwhile("POST", "leases", {
    carrierId: carrier.id,
    startsOn: day(-9),
    number: `LS-${tag}`,
  });
  await signIn(page, await someone("fleet_manager"), "/documents");
  await button(page, "New document").click();
  await page.getByLabel("PDF or page images").setInputFiles("e2e/files/scan.pdf");
  await page.getByRole("combobox", { name: "Document type" }).selectOption("lease_agreement");
  await page.getByRole("combobox", { name: "Link to" }).selectOption("lease");
  await page.getByRole("combobox", { name: "Lease" }).fill(name);
  await page.getByRole("listbox").getByRole("option", { name }).click();
  await button(page, "Add", true).click();
  await heading(page, "Lease agreement");
  await page.getByRole("link", { name: `Lease LS-${tag}` }).click();
  await heading(page, `Lease to ${name}`);
  expect((await meanwhile("GET", `leases/${lease.id}`)).documentIds).toHaveLength(1);
});

test("an older server has no leases, and nothing offers them", async ({ page }) => {
  await page.route(/\/v1\/leases\b/, (route) => route.fulfill({ status: 404, json: {} }));
  await signIn(page, await someone("fleet_manager"), "/compliance");
  await heading(page, "Compliance");
  await expect(page.getByRole("link", { name: "All records" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Leases" })).toHaveCount(0);
  await page.goto("/compliance/leases");
  await heading(page, /not found/i);
});
