import type { Result } from "@olliefms/sdk";
import { fleetPath } from "../fleet/model.js";
import { money } from "../loads/model.js";

export type Toll = Result<"tolls.listCharges">["items"][number];
export type Account = Result<"tolls.listAccounts">["items"][number];
export type Tag = Result<"tolls.listTags">["items"][number];
export type Loaded = Result<"tolls.listImports">["items"][number];
export type Preview = Result<"tolls.previewImport">;
export type Booked = Result<"tolls.book">;
export type TollGroup = Booked["groups"][number];
type Flag = NonNullable<Toll["flags"]>[number];

/** What may be wrong with a toll: said in short, and what was seen. */
export const FLAGS: Record<Flag, { label: string; about: string }> = {
  duplicate: { label: "Duplicate", about: "Charged twice within ten minutes." },
  wrong_vehicle: { label: "Vehicle mismatch", about: "Transponder, plate and unit number don't agree." },
  truck_elsewhere: { label: "Truck elsewhere", about: "The truck was over 25 miles away." },
  truck_parked: { label: "Truck parked", about: "The truck didn't move for hours around it." },
  billed_by_plate: { label: "Billed by plate", about: "The truck has a transponder. Check that it reads." },
};
/** These wait for somebody. A toll billed by plate is only worth knowing. */
const HOLDS: Flag[] = ["duplicate", "wrong_vehicle", "truck_elsewhere", "truck_parked"];
export const holds = ({ review, flags = [] }: Pick<Toll, "review" | "flags">): boolean =>
  !review && flags.some((flag) => HOLDS.includes(flag));

/** "Carlisle", or "New Stanton to Carlisle". */
export const plazaSays = (toll: Pick<Toll, "entryPlaza" | "exitPlaza"> & { kind?: Toll["kind"] }): string =>
  toll.entryPlaza && toll.exitPlaza && toll.entryPlaza !== toll.exitPlaza
    ? `${toll.entryPlaza} to ${toll.exitPlaza}`
    : toll.exitPlaza || toll.entryPlaza || (toll.kind === "fee" ? "Fee" : "No plaza given");

/** What the toll company knew the vehicle by. */
export const readBy = ({
  tagNumber,
  plate,
  plateState,
  unitNumber,
}: Pick<Toll, "tagNumber" | "plate" | "plateState" | "unitNumber">): string =>
  tagNumber
    ? `Transponder ${tagNumber}`
    : plate
      ? `Plate ${[plateState, plate].filter(Boolean).join(" ")}`
      : unitNumber
        ? `Unit ${unitNumber}`
        : "";

type Tone = "good" | "watch" | "bad" | "quiet";
export function tollSays(toll: Toll): { title: string; tone: Tone } {
  if (toll.expenseId) return { title: "In expense", tone: "good" };
  if (toll.review === "disputed") return { title: "Disputed", tone: "bad" };
  if (!toll.truckId && !toll.trailerId && !(toll.kind === "fee" && !readBy(toll)))
    return { title: "No truck", tone: "watch" };
  if (holds(toll)) return { title: "To check", tone: "watch" };
  return { title: "Ready", tone: "quiet" };
}

/** Numbers are the same whatever spaces, dashes and leading zeros they are written with. */
export const tagKey = (number: string): string =>
  number
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=.)/, "");

export type Span = Tag["vehicles"][number];
/** Where a transponder is at a moment. */
export const spanAt = ({ vehicles }: Pick<Tag, "vehicles">, at: number): Span | undefined =>
  vehicles.find(({ from, until }) => (!from || Date.parse(from) <= at) && (!until || at < Date.parse(until)));
export const unitOf = (one: { truckId: string | null; trailerId: string | null }) =>
  one.truckId
    ? { kind: "truck" as const, id: one.truckId, path: fleetPath("truck", one.truckId) }
    : one.trailerId
      ? { kind: "trailer" as const, id: one.trailerId, path: fleetPath("trailer", one.trailerId) }
      : undefined;

