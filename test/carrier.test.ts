import { expect, it } from "vitest";
import {
  type Check,
  checkSays,
  choices,
  freshLine,
  hasMore,
  type Line,
  lineIn,
  NO_LOAD,
  nextAfter,
  offBy,
  openChecks,
  rowOf,
  type Statement,
  sameLine,
  savedRow,
  statusSays,
} from "../src/billing/carrier.js";

const line = (more: Partial<Line>): Line => ({
  id: "l1",
  kind: "deduction",
  category: "fuel",
  categorySource: "guessed",
  description: "Fuel 0412",
  amount: -300,
  occurredOn: null,
  freightBill: null,
  loadId: null,
  loadNumber: null,
  truckId: null,
  gross: null,
  percent: null,
  originalBalance: null,
  remainingBalance: null,
  expenses: [],
  ...more,
});

it("leaves to the server what nobody chose", () => {
  expect(lineIn(rowOf(line({})))).toEqual({ description: "Fuel 0412", amount: -300, kind: "deduction" });
  // What it was read as goes with its amount.
  expect(lineIn({ ...rowOf(line({})), amount: "300" })).toEqual({ description: "Fuel 0412", amount: 300 });
  expect(lineIn(rowOf(line({ categorySource: "given" })))).toEqual({
    description: "Fuel 0412",
    amount: -300,
    kind: "deduction",
    category: "fuel",
  });
  // A cost given back is above zero, which only its kind says.
  expect(lineIn(rowOf(line({ amount: 20 })))).toMatchObject({ amount: 20, kind: "deduction" });
  const typed = { ...freshLine(), description: " Haul ", amount: "1250.1", freightBill: " 77 " };
  expect(lineIn(typed)).toEqual({ description: "Haul", amount: 1250.1, freightBill: "77" });
  expect(lineIn({ ...typed, load: NO_LOAD })).toMatchObject({ loadId: null });
});

it("sends a saved line back as it is, without the expenses the statement makes", () => {
  const saved = line({
    loadId: "a",
    loadNumber: "L-1",
    gross: 1000,
    percent: 65,
    expenses: [
      { expenseId: "mine", amount: 100, made: false },
      { expenseId: "made", amount: 200, made: true },
    ],
  });
  expect(sameLine(saved)).toEqual({
    description: "Fuel 0412",
    amount: -300,
    kind: "deduction",
    loadId: "a",
    gross: 1000,
    percent: 65,
    expenseIds: ["mine"],
  });
});

it("keeps a saved line without a load as it is", () => {
  const saved = line({ freightBill: "77" });
  expect(savedRow(saved)).toMatchObject({ load: NO_LOAD, held: true });
  expect(lineIn(savedRow(saved))).toMatchObject({ freightBill: "77", loadId: null });
  expect(savedRow(line({}))).toMatchObject({ load: undefined, held: false });
});

it("keeps the choices made for other loads", () => {
  const load = (loadId: string, chosen: boolean) => ({
    loadId,
    chosen,
    treatment: "settle",
    reason: "other",
    note: "Agreed",
  });
  const unclear = { ...load("d", true), treatment: null };
  const statement = {
    checks: [],
    loads: [load("a", true), load("b", false), load("c", true), unclear],
  } as unknown as Statement;
  expect(choices(statement, { loadId: "c", treatment: "extra" })).toEqual([
    { loadId: "a", treatment: "settle", reason: "other", note: "Agreed" },
    { loadId: "d", treatment: "settle", reason: "other", note: "Agreed" },
    { loadId: "c", treatment: "extra" },
  ]);
  // The server says what was chosen, also where something else came of it.
  const said = {
    checks: [],
    loads: [
      { ...load("a", true), choice: "settle", treatment: "extra" },
      { ...load("b", false), choice: null },
    ],
  } as unknown as Statement;
  expect(choices(said, { loadId: "c", treatment: "extra" })[0]).toEqual({
    loadId: "a",
    treatment: "settle",
    reason: "other",
    note: "Agreed",
  });
});

it("adds up in whole cents", () => {
  expect(offBy({ opening: "-50.1", closing: "", net: "950" }, ["1250.1", "-250", ""])).toBe(0);
  expect(offBy({ opening: "", closing: "", net: "0.3" }, ["0.1", "0.1"])).toBe(-0.1);
});

it("starts the next one where the last ended", () => {
  expect(nextAfter({ periodEnd: "2026-12-26", closingBalance: -40 })).toEqual({
    periodEnd: "2027-01-02",
    openingBalance: "-40",
  });
  expect(nextAfter({ periodEnd: "2026-12-26", closingBalance: 0 }).openingBalance).toBe("");
});

it("says how a statement stands", () => {
  const says = (more: object) =>
    statusSays({ status: "recorded", paidOn: null, netPay: 10, historyOnly: false, ...more }, "2026-12-29")
      .title;
  expect(says({ status: "draft", historyOnly: true })).toBe("Draft");
  expect(says({})).toBe("Not paid");
  expect(says({ netPay: 0 })).toBe("Recorded");
  expect(says({ paidOn: "2026-12-29" })).toMatch(/^Paid /);
  expect(says({ historyOnly: true })).toBe("History only");
});

it("has words for each check, with which way it is off", () => {
  const statement = {
    lines: [line({})],
    loads: [{ loadId: "a", loadNumber: "L-1" }],
  } as unknown as Statement;
  const says = (more: Partial<Check>) =>
    checkSays(
      { blocks: false, lineId: null, loadId: null, amount: null, expenseIds: [], ...more } as Check,
      statement,
    );
  expect(says({ code: "does_not_add_up", amount: -5 })).toBe(
    "The lines come to $5.00 less than the net pay and balances.",
  );
  expect(says({ code: "paid_short", loadId: "a", amount: -20 })).toBe("L-1 is $20.00 short.");
  expect(says({ code: "expense_maybe_counted", lineId: "l1", amount: 300 })).toContain("“Fuel 0412”");
  expect(says({ code: "newer_than_this" as Check["code"], loadId: "a" })).toBe("L-1 needs a look.");
});

it("opens a line's other boxes for more than a date", () => {
  const { extra } = freshLine();
  expect(hasMore({ extra: { ...extra, occurredOn: "2026-12-20" } })).toBe(false);
  expect(hasMore({ extra: { ...extra, gross: "900" } })).toBe(true);
});

it("counts a shortage as open until it is to be written off", () => {
  const short = { code: "paid_short", blocks: false, loadId: "a" } as Check;
  const at = (treatment: string, check = short, shortPaid = 50) =>
    openChecks({
      checks: [check],
      loads: [{ loadId: "a", treatment, shortPaid }],
    } as unknown as Statement).length;
  expect(at("apply")).toBe(1);
  expect(at("settle")).toBe(0);
  // History only, or with no invoice any more, nothing is written off.
  expect(at("settle", short, 0)).toBe(1);
  expect(at("settle", { ...short, blocks: true })).toBe(1);
  expect(at("settle", { ...short, code: "not_invoiced" })).toBe(1);
});
