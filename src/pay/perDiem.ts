import type { Body, Result } from "@olliefms/sdk";
import { addDays, dayOf, daysBetween } from "../time.js";
import { rateSays, type Statement } from "./model.js";

export type Terms = Result<"settings.perDiem.get">;
export type Pays = Terms["effective"]["method"];
export type AwayDay = Result<"drivers.daysAway.list">["items"][number];
export type Counts = Body<"drivers.daysAway.correct">["counts"];

export const PAYS: Record<Pays, string> = { none: "Not paid", per_day: "Per day", per_mile: "Per mile" };
/** How much of a day the first and the last one away are paid as. */
export const SHARES: Record<string, string> = {
  0: "Not paid",
  50: "50%",
  75: "75% (IRS standard)",
  100: "100%",
};
export const COUNTS: Record<"leaving" | "full" | "returning" | "none", string> = {
  leaving: "Day out",
  full: "Full day",
  returning: "Day home",
  none: "Not away",
};
export const countSays = ({ counts }: Pick<AwayDay, "counts">): string => COUNTS[counts ?? "none"];

export type Funding = Terms["effective"]["funding"];
/** What per diem does to the rest of the pay. */
export const FUNDINGS: Record<Funding, string> = {
  on_top: "Full rates, per diem on top",
  lower_rate: "Lower rates, per diem on top",
  from_total: "Same total, part per diem",
};
export const fundingSays = ({ funding, wagePercent }: Terms["effective"]): string =>
  funding === "lower_rate" && wagePercent !== null
    ? `${rateSays("revenuePercent", wagePercent)} of rates, per diem on top`
    : FUNDINGS[funding];
/** A server before 3516255 knows only per diem on top of the pay, for everybody. */
export const hasFunding = ({ effective }: Terms): boolean => "funding" in effective;

/** What the terms come to in one line: "$80.00 per day". */
export function termsSay({
  method = "none",
  dailyAmount = null,
  amountPerMile = null,
}: Partial<Terms["effective"]>): string {
  const amount = method === "per_day" ? dailyAmount : amountPerMile;
  if (method === "none") return PAYS.none;
  return amount === null
    ? `${PAYS[method]}, no amount set`
    : `${rateSays("flatPerTrip", amount)} ${PAYS[method].toLowerCase()}`;
}

// ---- the form ----

export type TermsDraft = Record<string, string>;
const NUMBERS = ["dailyAmount", "amountPerMile", "homeMiles"] as const;
const SHARED = ["leavingShare", "returningShare"] as const;
/** What the server leaves as it is unless it is sent: a change of these changes how people are paid. */
const KEPT = ["funding", "wagePercent", "driversChoose", "joined"] as const;
/** The terms set at one level, as its form's boxes hold them. */
export const termsDraft = ({ own, effective }: Terms): TermsDraft => ({
  ...Object.fromEntries(
    (["method", ...NUMBERS, ...SHARED, ...KEPT, "homeFacilityId"] as const).map((name) => [
      name,
      String(own[name] ?? ""),
    ]),
  ),
  // While per diem is off, a first day from before means nothing: it starts again today, or on a day chosen now.
  startsOn: (effective.method !== "none" && own.startsOn) || "",
});

/** What counts where a level sets nothing. Where it does, only the level above can say. */
export function inherited(
  { own, effective }: Terms,
  above?: Terms["effective"],
): Partial<Terms["effective"]> {
  // One who hasn't joined is paid none for that alone: what they would get by joining, only the level above says.
  const out = effective.driversChoose && own.joined !== true;
  return Object.fromEntries(
    (Object.keys(effective) as (keyof Terms["effective"])[]).map((name) => [
      name,
      own[name] === null && !(out && name === "method") ? effective[name] : above?.[name],
    ]),
  );
}

/**
 * What the form sends of how per diem fits in with the rest of the pay: only what was changed, and nothing from
 * boxes that aren't shown.
 */
export function fundingBody(was: TermsDraft, now: TermsDraft, method: Pays) {
  const changed = (name: string) => method !== "none" && (now[name] ?? "") !== (was[name] ?? "");
  const lower = now.funding === "lower_rate";
  return {
    ...(changed("funding") ? { funding: (now.funding || null) as Funding | null } : {}),
    ...(lower && changed("wagePercent") ? { wagePercent: Number(now.wagePercent) } : {}),
    // The server takes each from where it is set: a percent left here would count for the company's way.
    ...(!now.funding && was.funding && method !== "none" ? { wagePercent: null } : {}),
    ...(changed("driversChoose")
      ? { driversChoose: now.driversChoose ? now.driversChoose === "true" : null }
      : {}),
  };
}

/**
 * What saving the form changes for pay that is under way, where that can't be seen from its boxes. `on` is
 * whether per diem was paid before, `funding` how it is paid once saved, `above` what counts for an empty box.
 */
