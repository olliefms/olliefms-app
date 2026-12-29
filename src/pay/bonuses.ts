import type { Body, Result } from "@olliefms/sdk";
import { CLASSED } from "../fleet/model.js";
import { money } from "../loads/model.js";
import { addDays, dayFull, days } from "../time.js";

export type Program = Result<"bonusPrograms.list">["items"][number];
export type Review = Result<"bonusAwards.review">["items"][number];
export type Award = NonNullable<Review["award"]>;
export type Standing = Result<"drivers.bonuses">;
export type Worked = Standing["waiting"][number]["result"];
export type Measured = Worked["measured"][number];
export type Item = Measured["against"][number];
export type Missing = Worked["waiting"][number];
export type Measure = Measured["measure"];
export type Period = Program["period"];
export type Basis = "per_mile" | "amount" | "percent";
type Classed = keyof typeof CLASSED;
type Installment = { days: number; amount: number };
export type EventRule =
  | { on: "clean_inspection"; amount: number; levels: { level: number; amount: number }[] }
  | { on: "anniversary"; amount: number; perYear: boolean }
  | { on: "hired" | "referral"; installments: Installment[] };
/** A program's rules, every field given, as the server answers them. */
export interface Rules {
  who: {
    classifications: Classed[] | null;
    driverIds: string[] | null;
    fleetIds: string[] | null;
    /** Not from a server older than pay plans. The form has no box for them and gives them back as they were. */
    payPlanIds?: string[] | null;
    minDaysEmployed: number | null;
  };
  /** `days`: counted over so many days up to the period's last, not over the period. An older server has none. */
  musts: { measure: Measure; goal: number; days?: number | null }[];
  base: { basis: Basis; rate: number } | null;
  extras: { measure: Measure; basis: Basis; steps: { goal: number; rate: number }[] }[];
  maxAmount: number | null;
  graceMinutes: number;
  paperworkHours: number;
  event: EventRule | null;
}
/** The SDK knows a program's rules as an object only. */
export const rulesOf = (from: { rules?: unknown }): Rules => from.rules as Rules;

export const CATEGORIES: Record<Program["category"], string> = {
  safety: "Safety",
  performance: "Performance",
  fuel: "Fuel",
  inspection: "Inspection",
  referral: "Referral",
  anniversary: "Anniversary",
  sign_on: "Sign-on",
  other: "Other",
};
export const PERIODS: Record<Period, string> = {
  pay_period: "Each pay period",
  month: "Monthly",
  quarter: "Quarterly",
  year: "Yearly",
  event: "Per event",
};
export const EVENTS: Record<EventRule["on"], string> = {
  clean_inspection: "Clean roadside inspection",
  anniversary: "Work anniversary",
  hired: "Sign-on",
  referral: "Driver referral",
};
export const BASES: Record<Basis, string> = {
  per_mile: "$ per mile",
  amount: "$",
  percent: "% of trip pay",
};

type Unit = "%" | "mpg" | "";
/** `most` is for what there should be little of: its goal is a most, every other goal is a least. */
export const MEASURES: Record<Measure, { label: string; unit: Unit; most?: true }> = {
  on_time_percent: { label: "On time", unit: "%" },
  paperwork_percent: { label: "Paperwork on time", unit: "%" },
  inspections_percent: { label: "Inspection reports", unit: "%" },
  miles: { label: "Miles", unit: "" },
  trips: { label: "Trips", unit: "" },
  loads: { label: "Loads", unit: "" },
  preventable_accidents: { label: "Preventable accidents", unit: "", most: true },
  violations: { label: "Violations", unit: "", most: true },
  failed_inspections: { label: "Failed inspections", unit: "", most: true },
  complaints: { label: "Complaints", unit: "", most: true },
  clean_inspections: { label: "Clean inspections", unit: "" },
  fuel_mpg: { label: "Fuel economy", unit: "mpg" },
  idle_percent: { label: "Idling", unit: "%", most: true },
  speeding_events: { label: "Speeding events", unit: "", most: true },
  hard_braking_events: { label: "Hard braking", unit: "", most: true },
  safety_score: { label: "Safety score", unit: "" },
};
/** What the safety record counts: only these can look back further than the period. */
export const RECORDED: ReadonlySet<Measure> = new Set<Measure>([
  "preventable_accidents",
  "violations",
  "failed_inspections",
  "complaints",
  "clean_inspections",
]);
/** Scores typed in by the month say nothing of a pay period. */
const MONTHLY: ReadonlySet<Measure> = new Set<Measure>([
  "fuel_mpg",
  "idle_percent",
  "speeding_events",
  "hard_braking_events",
  "safety_score",
]);
export const measuredIn = (measure: Measure, period: Period) =>
  period !== "pay_period" || !MONTHLY.has(measure);
