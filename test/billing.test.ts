import { describe, expect, it } from "vitest";
import type { Item } from "../src/attention/attention.js";
import { weeksOf } from "../src/billing/BillingSection.js";
import {
  billingWords,
  type Invoice,
  invoiceSays,
  NO_SHARE,
  putAgainst,
  spread,
  standing,
} from "../src/billing/model.js";

const TODAY = "2026-12-22";
const invoice = (more: Partial<Invoice>) =>
  ({ status: "issued", overdue: false, dueOn: "2027-01-05", ...more }) as Invoice;

describe("how an invoice stands", () => {
  it("says how late it is, when it is due or when it was paid", () => {
    expect(invoiceSays(invoice({}), TODAY).title).toBe("Due Tue, Jan 5 2027");
    expect(invoiceSays(invoice({ status: "partial" }), TODAY).title).toContain("partly paid");
    expect(invoiceSays(invoice({ overdue: true, dueOn: "2026-12-21" }), TODAY)).toEqual({
      title: "1 day late",
      tone: "bad",
    });
    const payment = { paidOn: "2026-12-20", recordedAt: "", recordedBy: "" };
    const done = (more: Partial<Invoice>) =>
      invoiceSays(invoice({ status: "paid", payment, ...more }), TODAY);
    expect(done({ amountPaid: 90, amountAdjusted: 10 }).title).toBe("Paid Sun, Dec 20");
    expect(done({ amountPaid: 0, amountAdjusted: 100 }).title).toBe("Written off Sun, Dec 20");
    expect(done({}).title).toBe("Settled Sun, Dec 20");
  });
  it("is short beside a due date, and never calls a written-off one paid", () => {
    const says = (more: Partial<Invoice>) => standing(invoice(more), TODAY).title;
    expect(says({})).toBe("Not paid");
    expect(says({ status: "partial", overdue: true, dueOn: "2026-12-21" })).toBe("1 day late, partly paid");
    expect(says({ status: "paid", amountPaid: 0, amountAdjusted: 100 })).toBe("Written off");
  });
  it("says what an item is about, with no sum where none is shown", () => {
    const item = (kind: Item["kind"], facts: object) =>
      ({ kind, subject: { id: "i", label: "INV-1" }, facts }) as unknown as Item;
    expect(
      billingWords(item("invoice_overdue", { dueOn: "2026-12-10", balance: 1200 }), TODAY),
    ).toMatchObject({
      title: "INV-1 is 12 days late, $1,200.00",
      more: "",
    });
    expect(
      billingWords(item("invoice_overdue", { dueOn: "2026-12-10", promisedOn: "2026-12-20" }), TODAY),
    ).toMatchObject({ title: "INV-1 is 12 days late", more: "Payment promised Sun, Dec 20." });
    expect(billingWords(item("invoice_short_paid", { balance: 50, amountPaid: 100 }), TODAY)).toMatchObject({
      title: "INV-1 was paid short, $50.00 still owed",
      more: "$100.00 came in.",
    });
  });
});

describe("a payment against invoices", () => {
  const owed = [
    { id: "a", balance: 100.1 },
    { id: "b", balance: 200.2 },
    { id: "c", balance: 50 },
  ];
  it("goes to the first ones as far as it reaches, to the cent", () => {
    const shares = spread(300.3, owed);
    expect(shares).toEqual({
      a: { ...NO_SHARE, amount: "100.10" },
      b: { ...NO_SHARE, amount: "200.20" },
    });
    expect(putAgainst(300.3, shares, owed)).toEqual({
      applications: [
        { invoiceId: "a", amount: 100.1 },
        { invoiceId: "b", amount: 200.2 },
      ],
      adjustments: [],
      left: 0,
    });
  });
  it("takes off a rest that won't be paid, and keeps one that is still owed", () => {
    const shares = {
      a: { amount: "90", reason: "lumper_not_reimbursed" as const, note: " No receipt " },
      b: { ...NO_SHARE, amount: "150" },
    };
    expect(putAgainst(250, shares, owed)).toEqual({
      applications: [
        { invoiceId: "a", amount: 90 },
        { invoiceId: "b", amount: 150 },
      ],
      adjustments: [
        {
          invoiceId: "a",
          kind: "short_pay",
          reason: "lumper_not_reimbursed",
          amount: 10.1,
          note: "No receipt",
        },
      ],
      left: 10,
    });
    expect(putAgainst(200, shares, owed).left).toBe(-40);
    const quick = { a: { ...shares.a, reason: "quick_pay_discount" as const } };
    expect(putAgainst(90, quick, owed).adjustments[0]?.kind).toBe("discount");
  });
});

it("cuts a month into its weeks", () => {
  expect(weeksOf("2026-12")).toEqual([
    { from: "2026-12-01", to: "2026-12-06" },
    { from: "2026-12-07", to: "2026-12-13" },
    { from: "2026-12-14", to: "2026-12-20" },
    { from: "2026-12-21", to: "2026-12-27" },
    { from: "2026-12-28", to: "2026-12-31" },
  ]);
  expect(weeksOf("2027-02")).toHaveLength(4);
});
