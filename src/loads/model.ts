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
  tonu: "TONU",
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
  { ifta: "IFTA" }[type] ??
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
  if (!first || !last) return "No stops";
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
  uncovered: "Unassigned",
  planned: "On a trip",
  moving: "In transit",
  delivered: "Delivered",
  extra: "Not invoiced",
  cancelled: "Canceled",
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

/**
 * What becomes of a trip when a load on it is cancelled: it goes too when it carries nothing else and
 * the truck hasn't left a stop. Else it stays, and the load first has to come off it, if it still can.
 */
export function tripWith(
  load: Pick<Load, "id">,
  trip: Trip,
): "goes" | "carries more" | "under way" | "at its stop" | "picked up" {
  const stops = (trip.stops ?? []).filter((stop) => !stop.skipped);
  const left = stops.some((stop) => stop.actualDeparture);
  const more = trip.stops?.some((stop) => stop.load && stop.load.id !== load.id);
  if (!left && !more) return "goes";
  const reached = stops.filter((stop) => stop.load?.id === load.id && stop.actualArrival);
  if (reached.length) return reached.some((stop) => stop.actualDeparture) ? "picked up" : "at its stop";
  return left ? "under way" : "carries more";
}

export const nextStop = (load: Load): LoadStop | undefined =>
  load.stops?.find((stop) => !stop.trip?.actualDeparture);

/** When a load starts, for putting loads in order: the time of its first stop that has one. */
export function startOf(load: Load): number | undefined {
  const stop = load.stops?.find((s) => s.trip?.actualArrival ?? s.appointmentStart);
  const at = stop && (stop.trip?.actualArrival ?? stop.appointmentStart);
  return at ? Date.parse(at) : undefined;
}

export function booked(stop: LoadStop, now = Date.now()): string {
  if (!stop.appointmentStart) return "No appointment";
  const start = when(stop.appointmentStart, stop.timezone, now);
  return stop.appointmentEnd ? `${start} to ${when(stop.appointmentEnd, stop.timezone, now)}` : start;
}

/** The clock where a load ends: it was delivered at the time that its receiver's clock showed. */
const lastZone = (load: Load | undefined) => load?.stops?.at(-1)?.timezone;

/** What to know about a load's time now, in a few words. */
export function loadSays(load: Load, now = Date.now()): { title: string; tone: Tone } {
  const phase = phaseOf(load);
  const stop = phase === "uncovered" ? (waiting(load)[0] ?? load.stops?.[0]) : nextStop(load);
  if (phase === "delivered" && load.deliveredAt)
    return { title: `Delivered ${when(load.deliveredAt, lastZone(load), now)}`, tone: "quiet" };
  if (phase === "cancelled" || phase === "invoiced" || phase === "extra" || !stop)
    return { title: PHASE[phase], tone: "quiet" };
  const does = stop.type === "pickup" ? "Picks up" : "Delivers";
  if (stop.trip?.actualArrival) return { title: `At ${city(stop)} now`, tone: "good" };
  if (!stop.appointmentStart) return { title: `${does}, no appointment yet`, tone: "quiet" };
  const due = Date.parse(stop.appointmentEnd ?? stop.appointmentStart);
  const time = when(stop.appointmentStart, stop.timezone, now);
  const grace = (stop.arrivalGrace?.minutes ?? 0) * MINUTE;
  if (due < now) return { title: `Was due ${time}`, tone: due + grace < now ? "bad" : "watch" };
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
      title: `${what}, ${does} unassigned`,
      tone: end !== undefined && end < now ? "bad" : "watch",
      more: facts.appointmentStart
        ? `The ${does} ${end !== undefined && end < now ? "was" : "is"} ${when(facts.appointmentStart, stop?.timezone, now)}.`
        : "",
    };
  }
  if (item.kind === "load_papers_missing")
    return {
      title: `${subject.label} needs ${(facts.missingDocuments ?? []).map((type) => paper(type).toLowerCase()).join(" and ")}`,
      tone: "watch",
      more: facts.deliveredAt ? `Delivered ${when(facts.deliveredAt, lastZone(load), now)}.` : "",
    };
  if (item.kind === "load_rate_missing")
    return {
      title: `${subject.label} has no charges`,
      tone: "watch",
      more: load?.status === "cancelled" ? "Enter the TONU fee." : "Enter the rate.",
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
  /** The clock of that place. */
  zone?: string;
  /** In a straight line to the pickup, if both places are known. */
  miles?: number;
  /** The trip it delivered last, if nothing is planned for it before. */
  done?: Trip;
  /** The trip that keeps it busy during the load. */
  busy?: Trip;
  /** Why nobody can say when or where it is free: a trip with no times, or one that should have ended. */
  unsure?: { trip: Trip; why: "no times" | "late" };
  /** Known to be free in time to drive there. */
  fits: boolean;
}

// Roads are longer than a straight line, and a truck averages less than its speed.
const ROAD = 1.2;
const MPH = 50;

const drive = (miles: number): number => ((miles * ROAD) / MPH) * HOUR;