export function effects(
  was: TermsDraft,
  now: TermsDraft,
  method: Pays,
  {
    on,
    funding,
    above,
  }: {
    on: boolean;
    funding: Funding | undefined;
    above?: Partial<Terms["effective"]> | undefined;
  },
): { loses?: string; notes: string[] } {
  const left = was.joined === "true" && now.joined !== "true";
  const chooses = (draft: TermsDraft) => (draft.driversChoose || String(!!above?.driversChoose)) === "true";
  const choosing = !chooses(was) && chooses(now);
  const everybody = chooses(was) && !chooses(now);
  const trips = (draft: TermsDraft) => {
    const way = draft.funding || above?.funding;
    return way === "lower_rate"
      ? `${Number((draft.funding && draft.wagePercent) || above?.wagePercent)}`
      : way;
  };
  if (on && (left || method === "none"))
    return {
      loses: "Per diem not on an approved statement won't be paid. Approve open statements first.",
      notes: [],
    };
  if (method === "none") return { notes: [] };
  return {
    ...(on && choosing
      ? {
          loses:
            "Drivers who haven't joined lose per diem not on an approved statement. Approve open statements first.",
        }
      : {}),
    notes: [
      on && everybody && now.startsOn === was.startsOn && "Drivers who hadn't joined are paid from today.",
      on && trips(was) !== trips(now) && "Trip pay changes for trips dispatched from now on.",
      !on && funding === "lower_rate" && "Trips already dispatched keep full rates, without per diem.",
      !on && funding === "from_total" && "Includes trips not yet on an approved statement.",
    ].filter((note) => typeof note === "string"),
  };
}

/**
 * What the form sends. The server replaces a level's terms whole, so everything set there goes along,
 * also what the form doesn't show for the method that counts: that stays as it was, whatever was typed before
 * the method was changed. The first day goes only when it was changed: left out, the server keeps the one there
 * is, or starts today where per diem was off. An old one would reach back over days gone by.
 */
export function termsBody(was: TermsDraft, now: TermsDraft, method: Pays): Body<"settings.perDiem.put"> {
  const shown = (name: string) =>
    name === "dailyAmount" || name === "leavingShare" || name === "returningShare"
      ? method === "per_day"
      : name !== "amountPerMile" || method === "per_mile";
  const typed = (name: string) => ((shown(name) ? now : was)[name] ?? "").trim();
  const number = (name: string) => (typed(name) ? Number(typed(name)) : null);
  return {
    method: (typed("method") || null) as Pays | null,
    ...Object.fromEntries(NUMBERS.map((name) => [name, number(name)])),
    ...Object.fromEntries(SHARED.filter((name) => typed(name)).map((name) => [name, number(name)])),
    ...(typed("startsOn") && typed("startsOn") !== was.startsOn && method !== "none"
      ? { startsOn: typed("startsOn") }
      : {}),
  };
}

// ---- days away ----

/** Days one after another, at most a month of them, as they are confirmed in one go. */
export function runs(days: string[]): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (const day of [...days].sort()) {
    const last = out.at(-1);
    if (last && addDays(last.to, 1) === day && daysBetween(last.from, day) < 31) last.to = day;
    else out.push({ from: day, to: day });
  }
  return out;
}

/** Days away, and which days were counted at all. A server before 183a997 doesn't say. */
export type Away = { items: AwayDay[]; counted?: { from: string; to: string }[] };

/**
 * The days that weren't counted, where no day away says nothing. The last two are left out, as on the server's
 * PDF: they may still be on their way.
 */
export function uncounted({ counted }: Away, from: string, to: string, now: number) {
  const gaps: { from: string; to: string }[] = [];
  if (!counted) return gaps;
  const over = addDays(dayOf(now, "UTC"), -2);
  const end = over < to ? over : to;
  let next = from;
  for (const one of counted) {
    if (one.from > next && next <= end) gaps.push({ from: next, to: addDays(one.from, -1) });
    if (one.to >= next) next = addDays(one.to, 1);
  }
  if (next <= end) gaps.push({ from: next, to: end });
  return gaps;
}

/**
 * Days under the time away they belong to, the latest first: one after another, from a day out to a day home.
 * The server's own start of a time away can't tell, as a day known by a trip's stops alone has its own.
 */
export function awayTimes(days: AwayDay[]): AwayDay[][] {
  const out: AwayDay[][] = [];
  for (const day of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    const last = out.at(-1);
    const before = last?.at(-1);
    const goesOn =
      before &&
      addDays(before.day, 1) === day.day &&
      before.counts !== "returning" &&
      day.counts !== "leaving";
    if (last && goesOn) last.push(day);
    else out.push([day]);
  }
  return out.reverse();
}

// ---- on a statement ----

