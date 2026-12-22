import { describe, expect, it } from "vitest";
import {
  type Bill,
  billSays,
  type Checklist,
  chosenMatch,
  debitsLessCredits,
  entryProblem,
  everPaid,
  freshEntryRow,
  headings,
  ledgerPath,
  matchOf,
  monthEnd,
  numberedAt,
  otherBlockers,
  proposalOf,
  recordPath,
  ruleTypes,
  type Suggestion,
  shares,
  spans,
  toLookAt,
  yearStart,
} from "../src/accounting/model.js";

const TODAY = "2026-12-22";

describe("months and fiscal years", () => {
  it("ends each month on its own last day", () => {
    expect(monthEnd("2026-02-10")).toBe("2026-02-28");
    expect(monthEnd("2028-02-29")).toBe("2028-02-29");
    expect(monthEnd("2026-12-01")).toBe("2026-12-31");
    expect(monthEnd("2026-01-31")).toBe("2026-01-31");
  });
  it("starts the fiscal year in the month the books say", () => {
    expect(yearStart(TODAY, 1)).toBe("2026-01-01");
    expect(yearStart("2026-06-30", 7)).toBe("2025-07-01");
    expect(yearStart("2026-07-01", 7)).toBe("2026-07-01");
  });
  it("offers whole months and years that are over", () => {
    expect(spans(TODAY, 7)).toMatchObject({
      "last-month": { from: "2026-11-01", to: "2026-11-30" },
      year: { from: "2026-07-01", to: TODAY },
      "last-year": { from: "2025-07-01", to: "2026-06-30" },
    });
  });
});

describe("bills", () => {
  const bill = (more: Partial<Bill>) =>
    ({ id: "a", status: "open", dueOn: TODAY, balance: 100, ...more }) as Bill;
  it("says how late or how soon", () => {
    expect(billSays(bill({ dueOn: "2026-12-21" }), TODAY)).toEqual({ title: "1 day late", tone: "bad" });
    expect(billSays(bill({}), TODAY)).toEqual({ title: "Due today", tone: "watch" });
    expect(billSays(bill({ dueOn: "2026-12-29" }), TODAY).tone).toBe("watch");
    expect(billSays(bill({ dueOn: "2026-12-30" }), TODAY).tone).toBe("quiet");
    expect(billSays(bill({ status: "partial", dueOn: "2026-12-20" }), TODAY).title).toBe(
      "2 days late, $100.00 left",
    );
    expect(billSays(bill({ status: "paid", dueOn: "2026-01-01" }), TODAY).tone).toBe("good");
  });
  it("pays only the bills with an amount, to the cent", () => {
    expect(
      shares([bill({ id: "a" }), bill({ id: "b" }), bill({ id: "c" })], { a: "10.1", b: "", c: "0" }),
    ).toEqual([{ billId: "a", amount: 10.1 }]);
  });
});

describe("an entry written by hand", () => {
  const row = (debit: string, credit: string) => ({ ...freshEntryRow(), debit, credit });
  it("has to balance to the cent, whatever sums of tenths do", () => {
    const rows = [row("0.1", ""), row("0.2", ""), row("", "0.3")];
    expect(debitsLessCredits(rows)).toBe(0);
    expect(entryProblem(rows)).toBeUndefined();
    expect(entryProblem([row("10", ""), row("", "9.99")])).toContain("$0.01 more");
  });
  it("has a debit or a credit on each line", () => {
    expect(entryProblem([row("10", ""), row("", "10"), row("", "")])).toContain("debit or a credit");
    expect(entryProblem([row("10", "10"), row("", "")])).toContain("debit or a credit");
  });
});

