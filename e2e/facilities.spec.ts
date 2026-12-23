import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});
const driving = () =>
  someone("driver", (principalId) => meanwhile("PATCH", `drivers/${world.driver}`, { principalId }));
const memphis = async (): Promise<string> =>
  (await meanwhile("GET", `trips/${world.trips.late}`)).stops.at(-1).facility.id;
const lastStop = (page: Page) =>
  page.getByRole("region", { name: "Stops" }).locator("li.step").filter({ hasText: "Memphis" }).last();
const openStop = async (page: Page) => {
  const stop = lastStop(page);
  // A driver's next stop is open already.
  await expect(stop).toBeVisible();
  const title = stop.locator(".stop-title");
  if ((await title.getAttribute("aria-expanded")) === "false") await title.click();
  return stop;
};

test("a driver leaves tips at a stop, and the office looks after them", async ({ page, browser }, info) => {
  const facility = await memphis();
  await signIn(page, await driving(), `/trips/${world.trips.late}`);
  let stop = await openStop(page);
  // Icons go by the device, not by who is signed in.
  const paper = (await stop.getByRole("button", { name: "Add document" }).boundingBox())?.width ?? 0;
  if (info.project.name === "phone") expect(paper).toBeGreaterThan(80);
  else expect(paper).toBeLessThan(50);
  await stop.getByRole("button", { name: "Add tip" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("About").selectOption("Overnight parking");
  await sheet.getByLabel("Answer").selectOption("Ask first");
  await sheet.getByLabel("Details").fill(`Ask at the guard shack ${info.project.name}`);
  await sheet.getByLabel("Photos").setInputFiles({
    name: "gate.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tip saved." })).toBeVisible();
  const tip = stop.locator(".tips li").filter({ hasText: "Overnight parking: Ask first" });
  await expect(tip).toContainText("Ask at the guard shack");
  await expect(tip.getByRole("button", { name: /Photo/ })).toBeVisible();
  // Its own, for a day.
  await tip.getByRole("button", { name: "Edit" }).click();
  await sheet.getByLabel("Details").fill("Ask at the blue shack");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(tip).toContainText("Ask at the blue shack");

  // One the office left can only be confirmed or doubted.
  await meanwhile("POST", "facility-tips", {
    facilityId: facility,
    topic: "hazard",
    text: `Low wire over gate B ${info.project.name}`,
  });
  await page.reload();
  // Shown even while the stop is closed.
  stop = await openStop(page);
  await stop.locator(".stop-title").click();
  await expect(stop).toContainText("Hazard: Low wire over gate B");
  await openStop(page);
  const hazard = stop.locator(".tips li").filter({ hasText: `Low wire over gate B ${info.project.name}` });
  await expect(hazard.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await hazard.getByRole("button", { name: "Out of date" }).click();
  await sheet.getByLabel(/What changed/).fill("Wire was moved");
  await sheet.getByRole("button", { name: "Report" }).click();
  await expect(hazard).toContainText("Disputed: reported out of date");
  // What was said to the office stays there.
  await expect(hazard).not.toContainText("Wire was moved");
  await hazard.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Tip confirmed." })).toBeVisible();
  await hazard.getByRole("button", { name: "Out of date" }).click();
  await sheet.getByLabel(/What changed/).fill("Wire was moved");
  await sheet.getByRole("button", { name: "Report" }).click();
  await expect(hazard).toContainText("Disputed");
  // The same answer again confirms the tip that is there, which isn't theirs to add a photo to.
  await meanwhile("POST", "facility-tips", { facilityId: facility, topic: "scale", answer: "yes" });
  await stop.getByRole("button", { name: "Add tip" }).click();
  await sheet.getByLabel("About").selectOption("Scale");
  await sheet.getByLabel("Answer").selectOption("Yes");
  await sheet.getByRole("button", { name: "Add", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Already there, so it was confirmed." }),
  ).toBeVisible();
  // A driver has no list of facilities.
  await expect(page.getByRole("link", { name: "Facilities" })).toHaveCount(0);

  const office = await browser.newPage();
  await signIn(office, await someone("dispatcher"), "/facilities");
  const review = office
    .getByRole("region", { name: /Tips to review/ })
    .or(office.locator("section").filter({ has: office.getByRole("heading", { name: /Tips to review/ }) }));
  const row = review
    .first()
    .locator(".tips li")
    .filter({ hasText: `Low wire over gate B ${info.project.name}` });
  await expect(row).toContainText(/Reported by .+: “Wire was moved” \(office only\)/);
  await row.getByRole("button", { name: "Hide" }).click();
  await office.getByLabel("Reason").fill("Fixed");
  await button(office, "Hide", true).click();
  await expect(row).toHaveCount(0);
  await office.goto(`/facilities/${facility}`);
  await expect(office.locator(".tips li").filter({ hasText: "Ask at the blue shack" })).toBeVisible();
  await office.getByText("Hidden tips").click();
  const hidden = office.locator("details .tips li").filter({ hasText: info.project.name });
  await expect(hidden.first()).toContainText("Hidden: Fixed");
  await office.close();
});

test("a facility is added, and what drivers see of it reaches the stop", async ({ page }) => {
  await signIn(page, await someone("owner"), "/facilities");
  await heading(page, "Facilities");
  await page.getByRole("link", { name: "New facility" }).click();
  const name = `Cold Store ${crypto.randomUUID().slice(0, 6)}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Address", { exact: true }).fill("9 Ice Way");
  await page.getByLabel("City").fill("Tulsa");
  await page.getByLabel(/State or province/).fill("OK");
  await page.getByLabel(/Driver instructions/).fill("Check in at window 2");
  await page.getByRole("button", { name: "Add hours" }).click();
  await page.getByLabel("Opens").fill("22:00");
  await page.getByLabel(/^Closes/).fill("06:00");
  await expect(page.getByText("Closes (next day)")).toBeVisible();
  await page.getByRole("button", { name: "Add holiday or exception" }).click();
  await page.getByLabel("Date", { exact: true }).fill("2099-12-25");
  await page.getByLabel(/^Note/).fill("Christmas");
  await page.getByRole("button", { name: "Add contact" }).click();
  const contact = page.getByRole("group", { name: "Contact 1" });
  await contact.getByLabel("Name", { exact: true }).fill("Night desk");
  await contact.getByLabel("Drivers see name, role and phone").check();
  // A contact for drivers needs a number to call.
  await expect(contact.getByLabel("Phone", { exact: true })).toHaveAttribute("required", "");
  await contact.getByLabel("Phone", { exact: true }).fill("555-0133");
  await page.getByLabel(/^Latitude/).fill("36.1");
  await page.getByLabel(/^Longitude/).fill("-95.9");
  await page.getByRole("button", { name: "Add facility" }).click();
  await heading(page, name);
  await expect(page.locator("main")).toContainText("Mon to Fri 10:00 pm to 6:00 am");
  await expect(page.locator("main")).toContainText("closed (Christmas)");
  await expect(page.locator("main")).toContainText("Night desk · Drivers see");

  await page.getByRole("link", { name: "Edit" }).click();
  // Coordinates set by hand stay with a corrected address.
  await page.getByLabel("Address", { exact: true }).fill("9 Ice Road");
  await expect(page.getByText(/The coordinates below stay as entered/)).toBeVisible();
  await page.getByLabel("Appointments").selectOption("Required");
  await page.getByRole("button", { name: "Save changes" }).click();
  await heading(page, name);
  await expect(page.locator("main")).toContainText("Appointment required");
  const id = new URL(page.url()).pathname.split("/").pop();
  expect(await meanwhile("GET", `facilities/${id}`)).toMatchObject({
    address: { line1: "9 Ice Road" },
    lat: 36.1,
    lng: -95.9,
  });
  // What wasn't touched is as it was.
  await expect(page.locator("main")).toContainText("Night desk · Drivers see");
  await expect(page.locator("main")).toContainText("Mon to Fri 10:00 pm to 6:00 am");

  await page.getByRole("button", { name: "Archive" }).click();
  await button(page, "Archive", true).click();
  await expect(page.getByText("Archived: not offered for new stops.")).toBeVisible();
  await page.getByRole("button", { name: "Delete" }).click();
  await button(page, "Delete", true).click();
  await heading(page, "Facilities");
});

test("an edit isn't written over somebody else's", async ({ page }) => {
  const made = await meanwhile("POST", "facilities", {
    name: `Yard ${crypto.randomUUID().slice(0, 6)}`,
    address: { line1: "1 Yard Rd", city: "Tulsa", state: "OK" },
    lat: 36.1,
    lng: -95.9,
  });
  await signIn(page, await someone("dispatcher"), `/facilities/${made.id}/edit`);
  await page.getByLabel(/Driver instructions/).fill("Mine");
  await meanwhile("PATCH", `facilities/${made.id}`, { driverInstructions: "Theirs" });
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert")).toContainText("Someone else changed this facility");
});

test("a stop leads the office to its facility", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), `/trips/${world.trips.late}`);
  const stop = await openStop(page);
  await stop.getByRole("link", { name: /Northgate Memphis/ }).click();
  await heading(page, /Northgate Memphis/);
});

test("a facility's yard shows from the air, and says when no photo can be had", async ({ page, context }) => {
  test.setTimeout(120_000);
  const asked: string[] = [];
  let photos: "there" | "slow" | "far" | "missing" | "lost" = "there";
  let release = () => {};
  let released = Promise.resolve();
  const hold = () => {
    photos = "slow";
    released = new Promise((done) => {
      release = done;
    });
  };
  await context.route("https://tiles.openfreemap.org/**", (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: route.request().url().endsWith("/planet")
        ? { tilejson: "3.0.0", tiles: ["https://tiles.openfreemap.org/none/{z}/{x}/{y}.pbf"] }
        : {
            version: 8,
            sources: {
              land: {
                type: "geojson",
                data: { type: "FeatureCollection", features: [] },
                attribution: "Street map's credit",
              },
            },
            layers: [{ id: "land", type: "line", source: "land" }],
          },
    }),
  );
  // Outside, as the map's host is, and past the page's security policy all the same.
  await context.route(/nationalmap\.gov/, async (route) => {
    const near = route.request().url().includes("USGSNAIPImagery");
    asked.push(route.request().url());
    if (near && photos === "slow") await released;
    if (near && photos === "far")
      return route.fulfill({ status: 502, headers: { "access-control-allow-origin": "*" } });
    if (photos === "missing")
      return route.fulfill({ status: 404, headers: { "access-control-allow-origin": "*" } });
    return photos !== "lost"
      ? route.fulfill({
          headers: { "access-control-allow-origin": "*" },
          contentType: "image/png",
          body: Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
            "base64",
          ),
        })
      : route.abort();
  });
  await signIn(page, await someone("dispatcher"), `/facilities/${await memphis()}`);
  const map = page.getByRole("region", { name: /^Map of/ });
  const air = map.getByRole("button", { name: "Aerial photos" });
  await expect(air).toHaveAttribute("aria-pressed", "false");
  await expect(map.locator(".place")).toBeVisible();
  expect(asked).toEqual([]);

  await air.click();
  await expect(air).toHaveAttribute("aria-pressed", "true");
  await expect(map).toContainText("U.S. Geological Survey");
  // Close enough for the sharper photos, which start at the zoom that shows a yard.
  await expect.poll(() => asked.some((url) => url.includes("USGSNAIPImagery"))).toBe(true);
  await expect(map.getByRole("status")).toBeEmpty();

  // Clear of the pointer, it still looks pressed.
  await page.mouse.move(0, 0);
  const accent = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.background = "var(--accent)";
    const said = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return said;
  });
  await expect(air).toHaveCSS("background-color", accent);

  // The Survey can take half a minute over the sharper photos, and may never send them.
  hold();
  await page.reload();
  await expect(map.getByRole("status")).toHaveText("Loading photos…");
  release();
  await expect(map.getByRole("status")).toBeEmpty();
  photos = "far";
  await page.reload();
  await expect(map.getByRole("status")).toHaveText("Some photos didn't load.");
  // Moving the map doesn't ask again for what is still in view, so the word stays.
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  await page.setViewportSize({ ...size, width: size.width - 30 });
  await page.waitForTimeout(1500);
  await expect(map.getByRole("status")).toHaveText("Some photos didn't load.");
  // After a pause it does ask again, and shows the blurred photo until the sharp one is there.
  hold();
  const broken: string[] = [];
  page.on("pageerror", (error) => broken.push(error.message));
  await expect(map.getByRole("status")).toHaveText("Loading photos…", { timeout: 45_000 });
  await page.setViewportSize(size);
  await page.waitForTimeout(500);
  release();
  await expect(map.getByRole("status")).toBeEmpty();
  expect(broken).toEqual([]);
  // A theme change reads the background again, and what came before doesn't count.
  await page.route("**/aerial.json", (route) => route.abort());
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(map.getByRole("status")).toHaveText("Aerial photos unavailable here.");
  await page.waitForTimeout(1500);
  await expect(map.getByRole("status")).toHaveText("Aerial photos unavailable here.");
  await page.unroute("**/aerial.json");
  await page.emulateMedia({ colorScheme: "light" });

  for (const now of ["missing", "lost"] as const) {
    photos = now;
    await page.reload();
    await expect(air).toHaveAttribute("aria-pressed", "true");
    await expect(map.getByRole("status")).toHaveText("Aerial photos unavailable here.");
  }
  await air.click();
  await expect(map.getByRole("status")).toBeEmpty();
  await expect(map).toContainText("Street map's credit");
  await expect(map).not.toContainText("U.S. Geological Survey");

  // On and off faster than either background can be read: the last press counts.
  photos = "there";
  for (let i = 0; i < 3; i++) await air.click();
  await expect(air).toHaveAttribute("aria-pressed", "true");
  await expect(map).toContainText("U.S. Geological Survey");
  await expect(map.getByRole("status")).toBeEmpty();
  // The live map keeps a choice of its own.
  await page.goto("/map");
  const live = page.getByRole("region", { name: "Map of trucks" });
  await expect(live.getByRole("button", { name: "Aerial photos" })).toHaveAttribute("aria-pressed", "false");
  await live.getByRole("button", { name: "Aerial photos" }).click();
  await expect(live).toContainText("U.S. Geological Survey");
  asked.length = 0;
  // It goes no closer than the photos do, and the street map does.
  const closer = live.getByRole("button", { name: "Zoom in" });
  await expect(async () => {
    await closer.evaluate((button: HTMLButtonElement) => button.click());
    await expect(closer).toBeDisabled({ timeout: 200 });
  }).toPass();
  await expect.poll(() => asked.some((url) => url.includes("USGSNAIPImagery"))).toBe(true);
  await live.getByRole("button", { name: "Aerial photos" }).click();
  await expect(closer).toBeEnabled();
  await live.getByRole("button", { name: "Aerial photos" }).click();
  await expect(closer).toBeDisabled();
  await expect(live.locator("button.pin").first()).toBeAttached();
});
