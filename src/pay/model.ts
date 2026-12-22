import type { Body, Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import { dayFull } from "../time.js";
import type { Tone } from "../trips/model.js";

export type Statement = Result<"settlements.get">;
export type Line = Statement["lines"][number];
export type Adjustment = Result<"payAdjustments.get">;
export type Deduction = Result<"payDeductions.list">["items"][number];
export type Escrow = Result<"escrowAccounts.get">;
export type Schedule = NonNullable<Result<"settings.paySchedule.get">["paySchedule"]>;
type Trip = Result<"trips.get">;
type Shared = NonNullable<Trip["loadRevenue"]>[number];
/** How a trip's pay was worked out. The bill behind percent pay comes with it on a statement. */
export type TripPay = NonNullable<Trip["pay"]>[number] & { loadRevenue?: Shared[] };
export type Rates = NonNullable<Trip["payRates"]>;
export type RateName = keyof Rates;
export type Method = NonNullable<Rates["payMethod"]>;

export const STATUS: Record<Statement["status"], string> = {
  draft: "Draft",
  approved: "Approved",
  paid: "Paid",
};
export const PAID_BY: Record<NonNullable<Statement["payment"]>["method"], string> = {
  ach: "ACH",
  check: "Check",
  cash: "Cash",
  card: "Card",
  other: "Another way",
};
export const ADJUSTS: Record<Adjustment["kind"], string> = {
  bonus: "Bonus",
  other_earning: "Other pay",
  escrow_withdrawal: "Paid out of escrow",
  advance: "Advance, taken back",
  chargeback: "Chargeback",
  other_deduction: "Other deduction",
};
const ADDS: Adjustment["kind"][] = ["bonus", "other_earning", "escrow_withdrawal"];
/** What an adjustment does to pay: added, or taken when below nothing. */
export const effect = ({ kind, amount }: Pick<Adjustment, "kind" | "amount">): number =>
  ADDS.includes(kind) ? amount : -amount;

export const TAKES: Record<Deduction["kind"], string> = {
  insurance: "Insurance",
  eld: "Logging device",
  truck_lease: "Truck lease",
  trailer_rent: "Trailer rent",
  plates_permits: "Plates and permits",
  loan: "Loan",
  escrow_deposit: "Escrow deposit",
  other: "Other",
};
export const HOW_OFTEN: Record<Deduction["frequency"], string> = {
  every_statement: "Every statement",
  monthly: "Once a month",
};
export const PERIODS: Record<Schedule["frequency"], string> = {
  weekly: "Every week",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month, to the 15th and to its end",
  monthly: "Every month",
};
export const METHODS: Record<Method, string> = {
  per_mile: "By the mile",
  percent: "A percentage of the load",
  hourly: "By the hour",
  flat: "A flat amount for each trip",
};

type Unit = "dollars" | "percent" | "minutes";
export const RATES: Record<Exclude<RateName, "payMethod">, { label: string; unit: Unit; most: number }> = {
  loadedRatePerMile: { label: "Per loaded mile", unit: "dollars", most: 9999.9999 },
  deadheadRatePerMile: { label: "Per empty mile", unit: "dollars", most: 9999.9999 },
  flatPerTrip: { label: "For each trip", unit: "dollars", most: 9999.9999 },
  hourlyRate: { label: "Per hour", unit: "dollars", most: 9999.9999 },
  revenuePercent: { label: "Of the line haul", unit: "percent", most: 100 },
  fuelSurchargePercent: { label: "Of the fuel surcharge", unit: "percent", most: 100 },
  accessorialPercent: { label: "Of detention and other extras", unit: "percent", most: 100 },
  extraStopFee: { label: "Each stop past the first two", unit: "dollars", most: 9999.9999 },
  detentionRatePerHour: { label: "Detention, per hour", unit: "dollars", most: 9999.9999 },
  freeDwellMinutes: { label: "Free time before detention", unit: "minutes", most: 10_080 },
  lateGraceMinutes: { label: "Late by this still earns detention", unit: "minutes", most: 1440 },
  tonuPay: { label: "Truck ordered, not used", unit: "dollars", most: 9999.9999 },
};
export type Rate = keyof typeof RATES;
const WAITING: Rate[] = ["extraStopFee", "detentionRatePerHour", "freeDwellMinutes", "lateGraceMinutes"];
/** The rates that count under each way of paying. */
export const USED: Record<Method, Rate[]> = {
  per_mile: ["loadedRatePerMile", "deadheadRatePerMile", ...WAITING, "tonuPay"],
  flat: ["flatPerTrip", ...WAITING, "tonuPay"],
  hourly: ["hourlyRate", "tonuPay"],
  percent: ["revenuePercent", "fuelSurchargePercent", "accessorialPercent"],
};

const DOLLARS = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
/** A rate as it is kept, which can be to a hundredth of a cent. */
export const rateSays = (name: Rate, value: number): string =>
  ({
    dollars: DOLLARS.format(value),
    percent: `${NUMBER.format(value)}%`,
    minutes: `${NUMBER.format(value)} min`,
  })[RATES[name].unit];

export const isTripPay = (detail: Line["detail"]): detail is Line["detail"] & TripPay =>
  !!detail && "method" in detail && "rates" in detail;

/** What a trip's pay is made of, one row for each part that counts. */
export function parts(pay: TripPay): { label: string; amount: number | null }[] {
  const rate = (name: Rate) => {
    const value = pay.rates[name]?.value;
    return typeof value === "number" ? ` at ${rateSays(name, value)}` : ", no rate set";
  };
  const miles = (count: number | null) => (count === null ? "Miles not entered" : NUMBER.format(count));
  const rows: { label: string; amount: number | null }[] = [];
  const add = (label: string, amount: number | null) => {
    if (amount !== 0) rows.push({ label, amount });
  };
  add(
    pay.loaded.miles === null
      ? "Loaded miles not entered"
      : `${miles(pay.loaded.miles)} loaded miles${rate("loadedRatePerMile")}`,
    pay.loaded.amount,
  );
  add(
    pay.deadhead.miles === null
      ? "Empty miles not entered"
      : `${miles(pay.deadhead.miles)} empty miles${rate("deadheadRatePerMile")}`,
    pay.deadhead.amount,
  );
  add(`The trip${rate("flatPerTrip")}`, pay.flat.amount);
  add(
    pay.hourly.hours === null
      ? "Hours not known"
      : `${NUMBER.format(pay.hourly.hours)} hours${rate("hourlyRate")}`,
    pay.hourly.amount,
  );
  add(
    `${pay.extraStops.count} extra stop${pay.extraStops.count === 1 ? "" : "s"}${rate("extraStopFee")}`,
    pay.extraStops.amount,
  );
  add(
    pay.detention.minutes === null
      ? "Detention, its free or late time not set"
      : `${NUMBER.format(pay.detention.minutes)} min of detention${rate("detentionRatePerHour")} an hour`,
    pay.detention.amount,
  );
  add(`Truck ordered, not used${pay.tonu.amount === null ? ", no rate set" : ""}`, pay.tonu.amount);
  if (pay.method === "percent") add("Percentage of the loads", pay.percent.amount);
  return rows;
}

/** The bill behind percent pay: the driver's share of each part of each load. */
export function sharedLoads(pay: TripPay): { load: string; share: string; rows: string[] }[] {
  if (pay.method !== "percent") return [];
  return (pay.loadRevenue ?? []).map((load) => ({
    load: load.loadNumber,
    share:
      load.share === null
        ? "This trip's share isn't known until every trip that carried it has its loaded miles"
        : load.share === 1
          ? ""
          : `This trip carried ${NUMBER.format(load.share * 100)}% of it`,
    rows: (
      [
        ["revenue", "revenuePercent", "line haul"],
        ["fuelSurcharge", "fuelSurchargePercent", "fuel surcharge"],
        ["accessorial", "accessorialPercent", "extras"],
      ] as const
    ).flatMap(([part, name, words]) => {
      if (!load[part]) return [];
      const value = pay.rates[name]?.value;
      return [
        `${typeof value === "number" ? `${NUMBER.format(value)}%` : "No percentage set"} of ${money(load[part])} ${words}`,
      ];
    }),
  }));
}

export interface Lacks {
  rates: Rate[];
  miles: ("loadedMiles" | "deadheadMiles")[];
  hours: boolean;
  /** Another trip that carried the same load has no loaded miles. */
  others: boolean;
}
/** What keeps a trip's pay from being worked out. */
export function lacks(pay: TripPay): Lacks {
  const none = (name: Rate) => typeof pay.rates[name]?.value !== "number";
  const rates = new Set<Rate>();
  const need = (...names: Rate[]) => {
    for (const name of names) if (none(name)) rates.add(name);
  };
  const miles = new Set<Lacks["miles"][number]>();
  let others = false;
  if (pay.loaded.amount === null) {
    if (pay.loaded.miles === null) miles.add("loadedMiles");
    need("loadedRatePerMile");
  }
  if (pay.deadhead.amount === null) {
    if (pay.deadhead.miles === null) miles.add("deadheadMiles");
    need("deadheadRatePerMile");
  }
  if (pay.extraStops.amount === null) need("extraStopFee");
  if (pay.detention.amount === null) {
    if (pay.detention.minutes === null) need("freeDwellMinutes", "lateGraceMinutes");
    need("detentionRatePerHour");
  }
  if (pay.tonu.amount === null) need("tonuPay");
  if (pay.flat.amount === null) need("flatPerTrip");
  if (pay.hourly.amount === null) need("hourlyRate");
  if (pay.percent.amount === null) {
    const { loadRevenue } = pay;
    const counts = (part: "revenue" | "fuelSurcharge" | "accessorial") =>
      !loadRevenue || loadRevenue.some((load) => load[part] && load.share !== 0);
    if (counts("revenue")) need("revenuePercent");
    if (counts("fuelSurcharge")) need("fuelSurchargePercent");
    if (counts("accessorial")) need("accessorialPercent");
    if (pay.percent.loads.some(({ share }) => share === null)) {
      if (pay.loaded.miles === null) miles.add("loadedMiles");
      else others = true;
    }
  }
  return {
    rates: [...rates],
    miles: [...miles],
    hours: pay.hourly.amount === null && pay.hourly.hours === null,
    others,
  };
}

/** A statement's lines under the headings a driver looks for them by. */
export function grouped(lines: Line[]) {
  return [
    { title: "Trips", lines: lines.filter(({ kind }) => kind === "trip_pay") },
    {
      title: "Added",
      lines: lines.filter(({ kind, amount }) => kind !== "trip_pay" && (amount ?? 0) >= 0),
    },
    {
      title: "Taken off",
      lines: lines.filter(({ kind, amount }) => kind !== "trip_pay" && (amount ?? 0) < 0),
    },
  ].filter((group) => group.lines.length);
}

export const periodSays = (
  { periodStart, periodEnd }: Pick<Statement, "periodStart" | "periodEnd">,
  today: string,
): string =>
  periodStart === periodEnd
    ? dayFull(periodStart, today)
    : `${dayFull(periodStart, today)} to ${dayFull(periodEnd, today)}`;

export const nameSays = (statement: Pick<Statement, "number" | "driverName">): string =>
  statement.number ? `${statement.number}, ${statement.driverName}` : `${statement.driverName}'s draft`;

/** Where a statement stands, and whether it waits for somebody. */
export function statementSays(statement: Statement, today: string): { title: string; tone: Tone } {
  const { status, payDate, payment, netPay } = statement;
  const missing = new Set(statement.incompleteTripIds).size;
  if (status === "draft")
    return missing
      ? { title: `${missing} trip${missing === 1 ? "'s" : "s'"} pay isn't known`, tone: "bad" }
      : { title: "To check and approve", tone: "watch" };
  if (payment)
    return { title: `Paid ${dayFull(payment.paidOn, today)}, ${PAID_BY[payment.method]}`, tone: "good" };
  if (!netPay) return { title: "Approved, nothing to pay", tone: "quiet" };
  if (payDate < today) return { title: `Was to be paid ${dayFull(payDate, today)}`, tone: "bad" };
  if (payDate === today) return { title: "To be paid today", tone: "watch" };
  return { title: `To be paid ${dayFull(payDate, today)}`, tone: "quiet" };
}

const lineOf = ({ itemKey, tripId, expenseId, adjustmentId, deductionId, amount, occurredOn }: Line) => [
  itemKey ?? tripId ?? expenseId ?? adjustmentId ?? deductionId,
  amount,
  occurredOn,
];
/** Whether a statement still says what somebody looked at before they approved it. */
export const sameStatement = (a: Statement, b: Statement): boolean =>
  JSON.stringify([a.status, a.netPay, a.periodStart, a.periodEnd, a.payDate, a.lines.map(lineOf)]) ===
  JSON.stringify([b.status, b.netPay, b.periodStart, b.periodEnd, b.payDate, b.lines.map(lineOf)]);

/** Whether two readings of a statement come to the same, whatever became of it between them. */
export const sameSums = (a: Statement, b: Statement): boolean =>
  a.netPay === b.netPay &&
  a.earnings === b.earnings &&
  a.deductions === b.deductions &&
  a.payDate === b.payDate;

/** Whether a trip already holds what somebody is about to fill in: none of it, all of it, or something else. */
export function filledIn(
  trip: Pick<Trip, "loadedMiles" | "deadheadMiles" | "payRates" | "pay">,
  body: Body<"trips.update">,
  driverId: string,
): "no" | "yes" | "otherwise" {
  const pairs: [unknown, unknown][] = [];
  if (body.loadedMiles !== undefined) pairs.push([trip.loadedMiles, body.loadedMiles]);
  if (body.deadheadMiles !== undefined) pairs.push([trip.deadheadMiles, body.deadheadMiles]);
  for (const [name, value] of Object.entries(body.payRates ?? {}))
    pairs.push([trip.payRates?.[name as RateName], value]);
  for (const { hours } of body.paidHours ?? [])
    pairs.push([trip.pay?.find((one) => one.driverId === driverId)?.hourly.hours, hours]);
  if (pairs.every(([now]) => now === null || now === undefined)) return "no";
  return pairs.every(([now, asked]) => now === asked) ? "yes" : "otherwise";
}

/** Statements under the day they are paid, the latest first. */
export function byPayDate(statements: Statement[]): { day: string; statements: Statement[] }[] {
  const days = new Map<string, Statement[]>();
  for (const statement of statements)
    days.set(statement.payDate, [...(days.get(statement.payDate) ?? []), statement]);
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, theirs]) => ({
      day,
      statements: theirs.sort((a, b) => a.driverName.localeCompare(b.driverName)),
    }));
}

export const scheduleSays = (schedule: Schedule): string =>
  `${PERIODS[schedule.frequency]}, paid ${
    schedule.payDayOffsetDays === 0
      ? "the day it ends"
      : `${schedule.payDayOffsetDays} day${schedule.payDayOffsetDays === 1 ? "" : "s"} after it ends`
  }`;

/** Why a run left a driver out. */
export const SKIPPED: Record<string, string> = {
  "pay-schedule-missing": "no pay schedule is set for them",
  "settlement-period": "a statement for that period or a later one is approved already",
};
