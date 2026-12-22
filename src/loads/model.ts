import type { Result } from "@olliefms/sdk";
import type { Item } from "../attention/attention.js";
import { type Position, straightMiles } from "../map/distance.js";
import { DAY, duration, HOUR, MINUTE, when } from "../time.js";
import { isAt, isOpen, place as placeOf, span, type Tone, type Trip } from "../trips/model.js";

// A load is what a customer ordered and pays for. What carries it is a trip, and says so itself.

export type Load = Result<"loads.get">;
export type LoadStop = NonNullable<Load["stops"]>[number];
export type RateType = NonNullable<Load["rateItems"]>[number]["type"];
export type DocumentType = Result<"documents.get">["type"];

export const RATES: Record<RateType, string> = {
  linehaul: "Line haul",
  fuel_surcharge: "Fuel surcharge",
  detention: "Detention",
  layover: "Layover",
  lumper: "Lumper",
  stop_off: "Extra stop",
  tonu: "Truck ordered, not used",
  accessorial: "Accessorial",
  other: "Other",
};

export const EQUIPMENT: Record<NonNullable<Load["equipmentType"]>, string> = {
  dry_van: "Dry van",
  reefer: "Reefer",
  flatbed: "Flatbed",
  step_deck: "Step deck",
  double_drop: "Double drop",
  conestoga: "Conestoga",
  tanker: "Tanker",
  hopper: "Hopper",
  dump: "Dump",
  container_chassis: "Container chassis",
  car_hauler: "Car hauler",
  other: "Other",
};

/** The papers a load has. Others are filed elsewhere, and named by their type. */
export const PAPERS = {
  rate_confirmation: "Rate confirmation",
  bol: "Bill of lading",
  pod: "Proof of delivery",
  lumper_receipt: "Lumper receipt",
  scale_ticket: "Scale ticket",
  accessorial: "Accessorial",
  invoice_backup: "Invoice backup",
} as const satisfies Partial<Record<DocumentType, string>>;
export const paper = (type: string): string =>
  (PAPERS as Partial<Record<string, string>>)[type] ??
  `${type[0]?.toUpperCase()}${type.slice(1).replaceAll("_", " ")}`;

const MONEY = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const money = (amount: number): string => MONEY.format(amount);

const city = (stop: LoadStop): string => stop.facility.city;

/** "Dallas to Memphis", or what a load with no such ends is. */
export function loadRoute(load: Load): string {
  if (load.kind === "administrative") return "Billing only";
  if (!load.stops) return load.loadNumber;
  const stops = load.stops;
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return "No stops yet";
  return stops.length === 1 ? city(first) : `${city(first)} to ${city(last)}`;
}

/** Where a load stands, worked out from its own record and the trips on its stops. */
export type Phase = "uncovered" | "planned" | "moving" | "delivered" | "extra" | "cancelled" | "invoiced";
export function phaseOf(load: Load): Phase {
  if (load.status === "cancelled" || load.status === "invoiced") return load.status;
  if (load.kind === "administrative") return "extra";
  if (load.deliveredAt) return "delivered";
  if (waiting(load).length || !load.stops?.length) return "uncovered";
  return load.stops.some((stop) => stop.trip?.actualArrival) ? "moving" : "planned";
}

export const PHASE: Record<Phase, string> = {
  uncovered: "Not on a trip",
  planned: "On a trip",
  moving: "Moving",
  delivered: "Delivered",
  extra: "To invoice",
  cancelled: "Cancelled",
  invoiced: "Invoiced",
};

/** The stops no trip is to work. */
export const waiting = (load: Load): LoadStop[] => (load.stops ?? []).filter((stop) => !stop.trip);

/** The trips a load is on, in the order they work it. */
export const tripsOf = (load: Load) => [
  ...new Map(
    (load.stops ?? []).flatMap((stop) => (stop.trip ? [[stop.trip.id, stop.trip] as const] : [])),
  ).values(),
];

export const nextStop = (load: Load): LoadStop | undefined =>
  load.stops?.find((stop) => !stop.trip?.actualDeparture);

/** When a load starts, for putting loads in order: the time of its first stop that has one. */
export function startOf(load: Load): number | undefined {
  const stop = load.stops?.find((s) => s.trip?.actualArrival ?? s.appointmentStart);
  const at = stop && (stop.trip?.actualArrival ?? stop.appointmentStart);
  return at ? Date.parse(at) : undefined;
}

export function booked(stop: LoadStop, now = Date.now()): string {
  if (!stop.appointmentStart) return "No appointment yet";
  const start = when(stop.appointmentStart, stop.timezone, now);
  return stop.appointmentEnd ? `${start} to ${when(stop.appointmentEnd, stop.timezone, now)}` : start;
}

/** What to know about a load's time now, in a few words. */
export function loadSays(load: Load, now = Date.now()): { title: string; tone: Tone } {
  const phase = phaseOf(load);
  const stop = phase === "uncovered" ? (waiting(load)[0] ?? load.stops?.[0]) : nextStop(load);
  if (phase === "delivered" && load.deliveredAt)
    return { title: `Delivered ${when(load.deliveredAt, undefined, now)}`, tone: "quiet" };
  if (phase === "cancelled" || phase === "invoiced" || phase === "extra" || !stop)
    return { title: PHASE[phase], tone: "quiet" };
  const does = stop.type === "pickup" ? "Picks up" : "Delivers";
  if (!stop.appointmentStart) return { title: `${does}, no appointment yet`, tone: "quiet" };
  if (stop.trip?.actualArrival) return { title: `At ${city(stop)} now`, tone: "good" };
  const due = Date.parse(stop.appointmentEnd ?? stop.appointmentStart);
  const time = when(stop.appointmentStart, stop.timezone, now);
  if (due < now) return { title: `Was due ${time}`, tone: "bad" };
  return {
    title: `${does} ${time}`,
    tone: phase === "uncovered" && due - now < DAY ? "watch" : "quiet",
  };
}

