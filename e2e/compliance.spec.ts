import { expect, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { filed, heading, meanwhile, signIn, someone } from "./people.js";

const group = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });
const pdf = { name: "card.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };

test("a medical card is renewed from the list, with its scan", async ({ page }) => {
  const { driver } = await equipment({ driver: { medicalCardExpiresOn: day(9) } });
  await signIn(page, await someone("safety"), "/compliance");
  await heading(page, "Compliance");
  const need = page.getByRole("listitem").filter({ hasText: `${driver.name}'s medical card runs out` });
  await expect(need).toContainText("9 days left");
  await need.getByRole("button", { name: "Record renewal" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New one runs out").fill(day(700));
  await dialog.getByLabel("A scan of it").setInputFiles(pdf);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status").filter({ hasText: "medical card runs out" })).toBeVisible();
  await expect(need).toHaveCount(0);
  expect((await meanwhile("GET", `drivers/${driver.id}`)).medicalCardExpiresOn).toBe(day(700));
  const { items } = await meanwhile("GET", `documents?driverId=${driver.id}`);
  expect(items).toMatchObject([{ type: "medical_card", expiresOn: day(700) }]);
});

test("a date another changed meanwhile isn't written over", async ({ page }) => {
  const { truck, tag } = await equipment({ truck: { registrationExpiresOn: day(5) } });
  await signIn(page, await someone("safety"), `/compliance/trucks/${truck.id}`);
  await heading(page, `Truck 9-${tag}`);
  const row = page.getByRole("listitem").filter({ hasText: "Registration" });
  await expect(page.getByRole("listitem").filter({ hasText: "Annual inspection" })).toContainText(
    "No date on record",
  );
  await row.getByRole("button", { name: "Record renewal" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("New one runs out").fill(day(300));
  await meanwhile("PATCH", `trucks/${truck.id}`, { registrationExpiresOn: day(365) });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Somebody else changed");
  expect((await meanwhile("GET", `trucks/${truck.id}`)).registrationExpiresOn).toBe(day(365));
});
test("a permit is added for a truck, renewed and archived", async ({ page }) => {
  const { tag } = await equipment();
  await signIn(page, await someone("safety"), `/compliance/new`);
  await heading(page, "Add a record");
  await page.getByLabel("Which one").selectOption({ label: "Kentucky KYU licence" });
  await page.getByLabel("Who or what holds it").selectOption({ label: "A truck" });
  await page.getByRole("combobox", { name: "Truck" }).fill(`9-${tag}`);
  await page.getByRole("option", { name: `Truck 9-${tag}` }).click();
  await page.getByLabel("Number", { exact: true }).fill(`KYU-${tag}`);
  await page.getByLabel("Runs out, empty if it doesn't").fill(day(20));
  await page.getByLabel(/States or provinces/).fill("ky");
  await page.getByLabel("A scan of it").setInputFiles(pdf);
  await page.getByRole("button", { name: "Add the record" }).click();
  await heading(page, "Kentucky KYU licence");
  await expect(page.getByText("Runs out soon, 20 days left")).toBeVisible();
  await expect(page.getByText(`KYU-${tag}`)).toBeVisible();
  await expect(group(page, "Documents").getByRole("button", { name: /Open/ })).toBeVisible();

  await page.getByRole("button", { name: "Record renewal" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Number")).toHaveValue(`KYU-${tag}`);
  await dialog.getByLabel("Runs out").fill(day(385));
  await dialog.getByRole("button", { name: "Record the renewal" }).click();
  await expect(page.getByText("Starts later, 385 days left")).toBeVisible();
  await page.getByRole("link", { name: "The term before" }).click();
  await expect(page.getByRole("link", { name: "Its next term" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Record renewal" })).toHaveCount(0);

  await page.getByRole("link", { name: "Its next term" }).click();
  await expect(page.getByText("Starts later, 385 days left")).toBeVisible();
  await page.getByRole("button", { name: "Archive" }).click();
  await dialog.getByRole("button", { name: "Archive it" }).click();
  await expect(page.getByRole("button", { name: "Bring it back" })).toBeVisible();
});

test("a policy lists its coverages and the trucks on it", async ({ page }) => {
  const { tag } = await equipment();
  await signIn(page, await someone("safety"), "/compliance/new");
  await page.getByLabel("Kind").selectOption({ label: "Insurance" });
  await page.getByLabel("Which one").selectOption({ label: "Physical damage" });
  await page.getByLabel("Who or what holds it").selectOption({ label: "The company" });
  await page.getByLabel("Policy number").fill(`PD-${tag}`);
  await page.getByLabel("Runs out, empty if it doesn't").fill(day(200));
  await page.getByLabel("It covers only the trucks and trailers listed on it").check();
  await page.getByLabel("Add a coverage").selectOption({ label: "Physical damage" });
  await page.getByRole("group", { name: "Physical damage" }).getByLabel("Deductible, $").fill("2500");
  await page.getByRole("button", { name: "Add the record" }).click();
  await heading(page, "Physical damage");
  await expect(page.getByRole("row", { name: /Physical damage/ })).toContainText("$2,500.00");

  await page.getByRole("button", { name: "Add to it" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Truck or trailer" }).fill(`9-${tag}`);
  await dialog.getByRole("option", { name: `Truck 9-${tag}` }).click();
  await dialog.getByLabel("Insured value, $").fill("85000");
  await dialog.getByRole("button", { name: "Add it" }).click();
  await expect(group(page, "Listed on it")).toContainText("insured for $85,000.00");

  await page.getByRole("link", { name: "Edit" }).click();
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByLabel("Agent", { exact: true }).fill("Pat Lee");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await sent).postDataJSON()).toEqual({ agentName: "Pat Lee" });
  await expect(page.getByText("Pat Lee")).toBeVisible();

  await page.getByRole("button", { name: "Take off" }).click();
  await dialog.getByRole("button", { name: "Take it off" }).click();
  await expect(group(page, "Listed on it")).toContainText("Nothing is listed");
});

test("the year ahead opens a month, and missing dates are named", async ({ page }) => {
  const far = day(150);
  const { driver, tag } = await equipment({ driver: { licenseExpiresOn: far } });
  await signIn(page, await someone("safety"), "/compliance");
  const month = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${far}T12:00:00Z`),
  );
  await page.getByRole("link", { name: new RegExp(`^${month}: \\d`) }).click();
  await expect(group(page, `Runs out in ${month}`)).toContainText(driver.name);
  await page.getByRole("link", { name: "See which" }).click();
  await page.getByLabel("Search").fill(tag);
  await expect(group(page, driver.name)).toContainText("Medical card");
  await expect(group(page, driver.name)).not.toContainText("Commercial license");
});

test("a dispatcher sees the records, and is offered only the dates they may change", async ({ page }) => {
  const { driver } = await equipment({ driver: { medicalCardExpiresOn: day(9) } });
  const record = await meanwhile("POST", "compliance/records", {
    kind: "permit",
    type: "twic",
    driverId: driver.id,
    expiresOn: day(12),
  });
  await signIn(page, await someone("dispatcher"), `/compliance/drivers/${driver.id}`);
  await heading(page, driver.name);
  const row = (what: string) => page.getByRole("listitem").filter({ hasText: what });
  await expect(row("Medical card").getByRole("button", { name: "Record renewal" })).toBeVisible();
  await expect(row("TWIC card")).toContainText("12 days left");
  await expect(row("TWIC card").getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Add a record" })).toHaveCount(0);
  await page.goto(`/compliance/records/${record.id}`);
  await heading(page, "TWIC card");
  await expect(page.getByRole("button", { name: /Record renewal|Archive/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
});

test("a renewal says when its scan wasn't filed, however late that is known", async ({ page }) => {
  const { truck } = await equipment();
  const record = await meanwhile("POST", "compliance/records", {
    kind: "permit",
    type: "kyu",
    truckId: truck.id,
    expiresOn: day(12),
  });
  await signIn(page, await someone("safety"), `/compliance/records/${record.id}`);
  await page.route("**/v1/documents", async (route) => {
    // Long enough for the news of the renewal to come round first.
    await new Promise((done) => setTimeout(done, 3000));
    await route.fulfill({ status: 422, contentType: "application/problem+json", body: "{}" });
  });
  await page.getByRole("button", { name: "Record renewal" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Runs out").fill(day(400));
  await dialog.getByLabel("A scan of the new one").setInputFiles(pdf);
  await dialog.getByRole("button", { name: "Record the renewal" }).click();
  await expect(page.getByText("Its document wasn't filed, so add it again")).toBeVisible({ timeout: 10_000 });
  await expect(page).not.toHaveURL(new RegExp(record.id));
});

test("a certificate can be sent once there is one, whoever adds it", async ({ page }) => {
  const policy = await meanwhile("POST", "compliance/records", {
    kind: "insurance",
    type: "motor_truck_cargo",
    expiresOn: day(300),
  });
  await signIn(page, await someone("safety"), `/compliance/records/${policy.id}`);
  await heading(page, "Motor truck cargo");
  const links = [{ kind: "complianceRecord", id: policy.id }];
  await filed({ type: "insurance", links });
  await expect(group(page, "Documents").getByRole("button", { name: /Open/ })).toHaveCount(1, {
    timeout: 15_000,
  });
  await expect(page.getByRole("button", { name: "Send the certificate" })).toHaveCount(0);
  await filed({ type: "certificate_of_insurance", links });
  await expect(page.getByRole("button", { name: "Send the certificate" })).toBeVisible({ timeout: 15_000 });
});

test("another kind of record takes along nothing it has no place for", async ({ page }) => {
  const { driver, tag } = await equipment();
  await signIn(page, await someone("safety"), "/compliance/new");
  const which = page.getByLabel("Which one");
  await which.selectOption({ label: "Another one" });
  await page.getByLabel("Its name").fill("Beer permit");
  await page.getByLabel("Who or what holds it").selectOption({ label: "A truck" });
  await page.getByRole("combobox", { name: "Truck" }).fill(`9-${tag}`);
  await page.getByRole("option", { name: `Truck 9-${tag}` }).click();
  await which.selectOption({ label: "TWIC card" });
  await page.getByRole("combobox", { name: "Driver" }).fill(tag);
  await page.getByRole("option", { name: driver.name }).click();
  await page.getByRole("button", { name: "Add the record" }).click();
  await heading(page, "TWIC card");
  await expect(page.getByRole("link", { name: driver.name })).toBeVisible();
});
