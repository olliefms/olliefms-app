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
    expect(read("4471,200.00\n8812 300")).toEqual([
      { reference: "4471", amount: 200 },
      { reference: "8812", amount: 300 },
    ]);
    expect(remittanceLines("4471\n8812")).toEqual({
      lines: [{ reference: "4471" }, { reference: "8812" }],
      taken: 0,
      left: ["It gives no amounts, so each invoice is paid in full."],
    });
  });
  it("isn't misled by what follows the amount", () => {
    for (const line of [
      "INV-1\t1,250.00\t12/18/2026",
      "INV-1\t1,250.00\t2026-12-18",
      "INV-1\t1,250.00\tPaid",
      "INV-1  1,250.00  Dec 18, 2026",
      "INV-1  1,250.00  18-Dec-26",
      "INV-1\t1,250.00\tACH 4471",
      "INV-1\t1,250.00\t30",
      "INV-1 1,250.00 USD",
      "INV-1 1,250.00USD",
      "INV-1 USD 1,250.00",
      "12/18/2026\tINV-1\t$1250",
      '"INV-1","1,250.00","Net 30"',
    ])
      expect(remittanceLines(line), line).toEqual({
        lines: [{ reference: "INV-1", amount: 1250 }],
        taken: 0,
        left: [],
      });
  });
  it("doesn't guess", () => {
    expect(remittanceLines("INV-1 1250 30\nINV-2 80.00\nINV-3")).toEqual({
      lines: [{ reference: "INV-2", amount: 80 }],
      taken: 0,
      left: [
        "INV-1 1250 30 has several numbers, and nothing says which is its amount.",
        "INV-3 has no amount, so nothing is put against it.",
      ],
    });
    expect(remittanceLines("INV-1 1,500.00 1,250.00").left).toEqual([
      "INV-1 has more than one sum. The last, $1,250.00, was used.",
    ]);
  });
  it("leaves out headings and totals", () => {
    expect(remittanceLines("Invoice Amount\n\nTotal 1,450.00\nTotal: $9.00\n$12,450.00\n12,450.00")).toEqual({
      lines: [],
      taken: 0,
      left: [],
    });
  });
  it("takes back what the customer took back", () => {
    for (const back of ["(50.00)", "-50.00", "-$50.00", "$-50.00", "50.00-", "50.00 CR", "-50.00 CR"])
      expect(remittanceLines(`INV-1 1,000.00\nINV-2 ${back}`), back).toEqual({
        lines: [{ reference: "INV-1", amount: 1000 }],
        taken: 50,
        left: ["INV-2 takes $50.00 back. Put that much less against the invoice it is for."],
      });
    expect(remittanceLines("INV-1 1,000.00\nINV-1 (50.10)")).toEqual({
      lines: [{ reference: "INV-1", amount: 949.9 }],
      taken: 0,
      left: [],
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
  it("counts what was taken back, and an invoice named by several of its loads once", () => {
    const pay = { kind: "pay" as const, invoiceId: "a" };
    expect(
      byRemittance([{ reference: "a", amount: 1000, matches: [match("a", 1000)], suggestion: pay }], 50)
        .total,
    ).toBe(950);
    const twice = byRemittance([
      { reference: "L1", matches: [match("a", 300)], suggestion: pay },
      { reference: "L2", matches: [match("a", 300)], suggestion: pay },
    ]);
    expect(twice).toMatchObject({ total: 300, left: [], shares: { a: { amount: "300.00" } } });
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
  const tonu = { type: "tonu", amount: 200 };
  const cancelled = (reason: string, rateItems: object[]) =>
    load({ status: "cancelled", cancellation: { reason }, rateItems });
  expect(isEarned(cancelled("tonu", [tonu]))).toBe(true);
  expect(isEarned(cancelled("weather", [tonu]))).toBe(false);
  expect(isEarned(cancelled("tonu", [tonu, { type: "linehaul", amount: 9 }]))).toBe(false);
});
