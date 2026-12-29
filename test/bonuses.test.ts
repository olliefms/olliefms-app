import { describe, expect, it } from "vitest";
import {
  draftOf,
  forSays,
  goalSays,
  isBonus,
  lacks,
  mustSays,
  NEW_RULES,
  nextKey,
  noteSays,
  periodOf,
  resultSays,
  rulesFrom,
  spanSays,
  spansOf,
  understood,
  type Worked,
} from "../src/pay/bonuses.js";

const step = (goal: string, rate: string) => ({ key: nextKey(), goal, rate });
const extra = (measure: "on_time_percent" | "speeding_events", ...steps: [string, string][]) => ({
  ...draftOf(NEW_RULES),
  extras: [
    {
      key: nextKey(),
      measure,
      basis: "amount" as const,
      steps: steps.map(([goal, rate]) => step(goal, rate)),
    },
  ],
});

describe("bonus rules", () => {
  it("come back from the form as they went in", () => {
    const rules = {
      ...NEW_RULES,
      who: { classifications: null, driverIds: ["d1"], fleetIds: null, minDaysEmployed: 90 },
      musts: [{ measure: "preventable_accidents" as const, goal: 0 }],
      base: { basis: "per_mile" as const, rate: 0.02 },
      extras: [
        {
          measure: "on_time_percent" as const,
          basis: "per_mile" as const,
          steps: [{ goal: 95, rate: 0.01 }],
        },
      ],
      maxAmount: 1000,
    };
    expect(rulesFrom(draftOf(rules), "quarter")).toEqual(rules);
  });
  it("keep how far back a requirement looks", () => {
    const musts = [
      { measure: "preventable_accidents" as const, goal: 0, days: 90 },
      { measure: "preventable_accidents" as const, goal: 1, days: 365 },
      { measure: "miles" as const, goal: 1000, days: null },
    ];
    const rules = { ...NEW_RULES, base: { basis: "per_mile" as const, rate: 0.05 }, musts };
    expect(understood(rules)).toBe(true);
    // An older server refuses days, so none are sent where none are asked.
    expect(rulesFrom(draftOf(rules), "pay_period").musts).toEqual([
      musts[0],
      musts[1],
      { measure: "miles", goal: 1000 },
    ]);
    expect(goalSays("preventable_accidents", 0, 90)).toBe("No preventable accidents in 90 days");
    expect(lacks(draftOf(rules), "pay_period")).toBeUndefined();
    const twice = { ...rules, musts: [musts[0], musts[0]] as typeof musts };
    expect(lacks(draftOf(twice), "pay_period")).toMatch(/twice/);
  });
  it("can't use monthly scores in a pay period", () => {
    const draft = draftOf({ ...NEW_RULES, musts: [{ measure: "fuel_mpg", goal: 7 }] });
    expect(lacks(draft, "month")).toBeUndefined();
    expect(lacks(draft, "pay_period")).toMatch(/by the month/);
  });
  it("pay more for a harder goal, whichever way the measure counts", () => {
    expect(lacks(extra("on_time_percent", ["95", "10"], ["98", "20"]), "month")).toBeUndefined();
    expect(lacks(extra("on_time_percent", ["98", "10"], ["95", "20"]), "month")).toMatch(/harder goal/);
    expect(lacks(extra("speeding_events", ["5", "10"], ["0", "20"]), "month")).toBeUndefined();
    expect(lacks(extra("speeding_events", ["0", "10"], ["5", "20"]), "month")).toMatch(/harder goal/);
  });
  it("come back whole when paid by the event, or in steps", () => {
    const event = {
      ...NEW_RULES,
      who: { ...NEW_RULES.who, fleetIds: ["f1"] },
      base: null,
      event: { on: "clean_inspection" as const, amount: 50, levels: [{ level: 1, amount: 100 }] },
    };
    expect(rulesFrom(draftOf(event), "event")).toEqual(event);
    expect(understood(event)).toBe(true);
    const steps = {
      ...NEW_RULES,
      extras: [
        {
          measure: "safety_score" as const,
          basis: "amount" as const,
          steps: [
            { goal: 80, rate: 10 },
            { goal: 90, rate: 20 },
          ],
        },
      ],
    };
    expect(rulesFrom(draftOf(steps), "month")).toEqual(steps);
  });
  it("can't be edited when a newer server knows more of them, and still read well", () => {
    expect(understood(NEW_RULES)).toBe(true);
    expect(understood({ ...NEW_RULES, payPlanIds: ["p1"] } as typeof NEW_RULES)).toBe(false);
    // Pay plans have no box in the form, and are given back as they were.
    for (const payPlanIds of [null, ["p1"]]) {
      const rules = { ...NEW_RULES, who: { ...NEW_RULES.who, payPlanIds } };
      expect(rulesFrom(draftOf(rules), "month").who.payPlanIds).toEqual(payPlanIds);
      expect(understood(rules)).toBe(true);
    }
    const newer = "lane_departures" as "miles";
    expect(understood({ ...NEW_RULES, musts: [{ measure: newer, goal: 5 }] })).toBe(false);
    expect(goalSays(newer, 5)).toBe("Lane departures 5 or more");
  });
  it("need something to pay, and installments on days of their own", () => {
    expect(lacks({ ...draftOf(NEW_RULES), basis: "", extras: [] }, "month")).toBeTruthy();
    const hired = { ...draftOf(NEW_RULES), on: "hired" as const };
    expect(lacks({ ...hired, parts: [] }, "event")).toMatch(/installment/);
    expect(lacks({ ...hired, parts: [step("30", "5"), step("30", "6")] }, "event")).toMatch(/different days/);
  });
});

