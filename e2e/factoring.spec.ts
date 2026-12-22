import { expect, type Page, test } from "@playwright/test";
import { heading, meanwhile, signIn, someone } from "./people.js";

const day = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const group = (page: Page, name: string | RegExp) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name }) });
const dialog = (page: Page) => page.getByRole("dialog");
const press = (page: Page, name: string) => dialog(page).getByRole("button", { name, exact: true }).click();

async function company(more: object = {}) {
  const tag = crypto.randomUUID().slice(0, 6);
  const customer = await meanwhile("POST", "customers", {
    name: `Sells ${tag}`,
    paymentTermsDays: 30,
    ...more,
  });
  const load = (number: string, amount: number) =>
    meanwhile("POST", "loads", {
      loadNumber: `S-${number}-${tag}`,
      customerId: customer.id,
      kind: "administrative",
      rateItems: [{ type: "linehaul", amount }],
    });
  const invoice = async (number: string, amount: number) =>
    meanwhile("POST", "invoices", { loadId: (await load(number, amount)).id });
  return { tag, name: customer.name as string, id: customer.id as string, load, invoice };
}
const factorOf = (tag: string, more: object = {}) =>
  meanwhile("POST", "factors", {
    name: `Factor ${tag}`,
    remitTo: { line1: "1 Bank St", city: "Dallas", state: "TX" },
    advanceRate: 90,
    feePercent: 3,
    reservePercent: 7,
    recourseDays: 90,
    ...more,
  });

test("a pasted remittance finds its invoices, and says what it couldn't place", async ({ page }) => {
  const own = await company();
  const first = await own.invoice("R1", 100);
  await own.invoice("R2", 250.5);
  await signIn(page, await someone("billing"), "/billing/payments/new");
  await page.getByRole("button", { name: "Paste a remittance" }).click();
  await dialog(page)
    .getByLabel("What they sent")
    .fill(
      `Invoice\tAmount\n${first.invoiceNumber}\t100.00\nS-R2-${own.tag}\t$200.50\nXX-99\t10.00\nTotal\t310.50`,
    );
  await press(page, "Find the invoices");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "From" })).toHaveValue(own.name);
  await expect(page.getByLabel("Amount, $")).toHaveValue("300.50");
  await expect(
    page.getByText("The remittance comes to $310.50, and what could be read to $300.50."),
  ).toBeVisible();
  await expect(page.getByText('"XX-99 10.00" names no invoice that is still owed.')).toBeVisible();
  const line = (number: string) => page.getByRole("group", { name: new RegExp(number) });
  await expect(line("S-R1").getByLabel("Pays, $")).toHaveValue("100.00");
  await expect(line("S-R2").getByLabel("Pays, $")).toHaveValue("200.50");
  await page.getByLabel("Amount, $").fill("310.50");
  await expect(page.getByText("$10.00 is left, and stays on account.")).toBeVisible();
  await page.getByRole("button", { name: "Save the payment" }).click();
  await heading(page, `$310.50 from ${own.name}`);

  // The wrong invoice was paid, and what is on account goes back.
  await page
    .getByRole("button", { name: /^Take back from INV/ })
    .first()
    .click();
  await dialog(page).getByLabel("Why?").fill("Meant for another");
  await press(page, "Take it back");
  await expect(group(page, "What it paid")).toContainText("Left on account$110.00");
  await page.getByRole("button", { name: "Pay some back" }).click();
  await dialog(page).getByLabel("Amount, $").fill("60");
  await dialog(page).getByLabel("Check number or reference").fill("CK-9");
  // The answer is lost once it is recorded, and the same is sent again.
  await page.route("**/refunds", async (route) => {
    await route.fetch();
    await route.abort();
  });
  await press(page, "Record it");
  await expect(dialog(page).getByRole("alert")).toContainText("it is counted only once", {
    timeout: 20_000,
  });
  await expect(dialog(page).getByLabel("Amount, $")).toBeDisabled();
  await page.unrouteAll();
  await press(page, "Record it");
  await expect(group(page, "What it paid")).toContainText("Left on account$50.00");
  await expect(group(page, "What it paid")).toContainText("CK-9");
  await expect(page.getByRole("button", { name: "Void" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo the $60.00 paid back" }).click();
  await press(page, "Undo it");
  await expect(group(page, "What it paid")).toContainText("Left on account$110.00");
});

test("what was written off can be put back", async ({ page }) => {
  const own = await company();
  const invoice = await own.invoice("W", 80);
  await meanwhile("POST", `invoices/${invoice.id}/adjustments`, {
    kind: "write_off",
    reason: "damage_claim",
    amount: 30,
  });
  await signIn(page, await someone("billing"), `/billing/invoices/${invoice.id}`);
  await heading(page, "$50.00 owed");
  await page.getByRole("button", { name: "Put back the write-off of $30.00" }).click();
  await dialog(page).getByLabel("Why?").fill("They paid for it");
  await press(page, "Put it back");
  await heading(page, "$80.00 owed");
});

test("several loads go on one invoice", async ({ page }) => {
  const own = await company();
  await own.load("1", 100);
  await own.load("2", 200.25);
  await own.load("3", 50);
  await signIn(page, await someone("billing"), "/billing");
  await group(page, "Bill several loads together").getByRole("link", { name: own.name }).click();
  await heading(page, "Bill several loads together");
  await expect(page.getByText("3 loads, $350.25.")).toBeVisible();
  await page.getByRole("checkbox", { name: new RegExp(`S-3-${own.tag}`) }).uncheck();
  await expect(page.getByText("2 loads, $300.25.")).toBeVisible();
  await page.getByRole("button", { name: "Make one invoice" }).click();
  await expect(dialog(page)).toContainText("One invoice for 2 loads");
  await press(page, "Make the invoice");
  await heading(page, "$300.25 owed");
  await expect(group(page, "What it bills")).toContainText(`S-2-${own.tag}`);
});

test("a customer's statement is made and downloaded", async ({ page }) => {
  const own = await company();
  await own.invoice("ST", 100);
  await signIn(page, await someone("billing"), `/customers/${own.id}`);
  await page.getByRole("button", { name: "Make a statement" }).click();
  await press(page, "Make it");
  await expect(group(page, "Statements").getByRole("listitem")).toContainText("Not emailed");
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Download the one/ }).click();
  expect((await saved).suggestedFilename()).toMatch(/^Statement-Sells-.*\.pdf$/);
});

