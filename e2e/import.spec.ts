import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";
import { SERVER } from "./setup.js";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const sheet = (page: Page) => page.getByRole("dialog");
const send = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true }).click();
const said = (page: Page, words: string | RegExp) =>
  expect(page.getByRole("status").filter({ hasText: words }).first()).toBeVisible();

test("an export is sent with a key made here, tried, and deleted", async ({ page }) => {
  // A company has one export, so only one of the two runs can send it.
  test.skip(test.info().project.name === "phone", "one export");
  // The company has records of its own, so the trial run has something to refuse.
  await meanwhile("POST", "customers", { name: `Halvorsen ${crypto.randomUUID()}` });
  await signIn(page, await someone("owner"), "/settings");
  await page.getByRole("link", { name: "Import from v2" }).click();
  await heading(page, "Import from OllieFMS v2");
  await page.getByRole("button", { name: "Create key" }).click();
  await send(page, "Create");
  const clientId = await sheet(page).getByLabel("OLLIEFMS_CLIENT_ID").inputValue();
  const clientSecret = await sheet(page).getByLabel("OLLIEFMS_CLIENT_SECRET").inputValue();
  await send(page, "Done");

  // What `olliefms-v2-export send` does, with the server's own sample of an export.
  const server = resolve(process.env.SERVER_DIR ?? "../olliefms-server");
  const tool = await import(pathToFileURL(`${server}/packages/v2-export/src/send.ts`).href);
  await tool.serverAt(SERVER, { clientId, clientSecret }).send(`${server}/test/fixtures/v2-export`);
  await expect(page.getByText(/^All, /)).toBeVisible({ timeout: 20_000 });
  // Other tests make keys with the same access.
  const key = page.getByRole("listitem").filter({ has: page.locator(`a[href$="${clientId}"]`) });

  await page.getByRole("button", { name: "Start trial run" }).click();
  await sheet(page).getByLabel("Driver pay v2 never marked as paid").selectOption("from");
  await sheet(page).getByLabel("First day still owed").fill("2026-12-13");
  await send(page, "Start");
  await heading(page, /^Trial run, /);
  // The books are open once the accounting tests have run, and the server looks at that first.
  await expect(
    page.getByText(/^Nothing was changed\. This company(?: already has records|'s books are open)/),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: "Import", exact: true })).toHaveCount(0);

  const run = page.url().split("/").pop();
  await page.getByRole("link", { name: "Import from OllieFMS v2" }).click();
  await expect(page.getByRole("row").filter({ has: page.locator(`a[href$="${run}"]`) })).toHaveAccessibleName(
    /^Trial run, .*Failed.*Still owed from Sun, Dec 13/,
  );
  await page.getByRole("button", { name: "Delete export" }).click();
  await send(page, "Delete");
  await said(page, "Export deleted.");
  await expect(page.getByText("Nothing yet.")).toBeVisible();
  await key.getByRole("button", { name: "Remove Move from v2" }).click();
  await send(page, "Remove");
  await said(page, "Move from v2 removed.");
  await expect(key).toHaveCount(0);
});

// Only an empty company can be imported into, and the tests share one that isn't. These are the
// server's own answers to a trial run of its sample.
const SAMPLE = JSON.parse(readFileSync("e2e/v2-trial.json", "utf8"));

const REPORT = `${SERVER}/v1/imports/v2/runs/*/report`;

async function standIn(page: Page, first = SAMPLE.run) {
  const asked: { trials: unknown[]; imports: string[] } = { trials: [], imports: [] };
  const upload = {
    exportedAt: "2026-12-23T08:46:00.000Z",
    startedAt: "2026-12-24T00:10:00.000Z",
    deletedAfter: "2027-01-23T00:10:00.000Z",
    parts: { total: 18, received: 18 },
    bytes: { total: 51_000, received: 51_000 },
    complete: true,
    missing: [],
  };
  let runs = [first];
  const began = (more: object) => {
    const run = {
      ...SAMPLE.run,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      status: "running",
      summary: null,
      ...more,
    };
    runs = [run, ...runs];
    return run;
  };
  await page.route(`${SERVER}/v1/imports/v2/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname.replace("/v1/imports/v2/", "").split("/");
    const headers = { "access-control-allow-origin": "http://localhost:4173" };
    if (path[0] === "trials" && path.length === 1) {
      asked.trials.push(request.postDataJSON());
      return route.fulfill({ status: 202, headers, json: began({ options: request.postDataJSON() }) });
    }
    if (path[0] === "trials") {
      asked.imports.push(path[1] ?? "");
      const { options } = runs.find(({ id }) => id === path[1]);
      return route.fulfill({
        status: 202,
        headers,
        json: began({ kind: "import", trialId: path[1], options }),
      });
    }
    if (path[2] === "report") return route.fulfill({ headers, json: SAMPLE.report });
    const run = runs.find(({ id }) => id === path[1]);
    await route.fulfill({ headers, json: run });
    // The next time it is asked for, it is through.
    if (run.status === "running")
      runs = runs.map((one) =>
        one === run ? { ...run, status: "succeeded", summary: SAMPLE.run.summary } : one,
      );
  });
  await page.route(`${SERVER}/v1/imports/v2`, (route) =>
    route.request().method() === "OPTIONS"
      ? route.fallback()
      : route.fulfill({
          headers: { "access-control-allow-origin": "http://localhost:4173" },
          json: {
            imported: runs.some(({ kind, status }) => kind === "import" && status === "succeeded"),
            maxPartBytes: 25_000_000,
            upload,
            runs,
          },
        }),
  );
  return asked;
}

test("a trial run's report is read, another one is made with choices, and imported", async ({ page }) => {
  const asked = await standIn(page);
  await signIn(page, await someone("owner"), "/settings/import");
  await page.getByRole("link", { name: /^Trial run, / }).click();
  await expect(page.getByText(/First choose which driver pay is still owed/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
  await expect(page.getByRole("row", { name: "Invoiced to customers $2,610.75 $2,610.75" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Driver pay never marked as paid: 3, $54,447.74" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Check these" })).toContainText("Similar customers: 1");
  const file = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report" }).click();
  expect((await file).suggestedFilename()).toMatch(/^v2-trial-.*\.txt$/);

  await page.getByRole("button", { name: "New trial run" }).click();
  await sheet(page).getByLabel("Driver pay v2 never marked as paid").selectOption("from");
  await sheet(page).getByLabel("First day still owed").fill("2026-12-01");
  await sheet(page)
    .getByLabel(/^Payment terms/)
    .fill("30");
  await sheet(page).getByRole("button", { name: "Add customer" }).click();
  await sheet(page).getByLabel("Name in v2").fill("ACME Brokerage Inc");
  await sheet(page).getByLabel("Name to use").fill("Acme Brokerage, Inc.");
  await send(page, "Start");
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeEnabled({ timeout: 20_000 });
  expect(asked.trials).toEqual([
    {
      payFrom: "2026-12-01",
      termsDays: 30,
      customerMap: [{ from: "ACME Brokerage Inc", to: "Acme Brokerage, Inc." }],
      replace: false,
      discardChanges: false,
    },
  ]);
  const choices = page.getByRole("region", { name: "Choices" });
  await expect(choices).toContainText("30 days");
  await expect(choices).toContainText("ACME Brokerage Inc: now Acme Brokerage, Inc.");
  await expect(page.getByText("Still owed here: 1, $54,024.58. The rest counts as paid.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Rosa Diaz trip .* \$348\.06 Paid$/ })).toBeVisible();
  const tried = page.url().split("/").pop();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(sheet(page)).toContainText("This can't be undone.");
  await send(page, "Import");
  await heading(page, /^Import, /);
  expect(asked.imports).toEqual([tried]);
  await expect(page.getByRole("heading", { name: "Next steps" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText("for 4 people without an account")).toBeVisible();

  // Once more, it replaces the import.
  await page.getByRole("button", { name: "New trial run" }).click();
  await expect(sheet(page).getByLabel("Replace the earlier import")).toBeChecked();
  await expect(sheet(page).getByLabel("Name to use")).toHaveValue("Acme Brokerage, Inc.");
  await sheet(page).getByLabel("Discard changes made since").check();
  await send(page, "Start");
  await expect.poll(() => asked.trials.length).toBe(2);
  expect(asked.trials[1]).toMatchObject({
    payFrom: "2026-12-01",
    termsDays: 30,
    replace: true,
    discardChanges: true,
  });
  await expect(choices).toContainText("Replaced, with every change made since");
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeEnabled({ timeout: 20_000 });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(sheet(page)).toContainText("including changes made after this trial run");
});

test("nothing is imported while its report can't be read", async ({ page }) => {
  await standIn(page, { ...SAMPLE.run, options: { ...SAMPLE.run.options, payFrom: "none" } });
  await page.route(REPORT, (route) =>
    route.request().method() === "OPTIONS" ? route.fallback() : route.abort(),
  );
  await signIn(page, await someone("owner"), `/settings/import/${SAMPLE.run.id}`);
  await expect(page.getByRole("row", { name: "Invoiced to customers $2,610.75 $2,610.75" })).toBeVisible();
  await expect(page.getByText("Nothing was saved. This is what an import would do.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeDisabled();
  await page.unroute(REPORT);
  await page.reload();
  await expect(page.getByRole("button", { name: "Import", exact: true })).toBeEnabled();
});

test("somebody who isn't an owner can't import", async ({ page }) => {
  await signIn(page, await someone("fleet_manager"), "/settings");
  await heading(page, "Users");
  await expect(page.getByRole("link", { name: "Import from v2" })).toHaveCount(0);
});
