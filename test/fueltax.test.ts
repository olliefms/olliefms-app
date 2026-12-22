import { describe, expect, it } from "vitest";
import {
  byTruck,
  cannotFile,
  dueDay,
  dueSays,
  type Figures,
  freshLine,
  linesBody,
  type Miles,
  milesOf,
  odometerGap,
  quarterBefore,
  quarterDays,
  quarterMonths,
  quarterOf,
  quartersBack,
  type Return,
  returnSays,
  sameFigures,
  sheetProblem,
  type Warning,
  worries,
} from "../src/fueltax/model.js";

const figures = (more: Partial<Figures> = {}): Figures => ({
  quarter: "2026-Q3",
  from: "2026-07-01",
  to: "2026-09-30",
  dueOn: "2026-10-31",
  baseJurisdiction: "TN",
  trucks: ["t"],
  fuel: [],
  lines: [],
  totalMiles: 0,
  taxableMiles: 0,
  gallons: 0,
  tax: 0,
  surcharge: 0,
  totalDue: 0,
  warnings: [],
  ...more,
});
const shown = (more: Partial<Return> = {}): Return => ({
  quarter: "2026-Q3",
  status: "draft",
  draft: figures(),
  filed: null,
  changedSinceFiled: null,
  versions: [],
  recomputing: false,
  ...more,
});

describe("quarters", () => {
  it("have their days, and the one before", () => {
    expect(quarterOf("2026-12-22")).toBe("2026-Q4");
    expect(quarterDays("2026-Q4")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(quarterDays("2024-Q1")).toEqual({ from: "2024-01-01", to: "2024-03-31" });
    expect(quarterBefore("2026-Q1")).toBe("2025-Q4");
    expect(quartersBack("2026-Q2", 3)).toEqual(["2026-Q2", "2026-Q1", "2025-Q4"]);
    expect(quarterMonths("2026-Q4")).toBe("October to December 2026");
  });
  it("are due the last day of the next month, or the Monday after a weekend", () => {
    expect(dueDay("2025-Q1")).toBe("2025-04-30");
    expect(dueDay("2026-Q3")).toBe("2026-11-02"); // October 31 is a Saturday
    expect(dueDay("2026-Q4")).toBe("2027-02-01"); // January 31 is a Sunday
  });
});

describe("how a return stands", () => {
  it("says whether it is late, due or filed", () => {
    expect(returnSays(shown(), "2026-12-22")).toEqual({ title: "50 days late", tone: "bad" });
    expect(returnSays(shown(), "2026-10-20").title).toBe("Due Mon, Nov 2");
    expect(returnSays(shown(), "2026-11-02").title).toBe("Due today");
    expect(returnSays(shown(), "2026-09-30").title).toBe("Under way");
  });
  it("says what a change since it was filed comes to", () =>
    expect(
      returnSays(
        shown({ status: "changed_since_filed", changedSinceFiled: { lines: [], totalDue: -12.5 } }),
        "2026-12-22",
      ).title,
    ).toBe("Changed since it was filed, $12.50 less to pay"));
  it("tells a sum to pay from one to get back", () => {
    expect(dueSays(3)).toBe("$3.00 to pay");
    expect(dueSays(-3)).toBe("$3.00 to get back");
    expect(dueSays(0)).toBe("Nothing to pay");
  });
});

describe("why a return can't be filed", () => {
  const today = "2026-12-22";
  it("is nothing once the quarter is over and its figures hold", () =>
    expect(cannotFile(shown(), today)).toBeUndefined());
  it("is a quarter not over, one too old, miles on the move, or a missing rate", () => {
    expect(cannotFile(shown({ quarter: "2026-Q4" }), today)).toContain("from Fri, Jan 1 2027");
    expect(cannotFile(shown({ quarter: "2022-Q2" }), today)).toContain("older");
    expect(cannotFile(shown({ quarter: "2022-Q3" }), today)).toBeUndefined();
    expect(cannotFile(shown({ recomputing: true }), today)).toContain("worked out again");
    const warnings: Warning[] = [{ code: "missing_rate", message: "No diesel rate for AR" }];
    expect(cannotFile(shown({ draft: figures({ warnings }) }), today)).toContain("rate is missing");
  });
});

it("two readings are the same figures whatever their warnings say", () => {
  expect(sameFigures(figures(), figures({ warnings: [{ code: "jumps", message: "x" }] }))).toBe(true);
  expect(sameFigures(figures(), figures({ totalDue: 1 }))).toBe(false);
});

it("groups what to check by kind, what changes the sum first", () => {
  const all = worries([
    { code: "jumps", message: "a" },
    { code: "new_kind", message: "b" },
    { code: "missing_rate", message: "c" },
    { code: "jumps", message: "d" },
  ]);
  expect(all.map(({ code, title, warnings }) => [code, title(warnings.length)])).toEqual([
    ["missing_rate", "1 tax rate is missing"],
    ["jumps", "2 trucks' tracks jumped"],
    ["new_kind", "1 other thing to check"],
  ]);
});

it("adds a truck's states up", () => {
  const mile = (truckId: string, jurisdiction: string, miles: number): Miles => ({
    truckId,
    jurisdiction,
    member: true,
    miles,
    exemptMiles: 0,
    taxableMiles: miles,
    estimatedMiles: 1,
    gpsMiles: miles,
    tripSheetMiles: 0,
    coverage: "own",
  });
  const [first, second] = byTruck([mile("a", "TN", 5), mile("b", "TN", 50), mile("a", "AR", 7)]);
  expect(first).toMatchObject({ truckId: "b", miles: 50 });
  expect(second).toMatchObject({ truckId: "a", miles: 12, estimated: 2 });
  expect(second?.states.map(({ jurisdiction }) => jurisdiction)).toEqual(["AR", "TN"]);
});

describe("a trip sheet", () => {
  const line = (jurisdiction: string, miles: string, exemptMiles = "") =>
    freshLine({ jurisdiction, miles, exemptMiles });
  it("stays within a quarter and names each state once", () => {
    expect(sheetProblem("2026-12-02", "2026-12-01", [])).toContain("before the first");
    expect(sheetProblem("2026-09-30", "2026-10-01", [])).toContain("one quarter");
    expect(sheetProblem("2026-12-01", "2026-12-01", [line("TN", "1"), line("TN", "2")])).toContain("twice");
    expect(sheetProblem("2026-12-01", "2026-12-01", [line("TN", "1", "2")])).toContain("not taxed");
    expect(sheetProblem("2026-12-01", "2026-12-02", [line("TN", "1"), line("AR", "2")])).toBeUndefined();
  });
  it("is held against the odometer", () => {
    const lines = [line("TN", "100.1"), line("AR", "0.2")];
    expect(milesOf(lines)).toBe(100.3);
    expect(odometerGap("1000", "1100.4", lines)).toBeUndefined();
    expect(odometerGap("1000", "1120", lines)).toContain("120 miles");
    expect(odometerGap("", "1120", lines)).toBeUndefined();
  });
  it("gives a reason only for miles that aren't taxed", () =>
    expect(linesBody([{ ...line("TN", "9"), exemptReason: "x" }])).toEqual([
      { jurisdiction: "TN", miles: 9, exemptMiles: 0, exemptReason: null },
    ]));
});
