import type { Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import { addDays, dayFull, days, daysBetween } from "../time.js";
import type { Tone } from "../trips/model.js";
import { placeName } from "./places.js";

export type Return = Result<"ifta.returns.get">;
export type Figures = Return["draft"];
export type Filing = NonNullable<Return["filed"]>;
export type Warning = Figures["warnings"][number];
export type TripSheet = Result<"ifta.tripSheets.get">;
export type TruckDay = Result<"ifta.truckDays">["items"][number];
export type Miles = Result<"ifta.distance">["items"][number];

// A quarter is named as the server names it: "2026-Q4".

export const quarterOf = (day: string): string =>
  `${day.slice(0, 4)}-Q${Math.ceil(Number(day.slice(5, 7)) / 3)}`;
export const isQuarter = (name: string): boolean => /^20\d\d-Q[1-4]$/.test(name);

/** The first and last day of a quarter. */
export function quarterDays(quarter: string): { from: string; to: string } {
  const year = Number(quarter.slice(0, 4));
  const last = Number(quarter.slice(6)) * 3;
  const month = (n: number) => String(n).padStart(2, "0");
  const next = last === 12 ? `${year + 1}-01-01` : `${year}-${month(last + 1)}-01`;
  return { from: `${year}-${month(last - 2)}-01`, to: addDays(next, -1) };
}
export const quarterBefore = (quarter: string): string => quarterOf(addDays(quarterDays(quarter).from, -1));
/** A quarter and those before it, the latest first. */
export function quartersBack(quarter: string, count: number): string[] {
  const all = [quarter];
  while (all.length < count) all.push(quarterBefore(all.at(-1) ?? quarter));
  return all;
}

/** "Q4 2026" */
export const quarterName = (quarter: string): string => `${quarter.slice(5)} ${quarter.slice(0, 4)}`;
/** "October to December 2026" */
export function quarterMonths(quarter: string): string {
  const { from, to } = quarterDays(quarter);
  const month = (day: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" }).format(new Date(`${day}T12:00:00Z`));
  return `${month(from)} to ${month(to)} ${quarter.slice(0, 4)}`;
}

/** The day a return is due: the last of the month after its quarter, or the Monday after a weekend. */
export function dueDay(quarter: string): string {
  const next = addDays(quarterDays(quarter).to, 1);
  const last = addDays(`${addDays(next, 31).slice(0, 7)}-01`, -1);
  const weekday = new Date(`${last}T12:00:00Z`).getUTCDay();
  return addDays(last, weekday === 6 ? 2 : weekday === 0 ? 1 : 0);
}

const count = (n: number): string => n.toLocaleString("en-US");
export const miles = (n: number): string => `${count(Math.round(n))} mile${Math.round(n) === 1 ? "" : "s"}`;
export const whole = (n: number): string => count(Math.round(n));

/** What a sum on a return comes to for the fleet. */
export const dueSays = (due: number): string =>
  due > 0 ? `${money(due)} to pay` : due < 0 ? `${money(-due)} to get back` : "Nothing to pay";

/** How a quarter's return stands, in a few words. */
export function returnSays(
  { quarter, status, filed, changedSinceFiled }: Return,
  today: string,
): { title: string; tone: Tone } {
  if (status === "filed")
    return { title: `Filed ${filed ? dayFull(filed.filedOn, today) : ""}`.trim(), tone: "good" };
  if (status === "changed_since_filed") {
    const by = changedSinceFiled?.totalDue ?? 0;
    return {
      title: `Changed since it was filed${by ? `, ${money(Math.abs(by))} ${by > 0 ? "more" : "less"} to pay` : ""}`,
      tone: "watch",
    };
  }
  if (today <= quarterDays(quarter).to) return { title: "Under way", tone: "quiet" };
  return lateness(quarter, today);
}
export function lateness(quarter: string, today: string): { title: string; tone: Tone } {
  const due = dueDay(quarter);
  const left = daysBetween(today, due);
  if (left < 0) return { title: `${days(-left)} late`, tone: "bad" };
  return { title: left ? `Due ${dayFull(due, today)}` : "Due today", tone: left ? "watch" : "bad" };
}

/** IFTA's records, and so the server's filings, go back this many months. */
const KEPT_MONTHS = 52;
/** Why a filing can't be recorded for a return as it is, if it can't. */
export function cannotFile({ quarter, draft, recomputing }: Return, today: string): string | undefined {
  const { to } = quarterDays(quarter);
  if (today <= to) return `It can be filed once the quarter is over, from ${dayFull(addDays(to, 1), today)}.`;
  const kept = new Date(`${today}T12:00:00Z`);
  kept.setUTCMonth(kept.getUTCMonth() - KEPT_MONTHS);
  if (to < kept.toISOString().slice(0, 10)) return "It is older than IFTA keeps records for.";
  if (recomputing)
    return "Its miles are being worked out again, so the figures may still move. It can be filed once that is done.";
  if (draft.warnings.some(({ code }) => code === "missing_rate"))
    return "A tax rate is missing, so the sum isn't complete. It can be filed once the rate is there.";
  return undefined;
}

/** Whether two readings of a return would be filed alike. */
export const sameFigures = (a: Figures, b: Figures): boolean => {
  const told = ({ fuel, lines, totalDue }: Figures) => JSON.stringify([fuel, lines, totalDue]);
  return told(a) === told(b);
};

interface Kind {
  title: (n: number) => string;
  help: string | ((n: number) => string);
  tone: Tone;
}
const many = (one: string, more: string) => (n: number) => (n === 1 ? `1 ${one}` : `${n} ${more}`);
const uncounted = (n: number) => (n === 1 ? "It isn't counted." : "They aren't counted.");
const KINDS: Record<string, Kind> = {
  missing_rate: {
    title: many("tax rate is missing", "tax rates are missing"),
    help: "The tax there is left out, and the return can't be filed. Whoever runs your server loads each quarter's rates.",
    tone: "bad",
  },
  miles_without_fuel: {
    title: () => "Miles, but no fuel",
    help: "Without fuel there are no miles to the gallon, so no tax can be worked out. Record the fuel as expenses, with the truck, state and gallons.",
    tone: "bad",
  },
  fuel_without_truck: {
    title: many("fuel purchase names no truck", "fuel purchases name no truck"),
    help: uncounted,
    tone: "bad",
  },
  fuel_without_quantity: {
    title: many("fuel purchase has no gallons", "fuel purchases have no gallons"),
    help: uncounted,
    tone: "bad",
  },
  fuel_without_jurisdiction: {
    title: many("fuel purchase names no state", "fuel purchases name no state"),
    help: "The tax paid at the pump isn't taken off.",
    tone: "bad",
  },
  fuel_unknown_jurisdiction: {
    title: many(
      "fuel purchase names a state that doesn't exist",
      "fuel purchases name a state that doesn't exist",
    ),
    help: "The tax paid at the pump isn't taken off.",
    tone: "bad",
  },
  fuel_where_truck_was_not: {
    title: many("fuel purchase where the truck wasn't", "fuel purchases where the truck wasn't"),
    help: "The state may be mistyped, or the card used for another truck.",
    tone: "watch",
  },
  mixed_fuel: {
    title: many("purchase of the wrong fuel for its truck", "purchases of the wrong fuel for their trucks"),
    help: uncounted,
    tone: "watch",
  },
  fuel_without_type: {
    title: many("fuel purchase doesn't say which fuel", "fuel purchases don't say which fuel"),
    help: (n) => (n === 1 ? "It counts as diesel." : "They count as diesel."),
    tone: "watch",
  },
  fuel_without_miles: {
    title: many("truck bought fuel but has no miles", "trucks bought fuel but have no miles"),
    help: "Enter a trip sheet if the truck ran, or name the right truck on the expense.",
    tone: "bad",
  },
  estimated_miles: {
    title: many("truck has estimated miles", "trucks have estimated miles"),
    help: "The positions stopped for a while, so the server drew a straight line. Check those days, and enter a trip sheet where they are wrong.",
    tone: "watch",
  },
  jumps: {
    title: many("truck's track jumped", "trucks' tracks jumped"),
    help: "The miles in between aren't counted. Enter a trip sheet if any are missing.",
    tone: "watch",
  },
  not_qualified: {
    title: many("truck may not belong on the return", "trucks may not belong on the return"),
    help: "A truck this light needs no IFTA licence unless it pulls a trailer.",
    tone: "watch",
  },
};
const ORDER = Object.keys(KINDS);

export interface Worry extends Kind {
  code: string;
  warnings: Warning[];
}
/** What to put right before filing, one entry for each kind, the ones that change the sum first. */
export function worries(warnings: Warning[]): Worry[] {
  const kinds = new Map<string, Warning[]>();
  for (const warning of warnings) kinds.set(warning.code, [...(kinds.get(warning.code) ?? []), warning]);
  const place = (code: string) => (ORDER.includes(code) ? ORDER.indexOf(code) : ORDER.length);
  return [...kinds]
    .map(([code, of]) => ({
      ...(KINDS[code] ?? {
        title: many("other thing to check", "other things to check"),
        help: "",
        tone: "watch" as const,
      }),
      code,
      warnings: of,
    }))
    .sort((a, b) => place(a.code) - place(b.code));
}

/** One thing to put right, in words: the server's, with its days and states as people write them. */
export function worrySays({ code, message, jurisdiction, fuelType }: Warning, today: string): string {
  if (code === "missing_rate" && jurisdiction)
    return `${placeName(jurisdiction)}${fuelType ? `, ${fuelType}` : ""}`;
  return message.replace(/\b20\d\d-\d\d-\d\d\b/g, (day) => dayFull(day, today));
}

/** One truck's miles, added up from its states. */
export interface TruckMiles {
  truckId: string;
  coverage: Miles["coverage"];
  miles: number;
  estimated: number;
  bySheet: number;
  states: Miles[];
}
export function byTruck(items: Miles[]): TruckMiles[] {
  const trucks = new Map<string, TruckMiles>();
  for (const item of items) {
    const { truckId, coverage } = item;
    const sum = trucks.get(truckId) ?? { truckId, coverage, miles: 0, estimated: 0, bySheet: 0, states: [] };
    sum.miles += item.miles;
    sum.estimated += item.estimatedMiles;
    sum.bySheet += item.tripSheetMiles;
    sum.states.push(item);
    trucks.set(truckId, sum);
  }
  for (const { states } of trucks.values()) states.sort((a, b) => b.miles - a.miles);
  return [...trucks.values()].sort((a, b) => b.miles - a.miles);
}

/** Whether somebody should look at a day: part of it is a guess, or the track jumped. */
export const toCheck = (day: TruckDay): boolean =>
  day.source === "gps" && (day.estimatedMiles >= 1 || day.jumps > 0);

/** Why a day wants looking at. */
export const checkSays = (day: TruckDay): string =>
  [
    day.estimatedMiles >= 1 && `${miles(day.estimatedMiles)} estimated`,
    day.jumps > 0 && `the track jumped ${day.jumps === 1 ? "once" : `${day.jumps} times`}`,
  ]
    .filter(Boolean)
    .join(", ");

// ---- trip sheets ----

export interface LineDraft {
  key: string;
  jurisdiction: string;
  miles: string;
  exemptMiles: string;
  exemptReason: string;
}
export const freshLine = (more: Partial<LineDraft> = {}): LineDraft => ({
  key: crypto.randomUUID(),
  jurisdiction: "",
  miles: "",
  exemptMiles: "",
  exemptReason: "",
  ...more,
});
export const linesOf = (sheet: Pick<TripSheet, "lines">): LineDraft[] =>
  sheet.lines.map((line) =>
    freshLine({
      jurisdiction: line.jurisdiction,
      miles: String(line.miles),
      exemptMiles: line.exemptMiles ? String(line.exemptMiles) : "",
      exemptReason: line.exemptReason ?? "",
    }),
  );
export const linesBody = (lines: LineDraft[]) =>
  lines.map((line) => {
    const exemptMiles = Number(line.exemptMiles || 0);
    return {
      jurisdiction: line.jurisdiction,
      miles: Number(line.miles),
      exemptMiles,
      exemptReason: exemptMiles ? line.exemptReason.trim() : null,
    };
  });
const tenths = (n: number) => Math.round(n * 10) / 10;
export const milesOf = (lines: Pick<LineDraft, "miles">[]): number =>
  tenths(lines.reduce((sum, line) => sum + Number(line.miles || 0), 0));

/** What keeps a trip sheet from being taken, before the server is asked. */
export function sheetProblem(startOn: string, endOn: string, lines: LineDraft[]): string | undefined {
  if (startOn > endOn) return "The last day is before the first.";
  if (quarterOf(startOn) !== quarterOf(endOn))
    return "A trip sheet stays within one quarter. Enter one for each side of the quarter's end.";
  const states = lines.map((line) => line.jurisdiction);
  const twice = states.find((state, i) => states.indexOf(state) !== i);
  if (twice) return `${twice} is there twice. Add its miles up on one line.`;
  const over = lines.find((line) => Number(line.exemptMiles || 0) > Number(line.miles || 0));
  if (over) return `${over.jurisdiction} has more miles not taxed than miles.`;
  return undefined;
}

/** How far a sheet's miles are from its odometer readings, where that is worth a word. */
export function odometerGap(start: string, end: string, lines: LineDraft[]): string | undefined {
  if (!start || !end) return undefined;
  const driven = tenths(Number(end) - Number(start));
  if (driven < 0) return "The odometer goes backwards.";
  const sum = milesOf(lines);
  return Math.abs(driven - sum) >= 1
    ? `The odometer says ${driven.toLocaleString("en-US")} miles, and the states add up to ${sum.toLocaleString("en-US")}.`
    : undefined;
}