test("a factor is added, and a customer's invoices are sold to it", async ({ page }) => {
  const own = await company();
  await signIn(page, await someone("billing"), "/billing/factoring/factors/new");
  await page.getByLabel("Name", { exact: true }).fill(`Factor ${own.tag}`);
  await page.getByLabel("Advances, %").fill("90");
  await page.getByLabel("Its fee, %").fill("3");
  await page.getByLabel("Holds in reserve, %").fill("10");
  await expect(page.getByText("it pays you $870.00 at first, because its fee comes")).toBeVisible();
  await page.getByLabel("Holds in reserve, %").fill("7");
  await expect(page.getByText("it pays you $900.00 at first.")).toBeVisible();
  await page.getByLabel("Address", { exact: true }).fill("1 Bank St");
  await page.getByLabel("City").fill("Dallas");
  await page.getByLabel(/^State/).fill("TX");
  await page.getByRole("button", { name: "Add the factor" }).click();
  await heading(page, `Factor ${own.tag}`);
  await page.getByRole("link", { name: "Edit" }).click();
  const sent = page.waitForRequest((r) => r.method() === "PATCH");
  await page.getByLabel(/^Can charge back after/).fill("60");
  await page.getByRole("button", { name: "Save changes" }).click();
  expect((await sent).postDataJSON()).toEqual({ recourseDays: 60 });
  await expect(page.getByText("Can be charged back after 60 days")).toBeVisible();

  await page.goto(`/customers/${own.id}`);
  await page.getByRole("button", { name: "Change who is paid" }).click();
  await dialog(page).getByLabel("Its invoices are").selectOption("factored");
  await dialog(page)
    .getByLabel("Which factor")
    .selectOption({ label: `Factor ${own.tag}` });
  await press(page, "Save");
  await expect(page.getByText(`Not sent yet. ${own.name} may still pay us.`)).toBeVisible();
  await page.getByRole("button", { name: "Update the notice" }).click();
  await dialog(page).getByLabel("Sent on").fill(day(-3));
  await dialog(page).getByLabel("Accepted on").fill(day(-1));
  await dialog(page)
    .getByLabel("The signed notice, if you have it")
    .setInputFiles({
      name: "noa.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
    });
  await press(page, "Save");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText(/^Accepted /)).toBeVisible();
  await expect(group(page, "Documents").getByRole("listitem")).toHaveCount(1);
  const invoice = await own.invoice("N", 10);
  await page.goto(`/billing/invoices/${invoice.id}`);
  await expect(group(page, "Factoring")).toContainText(`To be sold toFactor ${own.tag}`);
});

