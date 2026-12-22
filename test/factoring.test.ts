import { describe, expect, it } from "vitest";
import { isEarned } from "../src/billing/BillSeveral.js";
import type { Invoice } from "../src/billing/model.js";
import { byRemittance, remittanceLines } from "../src/billing/remittance.js";
import { factorDraft, factorPatch } from "../src/factoring/FactorForm.js";
import {
  expected,
  type Factor,
  figuresOf,
  figuresSent,
  type Schedule,
  toOffer,
} from "../src/factoring/model.js";
import type { Load } from "../src/loads/model.js";

describe("a pasted remittance", () => {
  const read = (text: string) => remittanceLines(text).lines;
  it("is read from an email, a spreadsheet and a CSV", () => {
    expect(read("INV-2026-14  1,250.00\nINV-2026-17 $980.5")).toEqual([
      { reference: "INV-2026-14", amount: 1250 },
      { reference: "INV-2026-17", amount: 980.5 },
    ]);
    expect(read("L-9\t12/18/2026\t\t2,000.00")).toEqual([{ reference: "L-9", amount: 2000 }]);
    expect(read('Invoice,Amount\nINV-1,200.00\n"INV-2","1,200.00"')).toEqual([
      { reference: "INV-1", amount: 200 },
      { reference: "INV-2", amount: 1200 },
    ]);
  });
  it("takes a number alone for a reference", () => {
    expect(read("4471\n447,200.00\n8812 300")).toEqual([
      { reference: "4471" },
      { reference: "447", amount: 200 },
      { reference: "8812", amount: 300 },
    ]);
  });
  it("leaves out headings and totals, and says what was taken back", () => {
    expect(
      remittanceLines("Paid 3\n\nTotal 1,450.00\nTotal: $9.00\nCheck\nINV-3 (50.00)\nINV-4 -20.00"),
    ).toEqual({
      lines: [],
      left: ["INV-3 takes $50.00 back.", "INV-4 takes $20.00 back."],
    });
  });

  const match = (invoiceId: string, balance: number, customerId = "c1") => ({
    invoiceId,
    invoiceNumber: `N-${invoiceId}`,
    customerId,
    customerName: customerId,
    balance,
    matchedOn: "invoiceNumber" as const,
  });
  it("pays each invoice no more than it owes, and says what is left", () => {
    const found = byRemittance([
      {
        reference: "a",
        amount: 60.1,
        matches: [match("a", 100)],
        suggestion: { kind: "short_pay", invoiceId: "a" },
      },
      {
        reference: "a2",
        amount: 60.2,
        matches: [match("a", 100)],
        suggestion: { kind: "short_pay", invoiceId: "a" },
      },
      { reference: "b", matches: [match("b", 30)], suggestion: { kind: "pay", invoiceId: "b" } },
      { reference: "x", amount: 5, matches: [], suggestion: { kind: "none" } },
      {
        reference: "y",
        amount: 5,
        matches: [match("a", 100), match("b", 30)],
        suggestion: { kind: "ambiguous" },
      },
    ]);
    expect(found.shares).toMatchObject({ a: { amount: "100.00" }, b: { amount: "30.00" } });
    expect(found.total).toBe(160.3);
    expect(found.left).toEqual([
      "x, $5.00, names no invoice that is still owed.",
      "y, $5.00, could be N-a or N-b.",
      "N-a is paid $20.30 more than it owes, which stays on account.",
    ]);
    expect([...found.customers]).toEqual([["c1", "c1"]]);
  });
});

describe("factoring", () => {
  it("works out what a factor pays, with its fee from the advance or beside it", () => {
    expect(expected({ advanceRate: 90, feePercent: 3, reservePercent: 7 }, [1000, 33.33])).toBe(930);
    expect(expected({ advanceRate: 90, feePercent: 3, reservePercent: 10 }, [1000])).toBe(870);
  });
  it("offers the invoices no schedule has, and those a factor turned down", () => {
    const invoice = (id: string, more: object = {}) =>
      ({ id, factorId: "f", status: "issued", ...more }) as Invoice;
    const schedules = [
      {
        invoices: [
          { invoiceId: "a", rejected: null },
          { invoiceId: "b", rejected: { reason: "" } },
        ],
      },
    ] as unknown as Schedule[];
    const offer = toOffer(
      [
        invoice("a"),
        invoice("b"),
        invoice("c"),
        invoice("d", { factorId: null }),
        invoice("e", { status: "paid" }),
      ],
      schedules,
    );
    expect(offer.get("f")?.map(({ id }) => id)).toEqual(["b", "c"]);
  });
  it("sends only the figures that were typed", () => {
    expect(
      figuresSent([
        { invoiceId: "a", advance: "", fee: "", reserve: "" },
        { invoiceId: "b", advance: "90", fee: "0", reserve: "" },
      ]),
    ).toEqual([{ invoiceId: "b", advance: 90, fee: 0 }]);
    expect(figuresOf([{ invoiceId: "a", advance: 9, fee: 0.3, reserve: 1 }, null])).toEqual([
      { invoiceId: "a", advance: "9.00", fee: "0.30", reserve: "1.00" },
    ]);
    expect(figuresOf(undefined)).toEqual([]);
  });
  it("changes only what was changed on a factor, and its address whole", () => {
    const factor = {
      name: "F",
      remitTo: {
        name: null,
        line1: "1 A St",
        line2: null,
        city: "X",
        state: "TX",
        postalCode: null,
        country: "US",
      },
      email: "a@b.co",
      phone: null,
      portalUrl: null,
      module: null,
      sends: "factor_sends",
      advanceRate: 90,
      feePercent: 3,
      reservePercent: 7,
      recourseDays: 90,
      isDefault: true,
      notes: null,
    } as unknown as Factor;
    const was = factorDraft(factor);
    expect(factorPatch(was, was)).toEqual({});
    expect(factorPatch({ ...was, recourseDays: "", isDefault: "", email: "" }, was)).toEqual({
      recourseDays: null,
      isDefault: false,
      email: null,
    });
    expect(factorPatch({ ...was, city: "Y" }, was).remitTo).toMatchObject({ line1: "1 A St", city: "Y" });
  });
});

it("a load is billed once it is delivered, or cancelled for a fee", () => {
  const load = (more: object) =>
    ({ kind: "freight", status: "open", rateItems: [], ...more }) as unknown as Load;
  expect(isEarned(load({}))).toBe(false);
  expect(isEarned(load({ deliveredAt: "2026-12-20T00:00:00Z" }))).toBe(true);
  expect(isEarned(load({ kind: "administrative" }))).toBe(true);
  expect(isEarned(load({ status: "cancelled", deliveredAt: "2026-12-20T00:00:00Z" }))).toBe(false);
  expect(isEarned(load({ status: "cancelled", rateItems: [{ type: "tonu", amount: 200 }] }))).toBe(true);
});
