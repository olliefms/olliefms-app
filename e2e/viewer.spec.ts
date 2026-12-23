import { readFileSync } from "node:fs";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { filed, meanwhile, signIn, someone } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";
import { makeWorld, type World } from "./world.js";

let world: World;
test.beforeAll(async () => {
  world = await makeWorld(SERVER, readFileSync(TOKEN_FILE, "utf8"));
});

const sample = (name: string, type = "application/pdf") =>
  new File([readFileSync(new URL(`files/${name}`, import.meta.url))], name, { type });

/** A record with these papers, on its page. */
async function recordWith(page: Page, papers: Record<string, File[]>) {
  const documentIds = [];
  for (const [title, pages] of Object.entries(papers))
    documentIds.push((await filed({ type: "permit", title }, pages)).id);
  const record = await meanwhile("POST", "compliance/records", {
    kind: "permit",
    type: "twic",
    driverId: world.driver,
    number: `V-${crypto.randomUUID().slice(0, 8)}`,
    validFrom: "2026-01-01",
    documentIds,
  });
  await signIn(page, await someone("safety"), `/compliance/records/${record.id}`);
  await expect(page.getByRole("heading", { name: "Documents" })).toBeVisible();
}

const view = async (page: Page, title: string) => {
  await page.getByRole("button", { name: `View of ${title}` }).click();
  const viewer = page.getByRole("dialog", { name: title });
  await expect(viewer).toBeVisible();
  return viewer;
};

/** The colour in a drawn page, at a part of its width and height. */
const dot = (canvas: Locator, x: number, y: number) =>
  canvas.evaluate(
    (el: HTMLCanvasElement, [x = 0, y = 0]) => [
      ...(el.getContext("2d")?.getImageData(el.width * x, el.height * y, 1, 1).data ?? []),
    ],
    [x, y],
  );

test("a PDF opens over the page, to read, zoom and turn", async ({ page }, info) => {
  const wrong: string[] = [];
  page.on("console", (said) => /Content Security|Refused/i.test(said.text()) && wrong.push(said.text()));
  await recordWith(page, { "Load papers": [sample("three-pages.pdf")] });
  const viewer = await view(page, "Load papers");
  const first = viewer.getByRole("group", { name: "Load papers, page 1" });
  await expect(first).toContainText("Bill of lading");
  await expect(first.locator("canvas")).toBeVisible();
  const box = async (at: Locator) => (await at.boundingBox()) ?? { width: 0, height: 0, x: 0, y: 0 };
  const was = await box(first);
  expect(was.height).toBeGreaterThan(was.width);
  // The words lie over the picture of them, or selecting them would mark something else.
  const heading = await box(first.getByText("Bill of lading"));
  expect((heading.x - was.x) / was.width).toBeCloseTo(72 / 612, 1);
  expect((heading.y - was.y) / was.height).toBeCloseTo(66 / 792, 1);

  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(async () => (await box(first)).width / was.width).toBeCloseTo(1.5, 1);
  // Made bigger than the window, its left edge can still be scrolled to.
  await viewer.locator(".pages").evaluate((el) => el.scrollTo(0, 0));
  expect((await box(first)).x).toBeGreaterThanOrEqual((await box(viewer)).x);
  await viewer.getByRole("button", { name: "Zoom out" }).click();
  await viewer.getByRole("button", { name: "Rotate" }).click();
  await expect.poll(async () => (await box(first)).width > (await box(first)).height).toBe(true);
  await viewer.getByRole("button", { name: "Rotate" }).click();
  await viewer.getByRole("button", { name: "Rotate" }).click();
  await viewer.getByRole("button", { name: "Rotate" }).click();

  await viewer.getByRole("button", { name: "Zoom in" }).click();
  await viewer.getByRole("button", { name: "Zoom in" }).click();
  // Pages far down are drawn when they are reached.
  const last = viewer.getByRole("group", { name: "Load papers, page 3" });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toContainText("Proof of delivery");
  // One that was left is drawn again as soon as any of it shows, coming back from below.
  await expect(first.locator("canvas")).toHaveCount(0);
  await viewer.locator(".pages").evaluate((el) => {
    el.scrollTop = (el.querySelector<HTMLElement>(".leaf")?.offsetHeight ?? 0) - 40;
  });
  await expect(first.locator("canvas")).toBeVisible();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    viewer.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(file.suggestedFilename()).toBe("Load-papers.pdf");
  if (info.project.name === "desktop") {
    await page.keyboard.press("Escape");
    await expect(viewer).toHaveCount(0);
    await expect(page.getByRole("button", { name: "View of Load papers" })).toBeFocused();
  } else await viewer.getByRole("button", { name: "Close" }).click();
  await expect(viewer).toHaveCount(0);
  expect(wrong).toEqual([]);
});