test("a schedule is built, sent, partly turned down, and paid to the cent", async ({ page }) => {
  const own = await company();
  const factor = await factorOf(own.tag);
  await meanwhile("PUT", `customers/${own.id}/factoring`, { mode: "factored", factorId: factor.id });
  const [a, b, c] = [await own.invoice("A", 1000), await own.invoice("B", 500), await own.invoice("C", 70)];
  await signIn(page, await someone("billing"), "/billing/factoring");
  const offer = group(page, new RegExp(`^To sell to Factor ${own.tag}`));
  await expect(offer).toContainText("By its terms it would pay you $1,413.00.");
  await offer.getByRole("button", { name: "Start a schedule" }).click();
  await dialog(page)
    .getByRole("checkbox", { name: new RegExp(c.invoiceNumber) })
    .uncheck();
  await press(page, "Start it");
  await heading(page, "Schedule 1, $1,500.00");
  await page.getByRole("button", { name: "Put more on it" }).click();
  await press(page, "Put them on");
  await heading(page, "Schedule 1, $1,570.00");
  await page.getByRole("button", { name: `Take off ${c.invoiceNumber}` }).click();
  await press(page, "Take it off");
  await heading(page, "Schedule 1, $1,500.00");

  await page.getByRole("button", { name: "Send to the factor" }).click();
  await expect(dialog(page).getByLabel("How")).toHaveValue("portal");
  await dialog(page).getByLabel("Batch or confirmation number").fill("B-12");
  await press(page, "Record it");
  await expect(page.getByText("Waiting for the money")).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  await saved;
  await page.getByRole("button", { name: `Turned down ${b.invoiceNumber}` }).click();
  await dialog(page).getByLabel("Why?").fill("Over their limit");
  await press(page, "Record it");
  await heading(page, "Schedule 1, $1,000.00");
  await expect(group(page, "Turned down")).toContainText("Over their limit");

  await page.getByRole("button", { name: "Record what it paid" }).click();
  await expect(dialog(page)).toContainText("By its terms it pays $900.00.");
  await dialog(page).getByLabel("What reached your bank, $").fill("880");
  await press(page, "Record it");
  await expect(dialog(page).getByRole("alert")).toContainText(
    "these figures come to $900.00, and you entered $880.00",
  );
  await expect(dialog(page).getByLabel("Reserve, $")).toHaveValue("70.00");
  await dialog(page).getByLabel("Wire or other fees it took, $").fill("20");
  await press(page, "Record it");
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByText("$880.00,")).toBeVisible();

  await page.getByRole("link", { name: `Factor ${own.tag}` }).click();
  await expect(page.getByRole("heading", { name: "$70.00 held in reserve" })).toBeVisible();
  await expect(page.getByText("5% of what it bought")).toBeVisible();
  await page.getByRole("button", { name: "Enter from its report" }).click();
  await dialog(page).getByLabel("What happened").selectOption("chargeback");
  await dialog(page).getByRole("combobox", { name: "Invoice" }).fill(a.invoiceNumber);
  await dialog(page)
    .getByRole("option", { name: new RegExp(a.invoiceNumber) })
    .click();
  await dialog(page).getByLabel("Amount, $").fill("930");
  await press(page, "Enter it");
  const ledger = group(page, "What moved");
  await expect(ledger).toContainText(`Charged back, ${a.invoiceNumber}$930.00`);
  await page.getByRole("button", { name: "Undo the entry of $930.00, charged back" }).click();
  await press(page, "Undo it");
  await expect(ledger).toContainText("Charged back, undone");
  await expect(ledger).toContainText("Undone since");
  await page.goto(`/billing/invoices/${a.id}`);
  await page.getByRole("button", { name: `Give it back to Factor ${own.tag}` }).click();
  await press(page, "Give it back");
  await expect(group(page, "Factoring")).toContainText("Bought by");
});

test("an invoice can be kept from a factor, or sold to one", async ({ page }) => {
  const own = await company();
  await factorOf(own.tag);
  const invoice = await own.invoice("K", 40);
  await signIn(page, await someone("billing"), `/billing/invoices/${invoice.id}`);
  await page.getByRole("button", { name: "Sell it to a factor" }).click();
  await dialog(page)
    .getByLabel("To")
    .selectOption({ label: `Factor ${own.tag}` });
  await press(page, "Sell it");
  await expect(group(page, "Factoring")).toContainText("Not on one yet");
  // Money for it comes in at the factor, not at us.
  await page.getByRole("link", { name: "Record payment" }).click();
  await expect(page.getByRole("combobox", { name: "How" })).toHaveValue("paid_to_factor");
  await page.goBack();
  await page.getByRole("button", { name: "Don't sell it" }).click();
  await press(page, "Collect it ourselves");
  await expect(group(page, "Factoring")).toContainText("Its customer pays you.");
});

test("a dispatcher sees no factoring", async ({ page }) => {
  await signIn(page, await someone("dispatcher"), "/billing");
  await heading(page, "Billing");
  await expect(page.getByRole("link", { name: "Factoring" })).toHaveCount(0);
  await page.goto("/billing/factoring");
  await heading(page, "There's nothing at this address");
});