type Unit = { truckId: string | null; trailerId: string | null };
/**
 * A transponder's whole list of vehicles after it moved, or after the last entry is put right, its start
 * included. Null when that start is before the entry before it began.
 */
export function moved(
  vehicles: Span[],
  unit: Unit | undefined,
  how: { at: string } | { since: string | null },
): Span[] | null {
  const last = vehicles.at(-1);
  if (!last) return unit ? [{ ...unit, from: null, until: null }] : [];
  if ("since" in how) {
    const { since } = how;
    const rest = vehicles.slice(0, -1);
    const before = rest.at(-1);
    if (!unit) return rest;
    const same = unit.truckId === last.truckId && unit.trailerId === last.trailerId;
    const now = { ...unit, from: since, until: same ? last.until : null };
    if (since && now.until && Date.parse(now.until) <= Date.parse(since)) return null;
    if (!before || !since) return before && !since ? null : [now];
    if (before.from && Date.parse(before.from) >= Date.parse(since)) return null;
    // It left the one before on the day it came into this one, or had left it earlier.
    const left =
      before.until === last.from || (before.until && Date.parse(before.until) > Date.parse(since))
        ? since
        : before.until;
    return [...rest.slice(0, -1), { ...before, until: left }, now];
  }
  if (last.from && Date.parse(last.from) >= Date.parse(how.at)) return null;
  // One taken out before stays out until the day it goes into another. It is only ever in one.
  const ended =
    last.until && Date.parse(last.until) <= Date.parse(how.at) ? last : { ...last, until: how.at };
  return unit
    ? [...vehicles.slice(0, -1), ended, { ...unit, from: how.at, until: null }]
    : [...vehicles.slice(0, -1), ended];
}

const cents = (amount: number) => Math.round(amount * 100);
/** The tolls that can go under an expense entered before: together they come to its amount. */
export function fitting(groups: TollGroup[], expense: { id: string; amount: number }): TollGroup[] | null {
  const about = groups.filter(({ perhapsEntered }) => perhapsEntered.includes(expense.id));
  const is = (some: TollGroup[]) =>
    some.reduce((sum, { amount }) => sum + cents(amount), 0) === cents(expense.amount);
  if (about.length && is(about)) return about;
  const one = about.filter((group) => is([group]));
  return one.length === 1 ? one : null;
}

/** Fees and money back count too, so they aren't all tolls. */
export const charges = (count: number): string =>
  `${count.toLocaleString("en-US")} charge${count === 1 ? "" : "s"}`;

/** What a file adds, and what it doesn't. */
export function previewSays({ added, known, changed, differs, payments }: Preview | Loaded): string[] {
  return [
    `${charges(added)} new.`,
    known > 0 && `${known} already loaded.`,
    changed > 0 && `${changed} with a new amount.`,
    differs > 0 && `${differs} changed since booked, left as ${differs === 1 ? "it was" : "they were"}.`,
    payments > 0 && `${payments} account payment${payments === 1 ? "" : "s"}.`,
  ].filter((said) => typeof said === "string");
}

/** Why some tolls stay behind when the rest become expenses. */
export const leftSays = ({ unmatched, toCheck, disputed, credits }: Booked["left"]): string =>
  [
    unmatched > 0 && `${unmatched} without a truck`,
    toCheck > 0 && `${toCheck} to check`,
    disputed > 0 && `${disputed} disputed`,
    credits > 0 && `${credits} credit${credits === 1 ? "" : "s"} with no toll to offset`,
  ]
    .filter(Boolean)
    .join(", ");

/** What a prepaid account holds. One that is billed has nothing in it. */
export const heldSays = ({ paidIn, balance }: Account): string => (paidIn ? money(balance) : "");

export const BY = {
  plaza: "Plaza",
  agency: "Agency",
  truck: "Truck",
  trailer: "Trailer",
  driver: "Driver",
  trip: "Trip",
  tag: "Transponder",
  account: "Account",
  month: "Month",
};
export type By = keyof typeof BY;