test("photos, scans and files a browser can't show", async ({ page }) => {
  await recordWith(page, {
    Receipts: [sample("photo.jpg", "image/jpeg"), sample("photo.jpg", "image/jpeg")],
    Scan: [sample("scan.pdf")],
    Secret: [sample("locked.pdf")],
    Broken: [new File(["%PDF-1.4\n%%EOF\n"], "a.pdf", { type: "application/pdf" })],
  });
  let viewer = await view(page, "Receipts");
  const photo = viewer.getByRole("img", { name: "Receipts, page 1" });
  await expect(photo).toBeVisible();
  const size = async () => (await photo.boundingBox()) ?? { width: 0, height: 0 };
  await expect.poll(async () => (await size()).width / (await size()).height).toBeCloseTo(1.5, 1);
  await viewer.getByRole("button", { name: "Rotate" }).click();
  await expect.poll(async () => (await size()).width / (await size()).height).toBeCloseTo(0.67, 1);
  const names: string[] = [];
  page.on("download", (file) => names.push(file.suggestedFilename()));
  await viewer.getByRole("button", { name: "Download", exact: true }).click();
  await expect.poll(() => names).toEqual(["Receipts-1.jpg", "Receipts-2.jpg"]);
  const [one] = await Promise.all([
    page.waitForEvent("download"),
    viewer.getByRole("button", { name: "Download page 2" }).click(),
  ]);
  expect(one.suggestedFilename()).toBe("Receipts-2.jpg");
  await viewer.getByRole("button", { name: "Close" }).click();

  // Scanners pack pages as pictures that need a decoder, and the app's headers bar the usual one.
  viewer = await view(page, "Scan");
  const canvas = viewer.locator("canvas");
  await expect(canvas).toBeVisible();
  const [red = 0, , blue = 0] = await dot(canvas, 0.5, 0.25);
  expect(blue).toBeGreaterThan(red + 100);
  await viewer.getByRole("button", { name: "Close" }).click();

  viewer = await view(page, "Secret");
  await expect(viewer).toContainText("This PDF needs a password. Download it to open it.");
  await viewer.getByRole("button", { name: "Close" }).click();
  viewer = await view(page, "Broken");
  await expect(viewer).toContainText("This PDF can't be shown. The file may be damaged.");
});

test("a file that can't be read can be asked for again, and each is read once", async ({ page }) => {
  await recordWith(page, { Permit: [sample("photo.jpg", "image/jpeg")] });
  let asked = 0;
  let down = true;
  await page.route("**/v1/documents/*/pages/1/content", (route) => {
    if (!down && route.request().method() === "GET") asked++;
    return down ? route.fulfill({ status: 404, body: "{}" }) : route.continue();
  });
  const viewer = await view(page, "Permit");
  const again = viewer.getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  down = false;
  await again.click();
  await expect(viewer.getByRole("img", { name: "Permit" })).toBeVisible();
  await Promise.all([
    page.waitForEvent("download"),
    viewer.getByRole("button", { name: "Download", exact: true }).click(),
  ]);
  expect(asked).toBe(1);
});