/** What is planned for a truck around a load. */
function around(truck: { id: string }, trips: Trip[], from: number, to: number, now: number) {
  const open = trips.filter((trip) => trip.truck?.id === truck.id && isOpen(trip));
  const runs = open.flatMap((trip) => {
    const time = span(trip, now);
    return time ? [{ trip, ...time }] : [];
  });
  const before = runs.filter((run) => run.to <= from).sort((a, b) => b.to - a.to)[0];
  return {
    done: trips
      .filter((trip) => trip.truck?.id === truck.id && trip.status === "delivered")
      .sort((a, b) => Date.parse(b.deliveredAt ?? "") - Date.parse(a.deliveredAt ?? ""))[0],
    busy: runs.find((run) => run.from < to && run.to > from)?.trip,
    before,
    last: before?.trip.stops?.filter((stop) => !stop.skipped).at(-1),
    untimed: open.find((trip) => !span(trip, now)),
  };
}

/** The places where trucks come free for a load, the latest first, to find how far each is from it. */
export const endsBefore = (
  load: { from: number; to: number },
  trucks: { id: string }[],
  trips: Trip[],
  now: number,
): string[] => [
  ...new Set(
    trucks
      .map((truck) => around(truck, trips, load.from, load.to, now))
      .filter(({ busy, last }) => !busy && last?.facility)
      .sort((a, b) => (b.before?.to ?? 0) - (a.before?.to ?? 0))
      .flatMap(({ last }) => last?.facility?.id ?? []),
  ),
];

/** The trucks for a load, best first: free in time, then not known to be, each nearest first. */
export function candidates<T extends { id: string }>(
  load: { from: number; to: number; at?: Position | undefined },
  trucks: T[],
  trips: Trip[],
  positions: Map<string, Position>,
  places: Map<string, Position>,
  now = Date.now(),
): Candidate<T>[] {
  const rank = (c: Candidate<T>) =>
    c.busy ? 3 : c.fits ? 0 : c.unsure || c.miles === undefined || !load.at ? 1 : 2;
  return trucks
    .map((truck): Candidate<T> => {
      const { busy, before, done, last, untimed } = around(truck, trips, load.from, load.to, now);
      const here = positions.get(truck.id);
      const end = last && places.get(last.facility?.id ?? "");
      const where = last ? end : here;
      const underway = !!last && !last.actualArrival;
      // It can't be free before it could get to its last stop from where it is now.
      const reach = underway && here && end ? now + drive(straightMiles(here, end)) : now;
      const late = underway && !!before && before.to <= now;
      const unsure = untimed
        ? { trip: untimed, why: "no times" as const }
        : late && !(here && end)
          ? { trip: before.trip, why: "late" as const }
          : undefined;
      const free = Math.max(before?.to ?? now, reach, now);
      const miles = where && load.at ? straightMiles(where, load.at) : undefined;
      return {
        truck,
        ...(before ? { after: before.trip } : done ? { done } : {}),
        free,
        ...(last ? { zone: last.timezone } : {}),
        place: last ? (isAt(last) ? `In ${placeOf(last)}` : placeOf(last)) : "",
        ...(miles === undefined ? {} : { miles }),
        ...(busy ? { busy } : {}),
        ...(unsure ? { unsure } : {}),
        fits: !busy && !unsure && miles !== undefined && free + drive(miles) <= load.from,
      };
    })
    .sort(
      (a, b) =>
        rank(a) - rank(b) || (a.miles ?? Number.MAX_VALUE) - (b.miles ?? Number.MAX_VALUE) || a.free - b.free,
    );
}

/** Who drives a truck before a load, on its trips. Not whoever is on it during the load: they are taken. */
export const lately = ({ after, done }: Candidate<unknown>): Trip | undefined => after ?? done;

/** The one driver likely to go on with a truck nobody is seated in, unless they sit in another by now. */
export function likelyDriver(
  c: Candidate<{ driverIds: string[] }>,
  trucks: { driverIds: string[] }[],
): string | undefined {
  const [driver, ...others] = lately(c)?.drivers ?? [];
  if (!driver || others.length || c.truck.driverIds.length) return undefined;
  return trucks.some(({ driverIds }) => driverIds.includes(driver.id)) ? undefined : driver.id;
}

/** Who drives a truck that nobody is seated in. */
export function driverSays(c: Candidate<unknown>): string {
  const trip = [lately(c), c.busy].find((one) => one?.drivers.length);
  return trip
    ? `no driver seated (${trip.drivers.map(({ name }) => name).join(" and ")} on ${trip.tripNumber})`
    : "no driver seated";
}

/** What to say about a truck beside the others. */
export function candidateSays(c: Candidate<unknown>, pickup: number, now = Date.now()): string {
  if (c.busy) return `On ${c.busy.tripNumber} at that time`;
  if (c.unsure?.why === "no times") return `On ${c.unsure.trip.tripNumber}, no times set`;
  if (c.unsure) return `Late on ${c.unsure.trip.tripNumber}, availability unknown`;
  const away = c.miles === undefined ? "distance unknown" : `~${Math.round(c.miles)} mi away (straight line)`;
  const free = c.after
    ? `Free ${when(c.free, c.zone, now)}${c.place ? ` in ${c.place.replace(/^In /, "")}` : ""} after ${c.after.tripNumber}`
    : "Free now";
  const tight =
    c.fits || c.miles === undefined
      ? ""
      : c.free >= pickup
        ? ", after the pickup time"
        : `, ${duration((pickup - c.free) / MINUTE)} to get there`;
  return `${free}, ${away}${tight}`;
}