/** The line that takes per diem out of the pay for trips. It moves pay, and is no deduction. */
export const isFromPay = ({ detail }: Pick<Statement["lines"][number], "detail">): boolean =>
  !!detail && "perDiemFromPay" in detail;
/** The pay for the driver's own trips that is left as wages, where part of it was paid as per diem. */
export function wagesLeft({ lines, driverId, perDiem }: Statement): number | undefined {
  if (!perDiem?.fromPay) return undefined;
  const theirs = lines.filter(
    (line) => (line.kind === "trip_pay" && line.driverId === driverId) || isFromPay(line),
  );
  if (theirs.some(({ amount }) => amount === null)) return undefined;
  return theirs.reduce((sum, { amount }) => sum + Math.round((amount ?? 0) * 100), 0) / 100;
}

export interface Waits {
  /** Trips whose pay can't be worked out. */
  trips: number;
  /** Days away that somebody has to look at. */
  days: string[];
  /** There is no place to count days away from. */
  home: boolean;
  amount: boolean;
  /** Trips paid by the mile whose last day isn't over. */
  notOver: string[];
  /** Minimum pay waits for the days missed, or for a rate for missing miles. */
  minimum: "days" | "rate" | undefined;
}
/** What keeps a draft from being approved. A server from before per diem says nothing about it. */
export function waits(statement: Statement): Waits {
  const perDiem = statement.status === "draft" ? statement.perDiem : null;
  return {
    trips: new Set(statement.incompleteTripIds).size,
    days: [...(perDiem?.daysToReview ?? [])].sort(),
    // Without a trip there is nothing to be away on, and the server lets it through.
    home: !!perDiem?.homeMissing && statement.lines.some(({ kind }) => kind === "trip_pay"),
    amount: !!perDiem?.termsIncomplete,
    notOver: perDiem?.tripsNotOver ?? [],
    minimum:
      statement.status !== "draft"
        ? undefined
        : statement.minimumPay?.rateMissing
          ? "rate"
          : statement.minimumPay?.needsReview
            ? "days"
            : undefined,
  };
}
export function stuck(statement: Statement): boolean {
  const { trips, days, home, amount, notOver, minimum } = waits(statement);
  return trips > 0 || days.length > 0 || home || amount || notOver.length > 0 || !!minimum;
}
/** The first of them, as a statement's title. */
export function waitsSay(statement: Statement): string | undefined {
  const { trips, days, home, amount, notOver, minimum } = waits(statement);
  if (trips) return `Pay incomplete for ${trips} trip${trips === 1 ? "" : "s"}`;
  if (days.length) return `${days.length} day${days.length === 1 ? "" : "s"} away to review`;
  if (home) return "Per diem: no home location";
  if (amount) return "Per diem: no amount set";
  if (notOver.length)
    return `Per diem: ${notOver.length} trip${notOver.length === 1 ? "" : "s"} not over yet`;
  if (minimum)
    return minimum === "days" ? "Days missed not entered" : "Minimum pay: no rate for missing miles";
}

/** How the per diem on a line came to its amount, which the API leaves open. */
export interface PerDiemDetail {
  dailyAmount?: number;
  amountPerMile?: number;
  miles?: number;
  irsLimit: number;
  days?: {
    day: string;
    counts?: AwayDay["counts"];
    share?: number;
    amount?: number;
    place?: string | null;
  }[];
  trips?: { tripId: string; tripNumber: string; miles: number; paidMiles: number }[];
}
/** Trips whose own pay is known, and that wait only for the miles per diem is paid by. */
export const lackMiles = ({ incompleteTripIds, lines }: Statement) =>
  lines.filter(
    ({ kind, tripId, amount }) =>
      kind === "trip_pay" && amount !== null && !!tripId && incompleteTripIds.includes(tripId),
  );
/**
 * The line of the same days and trips: what was over the IRS limit has a line beside the rest, and trips sent
 * two ways have a pair each.
 */
export const partner = (line: Statement["lines"][number], among: Statement["lines"]) =>
  among.find(
    (one) =>
      one !== line &&
      (one.kind === "per_diem" || one.kind === "per_diem_excess") &&
      JSON.stringify(one.detail) === JSON.stringify(line.detail),
  );
/** Why a line out of a fixed total is less than its days or miles come to. The rest stays trip pay. */
export function cappedBy(amount: number, detail: PerDiemDetail): string | undefined {
  const { days = [], miles = 0, amountPerMile, irsLimit } = detail;
  const whole =
    typeof amountPerMile === "number"
      ? miles * amountPerMile
      : days.reduce((sum, day) => sum + (day.amount ?? 0), 0);
  if (whole - amount < 0.01) return undefined;
  return amount < irsLimit ? "Capped at the trip pay." : "Capped at the IRS limit.";
}

export const isPerDiem = (detail: unknown): detail is PerDiemDetail =>
  typeof detail === "object" && !!detail && "irsLimit" in detail;
