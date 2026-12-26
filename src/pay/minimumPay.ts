import type { Body, Result } from "@olliefms/sdk";
import { money } from "../loads/model.js";
import type { Draft } from "../ui/boxes.js";
import { rateSays, type Statement } from "./model.js";

export type MinimumTerms = Result<"settings.minimumPay.get">;
export type Minimum = NonNullable<MinimumTerms["own"]>;
export type MinimumWorked = NonNullable<Statement["minimumPay"]>;

export const PER: Record<Minimum["per"], string> = { week: "Week", period: "Pay period" };
export const MISSED: Record<Minimum["whenMissed"], string> = {
  reduce: "Reduce the minimum",
  lose: "No minimum that period",
};
export const LATER = { true: "Takes back minimum pay for its days", false: "Driver keeps both" };
/** What a new minimum starts from, as on the server. */
const DEFAULTS = {
  per: "week",
  daysPerWeek: 5,
  whenMissed: "reduce",
  countsEmptyMiles: true,
  countsStopPay: true,
  countsOtherPay: true,
  countsBonuses: false,
  creditsLaterTrips: true,
} as const;

const NUMBER = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
export const milesSay = (miles: number): string => `${NUMBER.format(miles)} mi`;
/** Dollars or miles, as the minimum has it. */
export const valueSays = (basis: Minimum["basis"], value: number): string =>
  basis === "miles" ? milesSay(value) : money(value);

export function minimumSays(terms: Minimum | null | undefined): string {
  if (!terms || terms.basis === "none") return "None";
  const value = valueSays(terms.basis, (terms.basis === "miles" ? terms.miles : terms.amount) ?? 0);
  return `${value} per ${PER[terms.per].toLowerCase()}`;
}
export const missingMileSays = ({ ratePerMile }: Minimum): string =>
  ratePerMile === null ? "Driver's loaded rate" : rateSays("flatPerTrip", ratePerMile);
/** What counts towards it. */
export const countsSay = (terms: Minimum): string =>
  (terms.basis === "miles"
    ? ["Loaded miles", terms.countsEmptyMiles && "empty miles"]
    : [
        "Trip pay",
        terms.countsStopPay && "extra stops and detention",
        terms.countsOtherPay && "other pay",
        terms.countsBonuses && "bonuses",
      ]
  )
    .filter(Boolean)
    .join(", ");

// ---- the form ----

/**
 * The boxes of the form. A driver's own terms count whole, with nothing taken from the company's, so a new set
 * starts from the company's, given as `above`.
 */
export function minimumDraft(
  { own, effective }: MinimumTerms,
  company: boolean,
  above?: Minimum | null,
): Draft {
  // A driver left out has a row too, with options nobody chose.
  const from = (!company && own?.basis === "none" ? above : undefined) ?? own ?? effective ?? undefined;
  const on = !!effective && effective.basis !== "none";
  const text = (value: unknown) => String(value ?? "");
  return {
    basis: own?.basis ?? (company ? "none" : ""),
    amount: text(from?.amount),
    miles: text(from?.miles),
    ratePerMile: text(from?.ratePerMile),
    ...Object.fromEntries(
      (Object.keys(DEFAULTS) as (keyof typeof DEFAULTS)[]).map((name) => [
        name,
        text(from?.[name] ?? DEFAULTS[name]),
      ]),
    ),
    // While there was no minimum a first day from before means nothing: it starts today, or on a day chosen now.
    startsOn: on ? effective.startsOn : "",
  };
}

/** What the form sends; null takes the terms set there away. */
export function minimumBody(
  was: Draft,
  now: Draft,
  company: boolean,
): Body<"settings.minimumPay.put"> | null {
  const typed = (name: string) => (now[name] ?? "").trim();
  const basis = typed("basis");
  if (!basis || (company && basis === "none" && was.basis === "none")) return null;
  if (basis === "none" && !company) return { basis };
  const is = (name: string) => typed(name) === "true";
  const options = {
    per: typed("per") as Minimum["per"],
    daysPerWeek: Number(typed("daysPerWeek")),
    whenMissed: typed("whenMissed") as Minimum["whenMissed"],
    countsEmptyMiles: is("countsEmptyMiles"),
    countsStopPay: is("countsStopPay"),
    countsOtherPay: is("countsOtherPay"),
    countsBonuses: is("countsBonuses"),
    creditsLaterTrips: is("creditsLaterTrips"),
  };
  // Kept for when the company turns it on again.
  if (basis === "none") return { basis, ...options };
  return {
    ...(basis === "miles"
      ? {
          basis,
          miles: Number(typed("miles")),
          ratePerMile: typed("ratePerMile") ? Number(typed("ratePerMile")) : null,
        }
      : { basis: "pay" as const, amount: Number(typed("amount")) }),
    ...options,
    ...(typed("startsOn") && typed("startsOn") !== was.startsOn ? { startsOn: typed("startsOn") } : {}),
  };
}
