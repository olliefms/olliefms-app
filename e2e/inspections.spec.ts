import { type Browser, expect, type Page, test } from "@playwright/test";
import { equipment } from "./fleet.js";
import { button, heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

const card = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });

type Item = { key: string };
type Found = { note?: string; itemKey?: string; defectId?: string; description?: string; unsafe?: boolean };

/** A driver in a truck, who signs reports as the driver's own app would. */
async function inBrowser(browser: Browser) {
  const made = await equipment();
  const { truck, driver, tag } = made;
  const username = await someone("driver", (principalId) =>
    meanwhile("PATCH", `drivers/${driver.id}`, { principalId }),
  );
  await meanwhile("PUT", `trucks/${truck.id}/roster`, { driverIds: [driver.id] });
  const page = await browser.newPage();
  await signIn(page, username);
  await page.getByRole("heading", { level: 1 }).waitFor();
  const token = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("olliefms.tokens:")) ?? "";
    return JSON.parse(localStorage.getItem(key) ?? "{}").access_token as string;
  });
  await page.close();
  const ask = async (path: string, body?: object) => {
    const answer = await fetch(`${SERVER}/v1/me/inspections${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const said = await answer.text();
    expect(answer.ok, said).toBe(true);
    return JSON.parse(said);
  };
  const { items } = await ask("/form");
  const standard: Item[] = items.truck;
  return {
    ...made,
    standard,
    review: (id: string) => ask(`/${id}/review`, { signedName: `R. Ortega ${tag}` }),
    sign: (defects: Found[], kind = "post_trip") =>
      ask("", {
        submissionId: crypto.randomUUID(),
        kind,
        truckId: truck.id,
        inspectedAt: new Date().toISOString(),
        odometer: 412_000,
        signedName: `R. Ortega ${tag}`,
        truck: {
          items: standard.map(({ key }) => ({
            key,
            result: defects.some((defect) => defect.itemKey === key) ? "defect" : "ok",
          })),
          defects,
        },
      }),
  };
}

test("the office finds a report, certifies what it lists, and a repair that didn't hold comes back", async ({
  page,
  browser,
}) => {
  const driver = await inBrowser(browser);
  const { tag, truck, standard } = driver;
  const [first, second] = standard.map(({ key }) => key);
  await driver.sign([], "pre_trip");
  const report = await driver.sign([
    { itemKey: first, description: "Air leak at the left rear", unsafe: true },
    { itemKey: second, description: "Play in the wheel" },
  ]);

  await signIn(page, await someone("safety"), `/maintenance/trucks/${truck.id}`);
  await page.getByRole("link", { name: "Inspections", exact: true }).click();
  const rows = page.getByRole("listitem").filter({ hasText: `Truck 9-${tag}` });
  await expect(rows).toHaveCount(2);
  await expect(page.getByLabel("Truck, trailer or driver")).toHaveValue(`Truck 9-${tag}`);
  // The box keeps the keyboard and what is typed, and goes empty with the filter.
  const box = page.getByRole("combobox", { name: "Truck, trailer or driver" });
  await box.press("End");
  await box.press("Backspace");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(`Truck 9-${tag.slice(0, -1)}`);
  await box.fill(tag);
  await page.getByRole("option", { name: `Truck 9-${tag}` }).click();
  await expect(box).toBeFocused();
  await expect(rows).toHaveCount(2);
  await page.getByRole("link", { name: "Inspections", exact: true }).click();
  await expect(box).toHaveValue("");
  await page.goBack();
  await expect(box).toHaveValue(`Truck 9-${tag}`);
  await page.getByLabel("Show").selectOption("With defects");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Unsafe to drive, 2 defects");
  await expect(rows).toContainText("2 to certify");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await rows.getByRole("link").click();

  await heading(page, `Post-trip inspection, Truck 9-${tag}`);
  await expect(page.getByText(`R. Ortega ${tag}`, { exact: true })).toBeVisible();
  await expect(page.getByText("412,000 mi")).toBeVisible();
  const download = page.waitForEvent("download");
  await button(page, "Download").click();
  expect((await download).suggestedFilename()).toMatch(/^Post-trip-inspection-Truck-9-.*\.pdf$/);

  const play = page.getByRole("listitem").filter({ hasText: "Play in the wheel" });
  await play.getByRole("button", { name: "No repair needed" }).click();
  await expect(page.getByRole("dialog")).toContainText("You certify that no repair is needed.");
  await page.getByLabel("Reason").fill("Within the limit");
  await button(page, "Close defect").click();
  await expect(play).toContainText("Certified as needing no repair");
  await expect(play).toContainText("Within the limit");

  const leak = page.getByRole("listitem").filter({ hasText: "Air leak" });
  await leak.getByRole("button", { name: "Plan repair" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Done", { exact: true }).check();
  await expect(dialog).toContainText("You certify that the linked defects are repaired.");
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(leak).toContainText("Certified repaired");
  const unread = page.getByText("Waiting for a driver to review");
  await expect(unread).toBeVisible();
  await expect(page.getByText("2 defects, certified")).toBeVisible();

  await page.goto(`/maintenance/inspections?of=truck:${truck.id}&defects=waiting`);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Driver to review");
  await driver.review(report.id);
  await page.reload();
  await expect(page.getByText("No inspection reports found.")).toBeVisible();
  await page.goto(`/maintenance/inspections/${report.id}`);
  await expect(page.getByText("Reviewed")).toBeVisible();
  await expect(unread).toHaveCount(0);

  const fixed = report.units[0].defects[0].defectId;
  const again = await driver.sign([{ defectId: fixed, itemKey: first, note: "Leaking again" }]);
  await page.goto(`/maintenance/defects/${again.units[0].defects[0].defectId}`);
  await expect(page.getByText("Found again after it was closed.")).toBeVisible();
  await page.getByRole("link", { name: /^Post-trip, / }).click();
  await heading(page, `Post-trip inspection, Truck 9-${tag}`);
});

test("the checklist takes a company's own items", async ({ page }) => {
  const own = `Snow chains ${crypto.randomUUID().slice(0, 6)}`;
  await signIn(page, await someone("safety"), "/maintenance/inspections");
  await page.getByRole("link", { name: "Checklist" }).click();
  await heading(page, "Inspection checklist");
  const trucks = card(page, "Trucks");
  await button(page, "Edit").click();
  await button(page, "Add truck item").click();
  await expect(page.getByRole("dialog").getByLabel("Item", { exact: true }).last()).toBeFocused();
  await page.getByRole("dialog").getByLabel("Item", { exact: true }).last().fill(own);
  await button(page, "Save").click();
  await expect(trucks).toContainText(own);

  await button(page, "Edit").click();
  await button(page, `Remove ${own}`).click();
  await button(page, "Save").click();
  await expect(trucks).not.toContainText(own);
});