describe("matching a bank line", () => {
  const item = (left: number, name = "x") => ({
    item: name,
    on: TODAY,
    memo: name,
    source: null,
    booked: left,
    cleared: 0,
    left,
    changedBy: 0,
  });
  const suggestion = (amount: number, more: Partial<Suggestion>): Suggestion => ({
    line: { id: "l", importId: "i", postedOn: TODAY, amount, description: "D", reference: null },
    items: [],
    because: null,
    difference: null,
    ...more,
  });
  it("ticks ahead only what is sure and comes to the whole line", () => {
    expect(proposalOf(suggestion(-50, {}))).toBeUndefined();
    expect(proposalOf(suggestion(-50, { items: [item(-50)], because: "reference" }))).toMatchObject({
      whole: true,
      sure: true,
    });
    expect(proposalOf(suggestion(-50, { items: [item(-50)], because: "nearest" }))).toMatchObject({
      whole: true,
      sure: false,
    });
    expect(
      proposalOf(suggestion(-50, { because: "history", difference: { accountId: "fees" } })),
    ).toMatchObject({ whole: true, sure: false, rest: -50 });
    expect(proposalOf(suggestion(-50, { items: [item(-40)], because: "reference" }))).toMatchObject({
      whole: false,
      sure: false,
      rest: -10,
    });
  });
  it("sends the items as they were shown, and the rest to its account", () => {
    expect(
      matchOf(suggestion(97, { items: [item(100)], because: "only", difference: { accountId: "fees" } })),
    ).toEqual({
      lineId: "l",
      items: [{ item: "x", amount: 100 }],
      difference: { accountId: "fees" },
    });
    expect(
      matchOf(suggestion(0.3, { items: [item(0.1), item(0.2, "y")], because: "together" })),
    ).not.toHaveProperty("difference");
  });
  it("takes part of one item, and never of several or of one the other way", () => {
    expect(chosenMatch(40, [item(100)])).toEqual({ items: [{ item: "x", amount: 40 }], rest: 0, part: 60 });
    expect(chosenMatch(100, [item(40)])).toEqual({ items: [{ item: "x", amount: 40 }], rest: 60, part: 0 });
    expect(chosenMatch(40, [item(-100)])).toMatchObject({ rest: 140, part: 0 });
    expect(chosenMatch(40, [item(100), item(-60, "y")])).toMatchObject({ rest: 0, part: 0 });
  });
});

describe("a bank's file", () => {
  it("names its columns by the heading row, past what the bank wrote above it", () => {
    expect(headings('\uFEFFAccount 1234\r\n\r\nDate,"Amount, USD",,Memo\r\n01/02/2026,5,,x')).toEqual([
      "Date",
      "Amount, USD",
      "Column 3",
      "Memo",
    ]);
    expect(headings("Date;Amount\n01.02.2026;1,50")).toEqual(["Date", "Amount"]);
    expect(headings("")).toEqual([]);
  });
});

describe("closing a month", () => {
  const list: Checklist = {
    notPosted: 0,
    through: "2026-11-30",
    blockers: [],
    posting: { waiting: 0, failed: 0 },
    expensesToReview: 0,
    draftStatements: 0,
    unbilled: { loads: 0, amount: 0 },
    unsettled: { trips: 0, amount: 0, unknown: [] },
    notReconciled: [],
    checks: [],
  };
  it("has nothing to look at when all is done", () => expect(toLookAt(list)).toEqual([]));
  it("says each thing once, in words", () => {
    const says = toLookAt({
      ...list,
      expensesToReview: 1,
      unbilled: { loads: 2, amount: 3100 },
      notReconciled: [{ bankAccountId: "b", name: "Checking", reconciledThrough: null }],
      checks: [
        {
          rule: "receivables",
          accountId: "a",
          number: "1100",
          name: "Receivables",
          records: 10,
          ledger: 8,
          difference: -2,
          postedLater: 0,
        },
      ],
    }).map((one) => one.says);
    expect(says).toEqual([
      "1 expense waits for review",
      "2 delivered loads aren't invoiced: $3,100.00",
      "Checking is not reconciled yet",
      "1100 Receivables is $2.00 away from its records",
    ]);
  });
  it("leaves the server's own words about records out", () => {
    const blockers = ["The month is not over yet", "2 changed records could not be posted; see GET /v1/x"];
    expect(otherBlockers({ ...list, blockers, posting: { waiting: 0, failed: 2 } })).toEqual([
      "The month is not over yet",
    ]);
  });
});

it("opens an account for the days and the counting of the report it was in", () => {
  expect(ledgerPath("a", { fiscalYearStartMonth: 7 }, "2025-12-31", "cash")).toBe(
    "/accounting/books/accounts/a?from=2025-07-01&to=2025-12-31&basis=cash",
  );
});
it("offers the kinds of account a rule can point at", () => {
  expect(ruleTypes("driver_deduction.insurance", "income")).toContain("liability");
  expect(ruleTypes("driver_pay.company", "expense")).toEqual(["expense"]);
  expect(ruleTypes("bank", undefined)).toBeUndefined();
});
it("counts a payment that was voided as paid once", () => {
  expect(everPaid("b", [{ applications: [{ billId: "b", billNumber: "1", amount: 5 }] }])).toBe(true);
  expect(everPaid("c", [{ applications: [{ billId: "b", billNumber: "1", amount: 5 }] }])).toBe(false);
});
it("finds the bank's own number of each line", () => {
  expect(numberedAt(["Date", "Transaction  ID", "Amount"])).toBe(1);
  expect(numberedAt(["Date", "Amount"])).toBe(-1);
});

it("links only to records that have a page", () => {
  expect(recordPath({ kind: "bill_payment", id: "p" })).toBe("/accounting/bills/payments/p");
  expect(recordPath({ kind: "escrow_entry", id: "p" })).toBeUndefined();
});
