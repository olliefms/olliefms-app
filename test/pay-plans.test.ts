import { describe, expect, it } from "vitest";
import { effects, fundingBody, hasFunding, termsDraft } from "../src/pay/perDiem.js";
import { type Effect, effectSays, losesDays, type PayPlan, paidSays, planOf } from "../src/pay/plans.js";

const plan = (id: string, more: Partial<PayPlan> = {}) =>
  ({ id, name: id, isDefault: false, archived: false, ...more }) as PayPlan;
const plans = [plan("company", { isDefault: true }), plan("reefer"), plan("own")];
const fleets = [
  { id: "f1", payPlanId: "reefer" },
  { id: "f2", payPlanId: null },
] as never;

const sums = (more: object = {}) => ({
  payRates: { payMethod: "per_mile", loadedRatePerMile: 0.6 },
  paySchedule: null,
  perDiem: { method: "none" },
  minimumPay: null,
  ...more,
});
const effect = (changed: Effect["changed"], before: object, after: object) =>
  ({ driverId: "d", name: "Dana", changed, before: sums(before), after: sums(after) }) as unknown as Effect;

describe("pay plans", () => {
  it("pay by the driver's own, else their fleet's, else the company's", () => {
    expect(planOf({ payPlanId: "own", fleetId: "f1" }, fleets, plans)?.id).toBe("own");
    expect(planOf({ payPlanId: null, fleetId: "f1" }, fleets, plans)?.id).toBe("reefer");
    expect(planOf({ payPlanId: null, fleetId: "f2" }, fleets, plans)?.id).toBe("company");
    expect(planOf({ payPlanId: null, fleetId: null }, fleets, plans)?.id).toBe("company");
    // Whoever may not see a driver's plan is sent none.
    expect(planOf({ fleetId: null }, fleets, plans)).toBeUndefined();
    // Nobody can tell without the fleet, which may name another.
    expect(planOf({ payPlanId: null, fleetId: "f9" }, fleets, plans)).toBeUndefined();
    expect(planOf({ payPlanId: null, fleetId: "f1" }, undefined, plans)).toBeUndefined();
  });

  it("say how they pay", () => {
    expect(paidSays({ payMethod: "per_mile", loadedRatePerMile: 0.62 } as never)).toBe("Per mile, $0.62");
    expect(paidSays({ payMethod: "percent", revenuePercent: 27 } as never)).toBe("Percentage of load, 27%");
    expect(paidSays({ payMethod: "hourly" } as never)).toBe("Hourly, no rate set");
    expect(paidSays(undefined)).toBe("");
  });

  it("say what a change does to a driver's pay", () => {
    const rates = { payRates: { payMethod: "per_mile", loadedRatePerMile: 0.7 } };
    expect(effectSays(effect(["payRates"], {}, rates))).toEqual(["Per loaded mile: $0.60 → $0.70"]);
    expect(
      effectSays(effect(["payRates"], {}, { payRates: { payMethod: "hourly", hourlyRate: 28 } })),
    ).toEqual(["Paid: Per mile, $0.60 → Hourly, $28.00"]);
    expect(
      effectSays(effect(["payRates"], {}, { payRates: { ...sums().payRates, hourlyRate: 20 } })),
    ).toEqual(["Rates not in use"]);
    const weekly = { paySchedule: { frequency: "weekly", anchor: "2026-12-07", payDayOffsetDays: 5 } };
    expect(effectSays(effect(["paySchedule"], {}, weekly))).toEqual([
      "Pay schedule: Not set → Weekly, paid 5 days after it ends",
    ]);
    const later = { paySchedule: { ...weekly.paySchedule, anchor: "2026-12-09" } };
    expect(effectSays(effect(["paySchedule"], weekly, later))).toEqual(["Pay schedule"]);
  });

  it("warn when days away would go unpaid", () => {
    const on = { perDiem: { method: "per_day", dailyAmount: 80, funding: "on_top" } };
    const lower = { perDiem: { ...on.perDiem, funding: "lower_rate", wagePercent: 80 } };
    expect(effectSays(effect(["perDiem"], {}, lower))).toEqual([
      "Per diem: Not paid → $80.00 per day",
      "Trip pay: Full rates → 80% of rates, per diem on top",
    ]);
    expect(effectSays(effect(["perDiem"], on, { perDiem: { ...on.perDiem, homeMiles: 50 } }))).toEqual([
      "Per diem terms",
    ]);
    expect(losesDays([effect(["perDiem"], on, {})])).toBe(true);
    expect(losesDays([effect(["perDiem"], {}, on)])).toBe(false);
    expect(effectSays(effect(["perDiem"], on, {}))).toEqual(["Per diem: $80.00 per day → Not paid"]);
  });

  it("warns about boxes left to the company as about its own", () => {
    const empty = { method: "", funding: "", wagePercent: "", driversChoose: "", joined: "", startsOn: "" };
    const of = (from: object, now: object, above: object, method: "per_day" | "none" = "per_day") =>
      effects({ ...empty, ...from }, { ...empty, ...from, ...now }, method, {
        on: true,
        funding: "on_top",
        above,
      });
    const alone = { funding: "on_top", driversChoose: false } as const;
    expect(of({}, { driversChoose: "true" }, alone).loses).toMatch(/haven't joined lose/);
    expect(of({}, {}, alone)).toEqual({ notes: [] });
    expect(of({ driversChoose: "false" }, { driversChoose: "" }, { driversChoose: true }).loses).toMatch(
      /lose/,
    );
    expect(of({ driversChoose: "true" }, { driversChoose: "" }, alone).notes[0]).toMatch(/from today/);
    const own = { funding: "lower_rate", wagePercent: "80" };
    const ninety = { funding: "lower_rate", wagePercent: 90 } as const;
    expect(of(own, { funding: "" }, ninety).notes[0]).toMatch(/Trip pay changes/);
    expect(of(own, { funding: "" }, { ...ninety, wagePercent: 80 }).notes).toEqual([]);
    expect(of({}, { method: "none" }, alone, "none").loses).toMatch(/won't be paid/);
  });

  it("can take the funding back to the company's", () => {
    const terms = {
      own: { funding: "lower_rate", wagePercent: 80, driversChoose: true },
      effective: { funding: "lower_rate", wagePercent: 80, driversChoose: true },
    } as never;
    expect(hasFunding(terms)).toBe(true);
    const was = termsDraft(terms);
    expect(fundingBody(was, { ...was, funding: "", driversChoose: "" }, "per_day")).toMatchObject({
      funding: null,
      // Or the plan's percent would count for the company's way.
      wagePercent: null,
      driversChoose: null,
    });
  });
});