/** A measure by its name, also one that only a newer server knows. */
export const measureOf = (measure: Measure): { label: string; unit: Unit; most?: true } =>
  MEASURES[measure] ?? { label: wordsOf(measure), unit: "" };
const wordsOf = (name: string) => `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("_", " ")}`;
const eventOf = (on: EventRule["on"]) => EVENTS[on] ?? wordsOf(on);
const plain = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 2 });
export const valueSays = (measure: Measure, value: number | null): string => {
  if (value === null) return "None yet";
  const { unit } = measureOf(measure);
  return `${plain(value)}${unit === "%" ? "%" : unit && ` ${unit}`}`;
};
export const goalSays = (measure: Measure, goal: number, back?: number | null): string =>
  `${
    measureOf(measure).most
      ? goal === 0
        ? `No ${measureOf(measure).label.toLowerCase()}`
        : `${measureOf(measure).label} ${valueSays(measure, goal)} or less`
      : `${measureOf(measure).label} ${valueSays(measure, goal)} or more`
  }${back ? ` in ${days(back)}` : ""}`;
/** A rate a mile can be a fraction of a cent. */
const perMile = (rate: number) =>
  `$${rate.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
export const paySays = (basis: Basis, rate: number): string =>
  basis === "per_mile"
    ? `${perMile(rate)} per mile`
    : basis === "percent"
      ? `${plain(rate)}% of trip pay`
      : money(rate);

const installments = (all: Installment[]) =>
  all.map(({ days: count, amount }) => `${money(amount)} after ${days(count)}`).join(", ");
export function eventSays(event: EventRule): string {
  if (event.on === "clean_inspection")
    return [
      `${money(event.amount)} each`,
      ...event.levels.map(({ level, amount }) => `level ${level}: ${money(amount)}`),
    ].join(", ");
  if (event.on === "anniversary")
    return event.perYear ? `${money(event.amount)} for each year worked` : `${money(event.amount)} a year`;
  return installments(event.installments ?? []);
}

/** What a program asks and pays, a name and a value to a line. */
export function ruleLines(
  rules: Rules,
  names: { fleet: (id: string) => string; plan: (id: string) => string; driver: (id: string) => string },
): [name: string, value: string][] {
  const { who, musts, base, extras, maxAmount, event } = rules;
  const list = (ids: string[], name: (id: string) => string) =>
    ids.length > 5 ? `${ids.length} chosen` : ids.map(name).join(", ");
  return [
    ["For", who.classifications ? who.classifications.map((one) => CLASSED[one]).join(", ") : "Any driver"],
    ...(who.fleetIds ? [["Fleets", list(who.fleetIds, names.fleet)] as [string, string]] : []),
    ...(who.payPlanIds ? [["Pay plans", list(who.payPlanIds, names.plan)] as [string, string]] : []),
    ...(who.driverIds ? [["Drivers", list(who.driverIds, names.driver)] as [string, string]] : []),
    ...(who.minDaysEmployed
      ? [["Employed", `${days(who.minDaysEmployed)} or more`] as [string, string]]
      : []),
    ...(event ? [[eventOf(event.on), eventSays(event)] as [string, string]] : []),
    ...(musts.length
      ? [
          ["Required", musts.map(({ measure, goal, days }) => goalSays(measure, goal, days)).join("; ")] as [
            string,
            string,
          ],
        ]
      : []),
    ...(base ? [["Pays", paySays(base.basis, base.rate)] as [string, string]] : []),
    ...extras.flatMap(({ measure, basis, steps }) =>
      steps.map(({ goal, rate }): [string, string] => [
        goalSays(measure, goal),
        `${base ? "+ " : ""}${paySays(basis, rate)}`,
      ]),
    ),
    ...(maxAmount ? [["At most", money(maxAmount)] as [string, string]] : []),
    ...(understood(rules) ? [] : [["Other rules", "Not shown in this version"] as [string, string]]),
  ];
}

// ---- periods ----

/** Periods everybody shares. A pay period is each driver's own, which only the server can tell. */
export type Calendar = Exclude<Period, "event" | "pay_period">;
export const byCalendar = (period: Period): period is Calendar => period in MONTHS;
const MONTHS: Record<Calendar, number> = { month: 1, quarter: 3, year: 12 };
const firstOf = (year: number, month: number): string =>
  new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
/** The first and last day of the calendar period a day is in, or of one so many after it. */
export function periodOf(period: Calendar, day: string, after = 0) {
  const months = MONTHS[period];
  const year = Number(day.slice(0, 4));
  const month = Math.floor((Number(day.slice(5, 7)) - 1) / months) * months + after * months;
  return { from: firstOf(year, month), to: addDays(firstOf(year, month + months), -1) };
}
/** "Q1 2027", "January 2027", "2027", or the days. */
export function spanSays({ from, to }: { from: string; to: string }, today: string): string {
  if (from === to) return dayFull(from, today);
  for (const period of ["month", "quarter", "year"] as const) {
    const whole = periodOf(period, from);
    if (whole.from !== from || whole.to !== to) continue;
    if (period === "year") return from.slice(0, 4);
    if (period === "quarter") return `Q${(Number(from.slice(5, 7)) + 2) / 3} ${from.slice(0, 4)}`;
    return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
      new Date(`${from}T12:00:00Z`),
    );
  }
  return `${dayFull(from, today)} to ${dayFull(to, today)}`;
}

export const STATUS: Record<Program["status"], string> = {
  upcoming: "Not started",
  running: "Running",
  ended: "Ended",
};

const MISSING: Record<Missing["for"], string> = {
  trip_open: "trip not closed",
  trip_miles: "trip without miles",
  trip_pay: "trip without pay",
  paperwork: "paperwork not in yet",
  finding: "safety record undecided",
  measure: "no score",
  hire_date: "no hire date",
};
/** What a bonus waits for, each thing once, however many trips lack it. */
export function missingSays({ for: what, tripNumber, measure, month }: Missing): string {
  if (what === "measure" && measure && month)
    return `No ${measureOf(measure).label.toLowerCase()} for ${spanSays(periodOf("month", `${month.slice(0, 7)}-01`), month)}`;
  const words = MISSING[what] ?? wordsOf(what).toLowerCase();
  return tripNumber ? `${tripNumber}: ${words}` : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

/** What came of a measure: "96% (24 of 25)". */
export const resultSays = ({ measure, value, good, of }: Measured): string =>
  `${valueSays(measure, value)}${
    good !== null && of !== null && measureOf(measure).unit === "%" ? ` (${plain(good)} of ${plain(of)})` : ""
  }`;

/** What counted against a driver, or was excused: the thing itself, and how much. */
export function itemSays(measure: Measure, { place, late }: Item): string {
  if (measure === "paperwork_percent")
    return [place, late === null ? "no paperwork" : `paperwork after ${plain(late)} h`]
      .filter(Boolean)
      .join(", ");
  if (measure === "on_time_percent")
    return [place, late !== null && `${plain(late)} min late`].filter(Boolean).join(", ");
  return place ?? "";
}
/** Which of an item's faults the office can excuse. */
export const excusable = (measure: Measure): "on_time" | "paperwork" | undefined =>
  measure === "on_time_percent" ? "on_time" : measure === "paperwork_percent" ? "paperwork" : undefined;

/** What a bonus paid by the event was for. */
export function forSays(event: NonNullable<Worked["event"]>): string {
  const { about } = event;
  const on = event.on as EventRule["on"];
  // An inspection is named by its record.
  if (!about || on === "clean_inspection") return eventOf(on);
  const count = `${about} ${on === "hired" ? "day" : "year"}${about === "1" ? "" : "s"}`;
  if (on === "hired") return `${eventOf(on)}, ${count} after hire`;
  if (on === "anniversary") return `${eventOf(on)}, ${count}`;
  return `${eventOf(on)}, ${about}`;
}

/** Why a bonus comes to nothing, or to less than its parts. */
export function noteSays(result: Worked): string | undefined {
  if (result.notEmployed) return "No longer employed on the last day.";
  if (result.noTrips) return "No trips.";
  const { cut } = result;
  return (
    [cut && `Only ${cut.days} of ${days(cut.of)} count.`, result.capped && "Capped at the program's most."]
      .filter(Boolean)
      .join(" ") || undefined
  );
}
type Must = Worked["musts"][number];
/** Whether a requirement can't be met any more: a count that is too high stays so, all else can still change. */
export const missed = ({ met, measure }: Must, over: boolean): boolean =>
  !met && (over || (measureOf(measure).most === true && measureOf(measure).unit === ""));
/** How a driver stands on what is required, and from when one missed over many days no longer counts. */
export function mustSays(must: Must, now: Measured | undefined, over: boolean, today: string): string {
  const { met, goal, clearOn } = must;
  const count = now && now.value !== null && goal > 0 ? `: ${resultSays(now)}` : "";
  if (met) return `Met${count}`;
  if (!missed(must, over)) return `Not yet${count}`;
  return `Missed${count}${clearOn ? `, clear ${dayFull(clearOn, today)}` : ""}`;
}
/** The shortest look back: the server never counts fewer days than the period has. */
export const SHORTEST: Record<Exclude<Period, "event">, number> = {
  pay_period: 7,
  month: 31,
  quarter: 92,
  year: 366,
};
/** A thing can be measured over the period and over many days, each by itself. */
export const cameTo = ({ measured }: Worked, measure: Measure, back: number | null = null) =>
  measured.find((one) => one.measure === measure && (one.days ?? null) === back);

export const toReview = (all: Review[]) => all.filter(({ status }) => status === "to_review");
export const idOf = ({ programId, driverId, key }: Pick<Review, "programId" | "driverId" | "key">) =>
  `${programId} ${driverId} ${key}`;
export const amountOf = (one: Review): number | null => one.result?.amount ?? null;

// ---- the form ----

/** A form's rules: numbers as they are typed. Every row has a key of its own, so that one taken out takes its words. */
export interface MustRow {
  key: number;
  measure: Measure;
  goal: string;
  /** Blank: over the period. */
  days: string;
}
export interface StepRow {
  key: number;
  goal: string;
  rate: string;
}
export interface ExtraRow {
  key: number;
  measure: Measure;
  basis: Basis;
  steps: StepRow[];
}
export interface RulesDraft {
  classifications: Classed[];
  drivers: string[] | null;
  fleets: string[];
  payPlanIds?: string[] | null | undefined;
  minDaysEmployed: string;
  musts: MustRow[];
  basis: Basis | "";
  rate: string;
  extras: ExtraRow[];
  maxAmount: string;
  graceMinutes: string;
  paperworkHours: string;
  on: EventRule["on"];
  amount: string;
  perYear: boolean;
  /** An inspection level or a day, and its amount. */
  parts: StepRow[];
}
let keys = 0;
export const nextKey = () => {
  keys += 1;
  return keys;
};
const text = (value: number | null | undefined) => (typeof value === "number" ? String(value) : "");
export const ALL_CLASSED = Object.keys(CLASSED) as Classed[];

export const NEW_RULES: Rules = {
  who: { classifications: ["company"], driverIds: null, fleetIds: null, minDaysEmployed: null },
  musts: [],
  base: { basis: "amount", rate: 0 },
  extras: [],
  maxAmount: null,
  graceMinutes: 15,
  paperworkHours: 24,
  event: null,
};
export function draftOf({ who, musts, base, extras, event, ...rules }: Rules): RulesDraft {
  const step = (goal: number, rate: number): StepRow => ({
    key: nextKey(),
    goal: text(goal),
    rate: text(rate),
  });
  return {
    classifications: who.classifications ?? ALL_CLASSED,
    drivers: who.driverIds,
    fleets: who.fleetIds ?? [],
    payPlanIds: who.payPlanIds,
    minDaysEmployed: text(who.minDaysEmployed),
    musts: musts.map(({ measure, goal, days }) => ({
      key: nextKey(),
      measure,
      goal: text(goal),
      days: text(days),
    })),
    basis: base?.basis ?? "",
    rate: base?.rate ? text(base.rate) : "",
    extras: extras.map(({ measure, basis, steps }) => ({
      key: nextKey(),
      measure,
      basis,
      steps: steps.map(({ goal, rate }) => step(goal, rate)),
    })),
    maxAmount: text(rules.maxAmount),
    graceMinutes: text(rules.graceMinutes),
    paperworkHours: text(rules.paperworkHours),
    on: event?.on ?? "clean_inspection",
    amount: event && "amount" in event ? text(event.amount) : "",
    perYear: event?.on === "anniversary" && event.perYear,
    parts:
      event?.on === "clean_inspection"
        ? event.levels.map(({ level, amount }) => step(level, amount))
        : event && "installments" in event
          ? event.installments.map((one) => step(one.days, one.amount))
          : [],
  };
}
/**
 * Whether the form can give these rules back whole. A change replaces all of them, so a rule that only
 * a newer server knows would be lost without a word.
 */
export function understood(rules: Rules): boolean {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value)
              // A server that knows of days says null where there are none; the form leaves them out.
              .filter(([name, one]) => name !== "days" || one !== null)
              .toSorted(([a], [b]) => a.localeCompare(b))
              .map(([name, one]) => [
                name,
                name === "classifications" ? [one].flat().toSorted() : sorted(one),
              ]),
          )
        : value;
  const { event, musts, extras } = rules;
  if ([...musts, ...extras].some(({ measure }) => !(measure in MEASURES))) return false;
  if (extras.some(({ basis }) => !(basis in BASES)) || (event && !(event.on in EVENTS))) return false;
  const again = rulesFrom(draftOf(rules), event ? "event" : "month");
  return JSON.stringify(sorted(again)) === JSON.stringify(sorted(rules));
}
const count = (typed: string) => (typed.trim() ? Number(typed) : null);
export function rulesFrom(draft: RulesDraft, period: Period): Rules {
  const pairs = draft.parts.map(({ goal, rate }) => [Number(goal), Number(rate)] as const);
  const amount = Number(draft.amount);
  const event: EventRule =
    draft.on === "clean_inspection"
      ? { on: draft.on, amount, levels: pairs.map(([level, amount]) => ({ level, amount })) }
      : draft.on === "anniversary"
        ? { on: draft.on, amount, perYear: draft.perYear }
        : { on: draft.on, installments: pairs.map(([days, amount]) => ({ days, amount })) };
  const timed = period !== "event";
  return {
    who: {
      classifications: ALL_CLASSED.every((one) => draft.classifications.includes(one))
        ? null
        : ALL_CLASSED.filter((one) => draft.classifications.includes(one)),
      driverIds: draft.drivers,
      fleetIds: draft.fleets.length ? draft.fleets : null,
      ...(draft.payPlanIds === undefined
        ? {}
        : { payPlanIds: draft.payPlanIds?.length ? draft.payPlanIds : null }),
      minDaysEmployed: count(draft.minDaysEmployed),
    },
    musts: timed
      ? draft.musts.map(({ measure, goal, days }) => ({
          measure,
          goal: Number(goal),
          // Left out when blank: an older server refuses what it doesn't know.
          ...(days.trim() && RECORDED.has(measure) ? { days: Number(days) } : {}),
        }))
      : [],
    base: timed && draft.basis ? { basis: draft.basis, rate: Number(draft.rate) } : null,
    extras: timed
      ? draft.extras.map(({ measure, basis, steps }) => ({
          measure,
          basis,
          steps: steps.map(({ goal, rate }) => ({ goal: Number(goal), rate: Number(rate) })),
        }))
      : [],
    maxAmount: timed ? count(draft.maxAmount) : null,
    graceMinutes: count(draft.graceMinutes) ?? NEW_RULES.graceMinutes,
    paperworkHours: count(draft.paperworkHours) ?? NEW_RULES.paperworkHours,
    event: timed ? null : event,
  };
}
/** The calendar periods a program has had, the newest first; one paid by the event is listed by the year. */
export function spansOf(
  { period, startsOn, endsOn }: { period: Calendar | "event"; startsOn: string; endsOn: string | null },
  today: string,
): { from: string; to: string }[] {
  const by = period === "event" ? "year" : period;
  const last = endsOn && endsOn < today ? endsOn : startsOn > today ? startsOn : today;
  return Array.from({ length: 24 }, (_, i) => periodOf(by, last, -i)).filter(({ to }) => to >= startsOn);
}

/** What a form still lacks that no box of it can say. */
export function lacks(draft: RulesDraft, period: Period): string | undefined {
  if (!draft.classifications.length) return "Choose who it is for.";
  if (draft.drivers && !draft.drivers.length) return "Choose at least one driver.";
  const twice = (typed: string[]) => new Set(typed.map(Number)).size !== typed.length;
  if (period === "event") {
    if (draft.on === "anniversary") return undefined;
    const levels = draft.on === "clean_inspection";
    if (!levels && !draft.parts.length) return "Add an installment.";
    if (twice(draft.parts.map(({ goal }) => goal)))
      return levels ? "Each level can be added once." : "Installments need different days.";
    return undefined;
  }
  const monthly = [...draft.musts, ...draft.extras].find(({ measure }) => !measuredIn(measure, period));
  if (monthly) return `${measureOf(monthly.measure).label} is scored by the month, not the pay period.`;
  const required = draft.musts.map(({ measure, days }) => `${measure} ${Number(days)}`);
  const again = draft.musts.find((_, i) => required.indexOf(required[i] as string) !== i);
  if (again) return `${measureOf(again.measure).label}: required twice over the same days.`;
  for (const { measure, steps } of draft.extras) {
    if (steps.some(({ goal, rate }) => !goal.trim() || !rate.trim())) continue;
    const harder = MEASURES[measure].most ? -1 : 1;
    const sorted = steps
      .map(({ goal, rate }) => ({ goal: Number(goal) * harder, rate: Number(rate) }))
      .sort((a, b) => a.goal - b.goal);
    if (
      sorted.some(
        ({ goal, rate }, i) => i > 0 && (goal === sorted[i - 1]?.goal || rate <= (sorted[i - 1]?.rate ?? 0)),
      )
    )
      return `${MEASURES[measure].label}: a harder goal has to pay more.`;
  }
  return draft.basis || draft.extras.length ? undefined : "Add what it pays.";
}
export type Asked = Body<"bonusPrograms.create">["rules"];
/** Our rules are the server's own, but for lists it wants at least one in. */
export const asked = (rules: Rules): Asked => rules as Asked;

/** How a bonus on a pay statement was worked out. */
export const isBonus = (detail: unknown): detail is { bonus: { result: Worked; reason: string | null } } => {
  const { bonus } = (detail ?? {}) as { bonus?: { result?: unknown } };
  return !!bonus?.result;
};
