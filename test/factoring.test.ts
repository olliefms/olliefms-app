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
  /** Reads it as if these invoices were owed. */
  const place = (text: string, owed: Record<string, number> = { "INV-1": 5000, "INV-2": 5000 }) => {
    const plain = (name: string) => name.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const { lines, total, left } = remittanceLines(text);
    const items = [...new Set(lines.flatMap(({ references }) => references))].map((reference) => {
      const matches = Object.entries(owed)
        .filter(([number]) => plain(number) === plain(reference))
        .map(([number, balance]) => ({
          invoiceId: number,
          invoiceNumber: number,
          customerId: "c1",
          customerName: "Foods",
          balance,
          matchedOn: "invoiceNumber" as const,
        }));
      const [only] = matches;
      const suggestion = only
        ? { kind: "pay" as const, invoiceId: only.invoiceId, amount: only.balance }
        : { kind: "none" as const };
      return { reference, matches, suggestion };
    });
    const found = byRemittance(lines, items, total);
    return {
      shares: Object.fromEntries(Object.entries(found.shares).map(([id, { amount }]) => [id, amount])),
      total: found.total,
      left: [...found.left, ...left],
    };
  };
  const pays = (shares: Record<string, string>, total: number) => ({ shares, total, left: [] });

  it("is read from an email, a spreadsheet and a CSV", () => {
    for (const text of [
      "INV-1  1,250.00\nINV-2 $980.5",
      "Invoice\tDate\tAmount\nINV-1\t12/18/2026\t1,250.00\nINV-2\t\t980.50",
      'Invoice,Amount\nINV-1,1250.00\n"INV-2","980.50"',
      "INV-1 - $1,250.00\nINV-2 \u2013 $980.50",
      "Invoice INV-1 paid $1,250.00\nInv 2: $980.50\nTotal $2,230.50",
    ])
      expect(place(text), text).toEqual(pays({ "INV-1": "1250.00", "INV-2": "980.50" }, 2230.5));
  });
  it("isn't misled by what is beside the amount", () => {
    for (const line of [
      "INV-1\t1,250.00\t12/18/2026",
      "INV-1\t1,250.00\t2026-12-18",
      "INV-1\t1,250.00\tPaid",
      "INV-1  1,250.00  Dec 18, 2026",
      "INV-1  1,250.00  18-Dec-26",
      "INV-1 12-01-26 $1,250.00",
      "INV-1\tDec-01-26\t1250.00",
      "INV-1\t1,250.00\tACH 4471",
      "INV-1 1,250.00 USD",
      "INV-1 1,250.00USD",
      "INV-1 USD 1,250.00",
      "INV-1\tUSD1,250.00",
      "INV-1 US$ 1,250.00",
      "INV-1 $1,250.00 3.00%",
      "INV-1\t1,250.00\t0.00\t1,250.00",
      "INV-1\tL-88\t8812\t$1250",
      "INV-1 PO 4455 $1250",
      "INV-1 1250",
      "(INV-1 $1,250.00)",
      "Total Quality Logistics INV-1 $1,250.00",
      "12/18/2026\tINV-1\t$1250",
      '"INV-1","1,250.00","Net 30"',
    ])
      expect(place(line), line).toEqual(pays({ "INV-1": "1250.00" }, 1250));
  });
  it("leaves to a person what isn't sure", () => {
    for (const line of [
      "INV-1 1250 30",
      "INV-1\t1,250.00\t30",
      "INV-1\t1,250\t300\t950",
      "INV-1\t$1,250.00\t950",
      "INV-1\t42,000\t1250",
      "INV-1 1,500.00 1,250.00",
      "INV-1 1,250.00 0.00",
      "INV-1 $1,250.00 less $50.00",
      "INV-1 1,250.00 -25.00",
      "INV-1 credit 50.00",
      "INV-1 1.250,00",
      "INV-1,1,250.00",
      "INV-1 0.00",
    ]) {
      const { shares, total, left } = place(line);
      expect({ shares, total }, line).toEqual({ shares: {}, total: 0 });
      expect(left, line).toEqual([
        `"${line.replaceAll("\t", " ")}": it isn't clear what was paid. Enter it for INV-1 yourself.`,
      ]);
    }
  });
  it("puts nothing in the amount that belongs to no invoice", () => {
    const stray = [
      "123 Main St, Dallas TX 75201",
      "Phone 555-123-4567",
      "Check 5567 $1,250.00",
      "PO Box 1190",
      "$12,450.00",
      "447,200.00",
      "MARTIN 12 500.00",
      "L-10/12 500.00",
    ];
    for (const line of stray) {
      const { shares, total, left } = place(`INV-1 1,250.00\n${line}`);
      expect({ shares, total }, line).toEqual({ shares: { "INV-1": "1250.00" }, total: 1250 });
      expect(left, line).toHaveLength(1);
      expect(left[0], line).toContain(`"${line}"`);
    }
  });
  it("pays in full where no line gives an amount", () => {
    const full = { shares: { "INV-1": "300.00", "INV-2": "80.00" }, total: 380 };
    for (const text of [
      "INV-1\nINV-2",
      "INV 1\nINV 2\nInv 1",
      "INV-1 12-01-26\nINV-2 12-02-26",
      "Paid 3 loads:\nINV-1\nINV-2",
    ]) {
      const { left, ...found } = place(text, { "INV-1": 300, "INV-2": 80 });
      expect(found, text).toEqual(full);
      expect(left, text).toContain("No line gives an amount, so each invoice is paid in full.");
    }
    expect(place("INV-1 80.00\nINV-2").left).toEqual([
      '"INV-2" has no amount, so nothing is put against INV-2.',
    ]);
    expect(place("Load 1234\nInvoice 5678", { "1234": 10, "5678": 20 }).total).toBe(30);
  });
  it("takes back what the customer took back", () => {
    for (const back of [
      "(50.10)",
      "-50.10",
      "-$50.10",
      "$-50.10",
      "50.10-",
      "50.10 CR",
      "\u221250.10",
      "\u201350.10",
      "( 50.10 )",
    ]) {
      expect(place(`INV-1 1,000.00\nINV-1 ${back}`), back).toEqual(pays({ "INV-1": "949.90" }, 949.9));
      const { shares, total, left } = place(`INV-1 1,000.00\nINV-2 ${back}`);
      expect({ shares, total }, back).toEqual({ shares: { "INV-1": "1000.00" }, total: 949.9 });
      expect(left[0], back).toBe("INV-2: $50.10 is taken back.");
    }
  });
  it("pays each invoice no more than it owes, and checks the customer's own total", () => {
    const { shares, total, left } = place("INV-1 60.10\nINV-1 60.20\nINV-2 30.00\nTotal: $200.00", {
      "INV-1": 100,
      "INV-2": 30,
    });
    expect({ shares, total }).toEqual({ shares: { "INV-1": "100.00", "INV-2": "30.00" }, total: 150.3 });
    expect(left).toEqual([
      "INV-1 is paid $20.30 more than it owes, which stays on account.",
      "The remittance comes to $200.00, and what could be read to $150.30. Go by what reached your bank.",
    ]);
  });
  it("doesn't choose between two invoices", () => {
    const found = place("INV-1 INV-2 $500.00");
    expect(found).toEqual({
      shares: {},
      total: 0,
      left: ['"INV-1 INV-2 $500.00" could be INV-1 or INV-2. Nothing is put against them.'],
    });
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
