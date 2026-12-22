import { describe, expect, it } from "vitest";
import {
  byPayDate,
  effect,
  filledIn,
  grouped,
  type Line,
  lacks,
  parts,
  rateSays,
  type Statement,
  sameStatement,
  sameSums,
  sharedLoads,
  statementSays,
  type TripPay,
} from "../src/pay/model.js";

const rate = (value: number | null) => ({ value, source: value === null ? null : "driver" });
const pay = (more: object = {}, rates: object = {}): TripPay =>
  ({
    method: "per_mile",
    rates: {
      loadedRatePerMile: rate(0.6),
      deadheadRatePerMile: rate(0.5),
      freeDwellMinutes: rate(120),
      lateGraceMinutes: rate(15),
      ...rates,
    },
    loaded: { miles: 453, amount: 271.8 },
    deadhead: { miles: 0, amount: 0 },
    flat: { amount: 0 },
    hourly: { hours: 0, amount: 0 },
    extraStops: { count: 0, amount: 0 },
    detention: { minutes: 0, amount: 0 },
    tonu: { amount: 0 },
    percent: { amount: 0, loads: [] },
    ...more,
  }) as unknown as TripPay;

describe("what a trip's pay is made of", () => {
  it("lists only what counts, with the rate it was worked out at", () => {
    expect(parts(pay())).toEqual([{ label: "453 loaded miles at $0.60", amount: 271.8 }]);
    expect(
      parts(pay({ detention: { minutes: 130, amount: 43.33 } }, { detentionRatePerHour: rate(20) }))[1],
    ).toEqual({
      label: "130 min of detention at $20.00 an hour",
      amount: 43.33,
    });
  });
  it("keeps a rate to a hundredth of a cent", () => {
    expect(rateSays("loadedRatePerMile", 0.6125)).toBe("$0.6125");
    expect(rateSays("revenuePercent", 72.5)).toBe("72.5%");
  });
  it("shows the bill behind percent pay", () => {
    const [load] = sharedLoads(
      pay(
        {
          method: "percent",
          loadRevenue: [{ loadNumber: "LD-1", share: 0.5, revenue: 1000, fuelSurcharge: 0, accessorial: 80 }],
        },
        { revenuePercent: rate(72) },
      ),
    );
    expect(load?.share).toBe("This trip carried 50% of it");
    expect(load?.rows).toEqual(["72% of $1,000.00 line haul", "No percentage set of $80.00 extras"]);
  });
});

describe("what keeps pay from being known", () => {
  it("asks for nothing when everything is", () =>
    expect(lacks(pay())).toEqual({ rates: [], miles: [], hours: false, others: false }));
  it("asks for the miles and the rate, and not for a rate that is set", () => {
    expect(lacks(pay({ loaded: { miles: null, amount: null } }))).toMatchObject({
      rates: [],
      miles: ["loadedMiles"],
    });
    expect(
      lacks(pay({ loaded: { miles: 9, amount: null } }, { loadedRatePerMile: rate(null) })),
    ).toMatchObject({ rates: ["loadedRatePerMile"], miles: [] });
  });
  it("asks for another trip's miles where the load was shared with it", () => {
    const shared = { percent: { amount: null, loads: [{ loadId: "l", share: null }] } };
    expect(
      lacks(
        pay(
          { method: "percent", ...shared },
          { revenuePercent: rate(70), fuelSurchargePercent: rate(1), accessorialPercent: rate(1) },
        ),
      ),
    ).toMatchObject({ others: true, miles: [] });
  });
});

describe("what a trip already holds of what is about to be filled in", () => {
  const trip = (more: object = {}) =>
    ({
      loadedMiles: null,
      deadheadMiles: 0,
      payRates: { loadedRatePerMile: null },
      pay: [],
      ...more,
    }) as unknown as Parameters<typeof filledIn>[0];
  const body = { loadedMiles: 453, payRates: { loadedRatePerMile: 0.6 } };
  it("is nothing, all of it, or something else", () => {
    expect(filledIn(trip(), body, "d")).toBe("no");
    expect(filledIn(trip({ loadedMiles: 453, payRates: { loadedRatePerMile: 0.6 } }), body, "d")).toBe("yes");
    expect(filledIn(trip({ loadedMiles: 500 }), body, "d")).toBe("otherwise");
    expect(filledIn(trip({ loadedMiles: 453 }), body, "d")).toBe("otherwise");
  });
  it("takes nought for something held", () =>
    expect(filledIn(trip({ loadedMiles: 0 }), { loadedMiles: 4 }, "d")).toBe("otherwise"));
});

const line = (more: object) => ({ kind: "adjustment", amount: 1, occurredOn: "2026-12-01", ...more }) as Line;
const statement = (more: object = {}) =>
  ({
    status: "draft",
    netPay: 100,
    payDate: "2026-12-22",
    periodStart: "2026-12-14",
    periodEnd: "2026-12-20",
    driverName: "Ana",
    incompleteTripIds: [],
    payment: null,
    lines: [line({ adjustmentId: "a", amount: 100 })],
    ...more,
  }) as unknown as Statement;

describe("a statement", () => {
  it("puts what is taken off under its own heading", () =>
    expect(
      grouped([line({ kind: "trip_pay", amount: null }), line({ amount: 5 }), line({ amount: -5 })]).map(
        ({ title, lines }) => [title, lines.length],
      ),
    ).toEqual([
      ["Trips", 1],
      ["Added", 1],
      ["Taken off", 1],
    ]));
  it("says what it waits for", () => {
    const says = (more: object) => statementSays(statement(more), "2026-12-22").title;
    expect(says({ incompleteTripIds: ["t", "t"] })).toBe("1 trip's pay isn't known");
    expect(says({ incompleteTripIds: ["t", "u"] })).toBe("2 trips' pay isn't known");
    expect(says({ status: "approved" })).toBe("To be paid today");
    expect(says({ status: "approved", payDate: "2026-12-21" })).toMatch(/^Was to be paid/);
    expect(says({ status: "approved", netPay: 0 })).toBe("Approved, nothing to pay");
  });
  it("is another one once a line is, even where the sum is the same", () => {
    expect(sameStatement(statement(), statement({ driverNotes: "Thanks" }))).toBe(true);
    expect(sameStatement(statement(), statement({ lines: [line({ adjustmentId: "b", amount: 100 })] }))).toBe(
      false,
    );
  });
  it("comes to the same once it is approved", () => {
    const sums = { earnings: 100, deductions: 0 };
    expect(sameSums(statement(sums), statement({ ...sums, status: "approved" }))).toBe(true);
    expect(sameSums(statement(sums), statement({ ...sums, deductions: 40, netPay: 60 }))).toBe(false);
  });
  it("is found under its pay date, the latest first", () =>
    expect(
      byPayDate([
        statement({ payDate: "2026-12-01" }),
        statement({ driverName: "Zed" }),
        statement({ driverName: "Bo" }),
      ]).map(({ day, statements }) => [day, ...statements.map((s) => s.driverName)]),
    ).toEqual([
      ["2026-12-22", "Bo", "Zed"],
      ["2026-12-01", "Ana"],
    ]));
});
it("knows which adjustments take from pay", () => {
  expect(effect({ kind: "bonus", amount: 5 })).toBe(5);
  expect(effect({ kind: "advance", amount: 5 })).toBe(-5);
});