/** An item about a load, in the office's words. */
export function loadWords(
  item: Item,
  load?: Load,
  now = Date.now(),
): { title: string; tone: Tone; more: string } {
  const { facts, subject } = item;
  const what = load ? loadRoute(load) : subject.label;
  if (item.kind === "load_uncovered") {
    const stop = load?.stops?.find((s) => s.id === facts.loadStopId);
    const at = facts.appointmentStart ? Date.parse(facts.appointmentStart) : undefined;
    const end = facts.appointmentEnd ? Date.parse(facts.appointmentEnd) : at;
    const does = facts.stopType === "delivery" ? "delivery" : "pickup";
    return {
      title: `${what}, no trip for the ${does}`,
      tone: end !== undefined && end < now ? "bad" : "watch",
      more: facts.appointmentStart
        ? `The ${does} ${end !== undefined && end < now ? "was" : "is"} ${when(facts.appointmentStart, stop?.timezone, now)}.`
        : "",
    };
  }
  if (item.kind === "load_papers_missing")
    return {
      title: `${subject.label} needs its ${(facts.missingDocuments ?? []).map((type) => paper(type).toLowerCase()).join(" and ")}`,
      tone: "watch",
      more: facts.deliveredAt
        ? `Delivered ${when(facts.deliveredAt, undefined, now)}, and can't be invoiced without it.`
        : "It can't be invoiced without it.",
    };
  if (item.kind === "load_rate_missing")
    return {
      title: `${subject.label} has nothing to bill`,
      tone: "watch",
      more:
        load?.status === "cancelled"
          ? "Enter the fee for the truck ordered and not used."
          : "Enter what the customer pays.",
    };
  return { title: `${subject.label} needs a look`, tone: "watch", more: "" };
}

/** Whether an item can still be true of the load as it is now, which is read more often. */
export function loadStill(item: Item, load: Load): boolean {
  if (load.status === "invoiced") return false;
  if (item.kind === "load_uncovered")
    return load.status === "open" && waiting(load).some((stop) => stop.id === item.facts.loadStopId);
  if (item.kind === "load_rate_missing" && load.status === "open") return !((load.rateTotal ?? 0) > 0);
  return true;
}

export interface Candidate<T> {
  truck: T;
  /** The trip that it comes from, if it has one before. */
  after?: Trip;
  /** When and where it is free, on what is planned. */
  free: number;
  place: string;
  /** In a straight line to the pickup, if both places are known. */
  miles?: number;
  /** The trip that keeps it busy during the load. */
  busy?: Trip;
  /** Free in time to drive there, as far as is known. */
  fits: boolean;
}

// Roads are longer than a straight line, and a truck averages less than its speed.
const ROAD = 1.2;
const MPH = 50;

/** The trucks for a load, best first: free in time, then nearest. */
export function candidates<T extends { id: string }>(
  load: { from: number; to: number; at?: Position | undefined },
  trucks: T[],
  trips: Trip[],
  positions: Map<string, Position>,
  places: Map<string, Position>,
  now = Date.now(),
): Candidate<T>[] {
  return trucks
    .map((truck): Candidate<T> => {
      const runs = trips
        .filter((trip) => trip.truck?.id === truck.id && isOpen(trip))
        .flatMap((trip) => {
          const time = span(trip, now);
          return time ? [{ trip, ...time }] : [];
        });
      const busy = runs.find((run) => run.from < load.to && run.to > load.from)?.trip;
      const before = runs.filter((run) => run.to <= load.from).sort((a, b) => b.to - a.to)[0];
      const last = before?.trip.stops?.filter((stop) => !stop.skipped).at(-1);
      const where = last ? places.get(last.facility?.id ?? "") : positions.get(truck.id);
      const free = Math.max(now, before?.to ?? now);
      const miles = where && load.at ? straightMiles(where, load.at) : undefined;
      const drive = miles === undefined ? 0 : ((miles * ROAD) / MPH) * HOUR;
      return {
        truck,
        ...(before ? { after: before.trip } : {}),
        free,
        place: last ? (isAt(last) ? `In ${placeOf(last)}` : placeOf(last)) : "",
        ...(miles === undefined ? {} : { miles }),
        ...(busy ? { busy } : {}),
        fits: !busy && free + drive <= load.from,
      };
    })
    .sort(
      (a, b) =>
        Number(!!a.busy) - Number(!!b.busy) ||
        Number(b.fits) - Number(a.fits) ||
        (a.miles ?? Number.POSITIVE_INFINITY) - (b.miles ?? Number.POSITIVE_INFINITY) ||
        a.free - b.free,
    );
}

/** What to say about a truck beside the others. */
export function candidateSays(c: Candidate<unknown>, pickup: number, now = Date.now()): string {
  if (c.busy) return `On ${c.busy.tripNumber} at that time`;
  const away = c.miles === undefined ? "" : `about ${Math.round(c.miles)} miles away in a straight line`;
  const free = c.after
    ? `Free ${when(c.free, undefined, now)}${c.place ? ` in ${c.place.replace(/^In /, "")}` : ""} after ${c.after.tripNumber}`
    : "Free now";
  const tight = c.fits ? "" : `, with only ${duration((pickup - c.free) / MINUTE)} to get there`;
  return `${free}${away && `, ${away}`}${tight}`;
}
