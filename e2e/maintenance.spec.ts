import { expect, type Locator, type Page, test } from "@playwright/test";
import { day, equipment } from "./fleet.js";
import { heading, meanwhile, signIn, someone } from "./people.js";

const group = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });
const pdf = { name: "work-order.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n%%EOF\n") };

/** A service plan on a truck, last done so many days ago. */
async function plan(truck: { id: string }, tag: string, service: object, started: number, odometer?: number) {
  const program = await meanwhile("POST", "maintenance/programs", {
    name: `Plan ${tag}`,
    appliesTo: "truck",
    services: [{ name: `Oil change ${tag}`, category: "oil_change", ...service }],
  });
  await meanwhile("POST", `maintenance/programs/${program.id}/units`, {
    units: [{ unitId: truck.id, startedOn: day(started), ...(odometer ? { startOdometer: odometer } : {}) }],
  });
  return program;
}

test("a late service is booked from the list, done, and counts from then", async ({ page }) => {
  const { truck, tag } = await equipment();
  await plan(truck, tag, { everyDays: 90 }, -100);
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await heading(page, "Maintenance");
  const need = page.getByRole("listitem").filter({ hasText: `Truck 9-${tag} is overdue: Oil change ${tag}` });
  await expect(need).toContainText("10 days ago");
  await need.getByRole("button", { name: "Schedule" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Scheduled for").fill(day(0));
  await dialog.getByLabel("Shop").fill("Lone Star Oil");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("status").filter({ hasText: "added" })).toBeVisible();
  await expect(need).toContainText("Job open.");
  const planned = group(page, "The next 5 weeks").getByRole("link", {
    name: new RegExp(`9-${tag} Oil change`),
  });
  // The job and what is due are read apart: for a moment both are on the calendar.
  await expect(planned).toHaveCount(1);
  await expect(planned).toContainText("Scheduled");

  await need.getByRole("button", { name: "Mark done" }).click();
  await dialog.getByLabel("Odometer, miles").fill("412000");
  await dialog.getByLabel("Work order or report").setInputFiles(pdf);
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(need).toHaveCount(0);

  await page.goto(`/maintenance/trucks/${truck.id}`);
  await heading(page, `Truck 9-${tag}`);
  await expect(group(page, "Service")).toContainText("Not due yet");
  await group(page, "History")
    .getByRole("link", { name: `Oil change ${tag}` })
    .click();
  await expect(page.getByText("412,000 mi")).toBeVisible();
  await expect(page.getByText("Lone Star Oil")).toBeVisible();
  await expect(group(page, "Documents").getByRole("button", { name: /^View/ })).toBeVisible();
});

test("a service counted in miles is guessed at on the calendar", async ({ page }) => {
  const { truck, tag } = await equipment();
  await plan(truck, tag, { everyMiles: 10_000 }, -30, 100_000);
  // 9,000 miles in 30 days leaves 1,000, which is some days more.
  await meanwhile("POST", "maintenance", {
    truckId: truck.id,
    category: "tires",
    description: "New steers",
    complete: { odometer: 109_000 },
  });
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await expect(
    group(page, "The next 5 weeks").getByRole("link", { name: new RegExp(`9-${tag} Oil change`) }),
  ).toContainText("Due by miles, estimated");
});

test("an unsafe defect takes a trailer off the road until its repair is done", async ({ page }) => {
  const { trailer, tag } = await equipment();
  const name = `Trailer 53-${tag}`;
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await page.getByRole("button", { name: "Report defect" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Truck or trailer" }).fill(`53-${tag}`);
  await dialog.getByRole("option", { name }).click();
  await dialog.getByLabel("Problem").fill(`Cracked frame ${tag}`);
  await dialog.getByLabel(/Unsafe to drive/).check();
  await dialog.getByRole("button", { name: "Report" }).click();
  await expect(page.getByRole("status").filter({ hasText: `${name} is out of service` })).toBeVisible();
  await expect(group(page, "Out of service").getByRole("link", { name })).toBeVisible();

  const need = page.getByRole("listitem").filter({ hasText: `${name} reported unsafe to drive` });
  await need.getByRole("button", { name: "Plan repair" }).click();
  await expect(dialog.getByRole("checkbox", { name: `Cracked frame ${tag}` })).toBeChecked();
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(need).toHaveCount(0);

  await page.goto(`/maintenance/trailers/${trailer.id}`);
  await group(page, "Open work")
    .getByRole("link", { name: `Cracked frame ${tag}` })
    .click();
  await page.getByRole("button", { name: "Mark started" }).click();
  await expect(page.getByText("In progress")).toBeVisible();
  await page.getByRole("button", { name: "Mark done" }).click();
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(page.getByRole("button", { name: "Reopen" })).toBeVisible();
  const now = await meanwhile("GET", `trailers/${trailer.id}`);
  expect(now.outOfService).toBe(false);
});

test("a defect that needs no repair is closed with a reason", async ({ page }) => {
  const { truck, tag } = await equipment();
  const defect = await meanwhile("POST", "me/defects", {
    truckId: truck.id,
    category: "electrical",
    description: "Marker light out",
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/defects/${defect.id}`);
  await heading(page, `Defect on Truck 9-${tag}`);
  await page.getByRole("button", { name: "No repair needed" }).click();
  await page.getByLabel("Reason").fill("It was a loose plug");
  await page.getByRole("button", { name: "Close defect" }).click();
  await expect(page.getByText("It was a loose plug")).toBeVisible();
  await expect(page.getByRole("button", { name: "No repair needed" })).toHaveCount(0);
});

test("a job is changed, but not over what another changed", async ({ page }) => {
  const { truck } = await equipment();
  const job = await meanwhile("POST", "maintenance", {
    truckId: truck.id,
    category: "tires",
    description: "Two steers",
    vendor: "Lone Star",
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/jobs/${job.id}`);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Edit" }).click();
  await dialog.getByLabel("Shop").fill("Panhandle Tire");
  await meanwhile("PATCH", `maintenance/${job.id}`, { vendor: "Third shop" });
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Someone else changed");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByLabel("Shop")).toHaveValue("Third shop");
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await dialog.getByLabel("Notes").fill("Ask for Ana");
  await dialog.getByRole("button", { name: "Save" }).click();
  expect((await sent).postDataJSON()).toEqual({ notes: "Ask for Ana" });
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Cancel job" }).click();
  await dialog.getByLabel("Reason").fill("Sold the truck");
  await dialog.getByRole("button", { name: "Cancel job" }).click();
  await expect(page.getByText("Sold the truck")).toBeVisible();
});

test("a service plan is made, put on a truck and changed", async ({ page }) => {
  const { truck, tag } = await equipment();
  await signIn(page, await someone("fleet_manager"), "/maintenance/programs");
  await page.getByRole("link", { name: "New service plan" }).click();
  await page.getByLabel("Name").fill(`Tractors ${tag}`);
  await page.getByLabel("Service", { exact: true }).fill("Grease");
  await page.getByRole("button", { name: "Add service plan" }).click();
  await expect(page.getByRole("alert")).toContainText("Set an interval");
  await page.getByLabel("Every (miles)").fill("15000");
  await page.getByRole("button", { name: "Add service", exact: true }).click();
  const second = page.getByRole("group", { name: "Service 2" });
  await second.getByLabel("Service", { exact: true }).fill("Fan belt");
  await second.getByLabel("Every (days)").fill("180");
  await page.getByRole("button", { name: "Add service plan" }).click();
  await heading(page, `Tractors ${tag}`);

  await page.getByRole("button", { name: "Add a truck" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Truck" }).fill(`9-${tag}`);
  await dialog.getByRole("option", { name: `Truck 9-${tag}` }).click();
  await dialog.getByLabel("Odometer, miles").fill("5000");
  await dialog.getByRole("button", { name: "Add" }).click();
  await expect(page.getByRole("link", { name: `Truck 9-${tag}` })).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Remove service 2" }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Fan belt")).toHaveCount(0);
  await expect(page.getByText("Every 15,000 mi")).toBeVisible();
  await page.goto(`/maintenance/units?q=9-${tag}`);
  await expect(group(page, `Truck 9-${tag}`)).toContainText("Needs an odometer reading");
  await expect(page.locator(".holders")).toHaveCount(1);
  expect((await meanwhile("GET", `maintenance/due?unit=${truck.id}&state=ok`)).items).toHaveLength(1);
});

test("a short sheet makes room for the list of trucks", async ({ page }) => {
  const { tag } = await equipment();
  for (let i = 0; i < 5; i++) await equipment();
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await page.getByRole("button", { name: "Report defect" }).click();
  const dialog = page.getByRole("dialog");
  const options = dialog.getByRole("listbox").getByRole("option");
  await expect(options.nth(9)).toBeAttached();
  const foot = async (what: Locator) => {
    const box = await what.boundingBox();
    if (!box) throw new Error("Not shown");
    return box.y + box.height;
  };
  expect(await foot(dialog.locator(".choices"))).toBeLessThanOrEqual(await foot(dialog));

  // Closing the list doesn't move the buttons, so the click that closes it still counts.
  await dialog.getByRole("combobox", { name: "Truck or trailer" }).fill(`9-${tag}`);
  await expect(options).toHaveCount(1);
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  const before = await foot(cancel);
  await cancel.click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "Report defect" }).click();
  await dialog.getByRole("combobox", { name: "Truck or trailer" }).press("Escape");
  await expect(dialog.locator(".choices")).toHaveCount(0);
  expect(await foot(cancel)).toBeCloseTo(before, 0);
});

test("the shop's work isn't shown to who has no part in it", async ({ page }) => {
  await signIn(page, await someone("billing"), "/maintenance");
  await heading(page, "No access");
  await expect(page.getByRole("link", { name: "Maintenance" })).toHaveCount(0);
});

test("an entry on the calendar stays inside its day", async ({ page }) => {
  const { truck, tag } = await equipment({ truck: { inspectionDueOn: day(3) } });
  expect(truck.inspectionDueOn).toBe(day(3));
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  const entry = group(page, "The next 5 weeks").getByRole("link", {
    name: new RegExp(`9-${tag} Annual inspection`),
  });
  await expect(entry).toBeVisible();
  const outside = await entry.evaluate((link) => {
    const [inner, outer] = [
      link.getBoundingClientRect(),
      (link.closest("li") as Element).getBoundingClientRect(),
    ];
    return (
      inner.top < outer.top ||
      inner.bottom > outer.bottom ||
      inner.left < outer.left ||
      inner.right > outer.right
    );
  });
  expect(outside).toBe(false);
});

test("a service counted in miles isn't recorded without its reading unawares", async ({ page }) => {
  const { truck, tag } = await equipment();
  await plan(truck, tag, { everyMiles: 10_000 }, -30, 100_000);
  await signIn(page, await someone("fleet_manager"), `/maintenance/trucks/${truck.id}`);
  await group(page, "Service").getByRole("button", { name: "Schedule" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Done", { exact: true }).check();
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(dialog.getByRole("alert")).toContainText("needed to track this service by miles");
  await dialog.getByRole("button", { name: "Save without it" }).click();
  await expect(group(page, "Service")).toContainText("Not tracked: no odometer at last service");

  // The reading can still be added, and the service counts again.
  await group(page, "History")
    .getByRole("link", { name: `Oil change ${tag}` })
    .click();
  await page.getByRole("button", { name: "Edit" }).click();
  await dialog.getByLabel("Odometer, miles").fill("109500");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("109,500 mi")).toBeVisible();
  await page.goto(`/maintenance/trucks/${truck.id}`);
  await expect(group(page, "Service")).toContainText(/in 10,000 mi by (today's reading|the reading of)/);
});

test("a trailer's service is counted in miles too, from a start that can be put right", async ({ page }) => {
  const { trailer, tag } = await equipment();
  const program = await meanwhile("POST", "maintenance/programs", {
    name: `Trailers ${tag}`,
    appliesTo: "trailer",
    services: [{ name: "Grease", category: "preventive_maintenance", everyMiles: 25_000 }],
  });
  await meanwhile("POST", `maintenance/programs/${program.id}/units`, { units: [{ unitId: trailer.id }] });
  await meanwhile("POST", "maintenance", {
    trailerId: trailer.id,
    category: "tires",
    description: "Tires",
    complete: { odometer: 52_000 },
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/programs/${program.id}`);
  await page.getByRole("button", { name: "Edit starting point" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Odometer, miles").fill("50000");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await page.goto(`/maintenance/trailers/${trailer.id}`);
  await expect(group(page, "Service")).toContainText("in 23,000 mi");
});

test("a defect told in several lines is planned, and cancelling its repair opens it again", async ({
  page,
}) => {
  const { truck } = await equipment();
  await meanwhile("POST", "me/defects", {
    truckId: truck.id,
    category: "brakes",
    description: "Left brake drags\nand squeals",
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/trucks/${truck.id}`);
  await page.getByRole("button", { name: "Plan repair" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
  await group(page, "Open work")
    .getByRole("link", { name: "Left brake drags and squeals", exact: true })
    .click();
  await page.getByRole("button", { name: "Cancel job" }).click();
  await page.getByRole("dialog").getByLabel("Reason").fill("Wrong truck");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel job" }).click();
  await expect(page.getByText("Wrong truck")).toBeVisible();
});

test("work another finished meanwhile isn't recorded over", async ({ page }) => {
  const { truck } = await equipment();
  const job = await meanwhile("POST", "maintenance", {
    truckId: truck.id,
    category: "tires",
    description: "Two steers",
  });
  await signIn(page, await someone("fleet_manager"), `/maintenance/jobs/${job.id}`);
  await page.getByRole("button", { name: "Mark done" }).click();
  await meanwhile("POST", `maintenance/${job.id}/complete`, {});
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Odometer, miles").fill("54321");
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Someone else changed");
});

test("nothing is claimed of trailers that can't be read", async ({ page }) => {
  await page.route(/\/v1\/trailers\?/, (route) =>
    route.fulfill({
      status: 422,
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/problem+json",
      body: JSON.stringify({ type: "about:blank", title: "Broken", status: 422 }),
    }),
  );
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await expect(group(page, "Out of service").getByRole("alert")).toContainText("Trailers can't be shown", {
    timeout: 15_000,
  });
  await expect(page.getByText("None.")).toHaveCount(0);
  await expect(page.getByText("Some annual inspections couldn't be loaded.")).toBeVisible();
});

test("a word too long for the screen doesn't widen the page", async ({ page }) => {
  const { truck } = await equipment();
  await meanwhile("POST", "me/defects", {
    truckId: truck.id,
    category: "body",
    description: "x".repeat(700),
  });
  await signIn(page, await someone("fleet_manager"), "/maintenance");
  await expect(page.getByText("x".repeat(700)).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