describe("bonus words", () => {
  it("name the period", () => {
    expect(periodOf("quarter", "2026-12-26")).toEqual({ from: "2026-10-01", to: "2026-12-31" });
    expect(periodOf("month", "2026-01-31", -1)).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(periodOf("year", "2026-05-05", 1)).toEqual({ from: "2027-01-01", to: "2027-12-31" });
    expect(spanSays(periodOf("month", "2026-12-26"), "2026-12-26")).toBe("December 2026");
  });
  it("list a program's own periods, the newest first", () => {
    const from = (spans: { from: string }[]) => spans.map((span) => span.from);
    const quarter = { period: "quarter" as const, startsOn: "2026-04-01" };
    expect(from(spansOf({ ...quarter, endsOn: "2026-09-30" }, "2026-12-26"))).toEqual([
      "2026-07-01",
      "2026-04-01",
    ]);
    expect(from(spansOf({ ...quarter, startsOn: "2027-01-01", endsOn: null }, "2026-12-26"))).toEqual([
      "2027-01-01",
    ]);
    expect(from(spansOf({ period: "event", startsOn: "2025-06-01", endsOn: null }, "2026-01-05"))).toEqual([
      "2026-01-01",
      "2025-01-01",
    ]);
  });
  it("say goals, results and events", () => {
    expect(goalSays("preventable_accidents", 0)).toBe("No preventable accidents");
    expect(goalSays("on_time_percent", 95)).toBe("On time 95% or more");
    expect(
      resultSays({
        measure: "on_time_percent",
        days: null,
        value: 96,
        good: 24,
        of: 25,
        against: [],
        excused: [],
      }),
    ).toBe("96% (24 of 25)");
    expect(forSays({ on: "anniversary", day: "2026-12-01", about: "1" })).toBe("Work anniversary, 1 year");
    expect(forSays({ on: "clean_inspection", day: "2026-12-01", about: "0a" })).toBe(
      "Clean roadside inspection",
    );
  });
  it("say from when a driver is clear again, and that a period was cut", () => {
    const must = { measure: "preventable_accidents" as const, goal: 0, days: 90, met: false };
    const clear = { ...must, clearOn: "2026-12-30" };
    expect(mustSays(clear, undefined, true, "2026-12-01")).toBe("Missed, clear Wed, Dec 30");
    // Too many is too many, however long the period still runs.
    expect(mustSays({ ...must, clearOn: null }, undefined, false, "2026-12-01")).toBe("Missed");
    const miles = { measure: "miles" as const, goal: 2500, days: null, met: false, clearOn: null };
    const now = {
      measure: miles.measure,
      days: null,
      value: 1200,
      good: null,
      of: null,
      against: [],
      excused: [],
    };
    expect(mustSays(miles, now, false, "2026-12-01")).toBe("Not yet: 1,200");
    expect(mustSays(miles, now, true, "2026-12-01")).toBe("Missed: 1,200");
    expect(noteSays({ cut: { days: 3, of: 7 }, capped: false } as Worked)).toBe("Only 3 of 7 days count.");
    // From a server that knows of neither.
    expect(noteSays({ capped: false } as Worked)).toBeUndefined();
  });
  it("tell a bonus from other lines", () => {
    expect(isBonus(null)).toBe(false);
    expect(isBonus({ method: "per_mile" })).toBe(false);
    expect(isBonus({ bonus: { result: {} } })).toBe(true);
  });
});
