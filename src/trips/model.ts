import type { Result } from "@olliefms/sdk";
import { clock, dayOf, duration, HOUR, MINUTE, when } from "../time.js";

export type Trip = Result<"trips.get">;
export type Stop = NonNullable<Trip["stops"]>[number];
export type Status = Trip["status"];
/** The trips the lists on screen share: all that aren't closed or cancelled. */
export interface OpenTrips {
  trips: Trip[];
  /** There are more than could be read. */
  more: boolean;
}
export type HoursPlan = Result<"trips.hoursPlan">;
export type Tone = "bad" | "watch" | "good" | "quiet";

export const STATUS: Record<Status, string> = {
  planned: "Planned",
  assigned: "Not dispatched",
  dispatched: "Dispatched",
  in_transit: "In transit",
  delivered: "Delivered",
  completed: "Closed",
  cancelled: "Canceled",
};

const VERB: Partial<Record<Stop["type"], [doing: string, done: string]>> = {
  pickup: ["Pick up,", "Picked up,"],
  delivery: ["Deliver,", "Delivered,"],
  relay: ["Relay,", "Relayed,"],
  empty_move: ["Empty move to", "Moved empty to"],
  fuel: ["Fuel,", "Fueled,"],
  maintenance: ["Shop,", "Shop done,"],
};
/** What a stop is where nothing is done there: its title is then only its name. */
export const KIND: Partial<Record<Stop["type"], string>> = { terminal: "Terminal", waypoint: "Waypoint" };

export const stopTitle = (stop: Stop): string =>
  [VERB[stop.type]?.[stop.actualDeparture ? 1 : 0], stop.label ?? stop.name].filter(Boolean).join(" ");
/** Whether a trip has another place in a stop's town, so that the town alone doesn't say which is meant. */
const alike = ({ facility }: Stop, trip?: Pick<Trip, "stops">): boolean =>
  !!trip?.stops?.some(
    ({ skipped, facility: other }) =>
      !skipped &&
      other &&
      other.id !== facility?.id &&
      other.city === facility?.city &&
      other.state === facility?.state,
  );
/** What is done at a stop, if anything, for where the line above already names the place. */
export const task = (stop: Stop): string =>
  VERB[stop.type]?.[stop.actualDeparture ? 1 : 0].replace(/,$| to$/, "") ?? "";
/** A stop by its town, or by its own name among others of its trip in the same town. */
export const place = (stop: Stop, trip?: Pick<Trip, "stops">): string =>
  stop.facility && !alike(stop, trip) ? stop.facility.city : (stop.label ?? stop.name);
export const standing = (stop: Stop, trip?: Pick<Trip, "stops">): string =>
  `${stop.facility && !alike(stop, trip) ? "In" : "At"} ${place(stop, trip)}`;

export const ISSUES: Record<Stop["facilityIssues"][number], string> = {
  closed: "Closed at the scheduled time",
  appointment_required: "Appointment required, none scheduled",
};

export const SERVICE: Record<NonNullable<Stop["serviceType"]>, string> = {
  pre_loaded: "Preloaded",
  live_load: "Live load",
  live_unload: "Live unload",
  drop_and_hook: "Drop and hook",
  relay: "Relay",
};

export const isOpen = (trip: Trip): boolean =>
  trip.status === "planned" ||
  trip.status === "assigned" ||
  trip.status === "dispatched" ||
  trip.status === "in_transit";

export const isListed = (trip: Trip): boolean => isOpen(trip) || trip.status === "delivered";

/** Whether a stop can be passed by, or put back: on a trip under way, before that stop or a later one is reached. */
export function maySkip(trip: Trip, stop: Stop): boolean {
  const stops = trip.stops ?? [];
  const from = stops.findIndex(({ id }) => id === stop.id);
  return (
    (trip.status === "dispatched" || trip.status === "in_transit" || trip.status === "delivered") &&
    from >= 0 &&
    !stops.slice(from).some((later) => later.actualArrival)
  );
}

/** The stop a trip is at or heading to. */
export const currentStop = (trip: Trip): Stop | undefined =>
  trip.stops?.find((stop) => !stop.skipped && !stop.actualDeparture);

/** Whether a trip's truck is out on it. */
export const running = ({ status }: Trip): boolean => status === "in_transit" || status === "dispatched";

/** Whether the truck stands at its current stop. */
export const isAt = (stop: Stop | undefined): boolean => !!stop?.actualArrival && !stop.actualDeparture;

/** Where a trip starts from: the last stop of the trip its truck ran before it. */
export interface Origin {
  /** Null where that trip isn't for this person to open. */
  tripId: string | null;
  tripNumber: string | null;
  facilityId: string | null;
  name: string;
  /** "Dallas, TX", where it is known. */
  city: string | null;
  at: string | null;
  /** What `at` is, when it isn't the time the truck left or came. */
  source: "" | "ETA" | "Due";
  timezone: string | null | undefined;
  left: boolean;
}

/** The end of the trip before, as the trip after it starts there. Nobody knows where a canceled trip ended. */
export function endOf(before: Trip | undefined): Origin | undefined {
  const last = before?.stops?.findLast(({ skipped }) => !skipped);
  if (!before || !last || before.status === "cancelled") return undefined;
  return {
    tripId: before.id,
    tripNumber: before.tripNumber,
    facilityId: last.facility?.id ?? null,
    name: last.label ?? last.name,
    city: last.facility ? `${last.facility.city}, ${last.facility.state}` : null,
    at: last.actualDeparture ?? arrival(last),
    source:
      last.actualDeparture || last.actualArrival ? "" : last.eta ? "ETA" : last.appointmentStart ? "Due" : "",
    timezone: last.timezone,
    left: !!last.actualDeparture,
  };
}

/** The start as the trip itself has it, for whoever can't open the trip before. */
export function originOf({ origin }: Trip): Origin | null {
  if (!origin) return null;
  const { tripId, tripNumber, facility, timezone, departedAt } = origin;
  return {
    tripId,
    tripNumber,
    facilityId: facility.id,
    name: facility.name,
    city: `${facility.city}, ${facility.state}`,
    at: departedAt,
    source: "",
    timezone,
    left: !!departedAt,
  };
}

/** The legs of a trip that are driven empty, by the stop each goes to, with their miles where known. */
export function emptyLegs(
  trip: Trip,
  legs: { stopId: string; loaded: boolean; miles: number | null; fromStopId: string | null }[],
  origin: Origin | null | undefined,
): Map<string, number | null> {
  const siteOf = (id: string | null) =>
    id === null ? origin?.facilityId : trip.stops?.find((stop) => stop.id === id)?.facility?.id;
  const driven = legs.filter(({ loaded, fromStopId, stopId, miles }) => {
    const from = siteOf(fromStopId);
    return !loaded && miles !== 0 && (!from || from !== siteOf(stopId));
  });
  const empty = driven.filter(({ fromStopId }) => fromStopId !== null || origin);
  const suggested = new Map(trip.suggestedMiles?.legs.map(({ stopId, miles }) => [stopId, miles]));
  // Entered miles are for the whole trip, so they are one leg's only where there is one.
  const entered = driven.length === 1 ? trip.deadheadMiles : null;
  return new Map(
    empty.map(({ stopId, miles }) => [stopId, entered ?? miles ?? suggested.get(stopId) ?? null]),
  );
}

const begins = (trip: Trip): number | undefined => {
  const times = (trip.stops ?? []).flatMap((stop) => {
    const at = stop.skipped ? null : arrival(stop);
    return at ? [Date.parse(at)] : [];
  });
  return times.length ? Math.min(...times) : undefined;
};

/**
 * The trip this one most likely follows: the one its truck starts right before it. Where that isn't
 * plain, none is named: an older trip would give the wrong start and the wrong empty miles.
 */
export function likelyBefore(trip: Trip, others: Trip[], now: number): Trip | undefined {
  const start = begins(trip);
  const runs = others.filter(
    (one) => one.id !== trip.id && one.truck?.id === trip.truck?.id && one.status !== "cancelled",
  );
  if (start === undefined || !trip.truck || runs.some((one) => begins(one) === undefined)) return undefined;
  const [last] = runs
    .filter((one) => (begins(one) ?? start) < start)
    .sort((a, b) => (begins(b) ?? 0) - (begins(a) ?? 0));
  const end = last && endOf(last);
  if (!end || others.some((one) => one.previousTripId === last.id)) return undefined;
  // One that never set out can't be behind a truck that is on this trip, and is in doubt once its time is over.
  // Nor is an older one named then: the truck may have run it with nobody saying so.
  if (isOpen(last) && !running(last)) {
    const due = last.stops?.findLast((stop) => !stop.skipped)?.appointmentEnd ?? end.at;
    if (running(trip) || (due && Date.parse(due) < now)) return undefined;
  }
  const finish = span({ ...trip, status: "planned" })?.to ?? start;
  return end.at && Date.parse(end.at) <= finish ? last : undefined;
}

/** What the number of a stop is called. */
export const numberName = ({ type }: Stop): string =>
  type === "pickup" ? "Pickup number" : type === "delivery" ? "Delivery number" : "Number";

/** "1 mile", "1,250 miles" */
export function milesSay(count: number): string {
  const whole = Math.round(count);
  return `${whole.toLocaleString("en-US")} ${whole === 1 ? "mile" : "miles"}`;
}

/** Whether somebody wrote anything about a stop that its row doesn't show. */
export const hasNotes = ({ notes, loadStop, load, facility }: Stop): boolean =>
  !!(notes || loadStop?.notes || load?.specialInstructions || facility?.driverInstructions);

/**
 * When a truck gets to a stop, as the stops list and the maps both say it. An ETA that passed with nobody
 * there says nothing any more.
 */
export function expected(stop: Stop, planned: { arriveAt: string } | undefined, now: number) {
  const time = stop.eta ?? planned?.arriveAt;
  const zone = stop.timezone;
  // The people on the road said one time and their hours say a later one: worth a call.
  const doubt = !!stop.eta && !!planned && Date.parse(planned.arriveAt) - Date.parse(stop.eta) > 15 * MINUTE;
  return {
    passed: !!stop.eta && now - Date.parse(stop.eta) > 15 * MINUTE,
    says: time ? `${stop.eta ? "ETA" : "Estimated"} ${when(time, zone, now)}` : "",
    doubt: doubt ? `Projected from driver's hours: ${when(planned.arriveAt, zone, now)}` : "",
  };
}

/**
 * What the server lets somebody change at a stop: `office` holds stops:write, others give times on their own
 * trip. Times are fixed once a later stop is reached, and a booking once this one is.
 */
export function changesAt(trip: Trip, stop: Stop, office: boolean) {
  const rolling = trip.status === "dispatched" || trip.status === "in_transit";
  const open = isOpen(trip) || trip.status === "delivered";
  const stops = trip.stops ?? [];
  const after = stops.slice(stops.findIndex(({ id }) => id === stop.id) + 1);
  const reached = !!stop.actualArrival;
  const settled = after.some(({ actualArrival }) => actualArrival);
  const times = office
    ? open && !settled && (reached || !stop.skipped)
    : !settled && (reached ? rolling || trip.status === "delivered" : rolling && !stop.skipped);
  return {
    record: rolling && currentStop(trip)?.id === stop.id,
    times,
    notes: office && open,
    booking: open && !!stop.loadStop,
    booked: reached,
  };
}

type Document = Result<"documents.get">;
/**
 * A stop's papers, each once: its own, and those of its load that name no stop but can only be from here,
 * as the load has no other such stop on the trip.
 */
export function papersAt(stop: Stop, stops: Stop[], found: Document[]): Document[] {
  const alike = stops.filter((s) => s.type === stop.type && s.load?.id === stop.load?.id && !s.skipped);
  const paper = stop.type === "pickup" ? "bol" : stop.type === "delivery" ? "pod" : undefined;
  const usual = alike.length === 1 ? paper : undefined;
  const mine = [stop.id, stop.loadStop?.id];
  return [...new Map(found.map((document) => [document.id, document])).values()].filter(
    ({ links, type, archivedAt }) => {
      if (archivedAt) return false;
      const stops = links.filter(({ kind }) => kind === "tripStop" || kind === "loadStop");
      return stops.length ? stops.some(({ id }) => mine.includes(id)) : type === usual;
    },
  );
}

/** The load numbers a trip carries, in the order it picks them up. */
export const loadsOf = (trip: Trip) => [
  ...new Map((trip.stops ?? []).flatMap((s) => (s.load ? [[s.load.id, s.load] as const] : []))).values(),
];

/** "Dallas to Memphis", or what a trip with no such ends is for. */
export function routeName(trip: Trip): string {
  const stops = (trip.stops ?? []).filter((stop) => !stop.skipped);
  const first = stops[0];
  const last = stops.at(-1);
  if (!trip.stops) return trip.tripNumber;
  if (!first || !last) return "no stops yet";
  if (stops.length === 1) return first.label ?? stopTitle(first);
  // Back where it began: what lies between says more than the same place twice.
  const all = stops.slice(1, -1).filter((stop) => stop.facility?.id !== first.facility?.id);
  // It didn't go out to buy fuel, unless there is nothing else.
  const unfueled = all.filter(({ type }) => type !== "fuel");
  const worked = unfueled.filter(({ type }) => type !== "waypoint");
  const between = [worked, unfueled, all].find((some) => some.length) ?? [];
  if (first.facility && first.facility.id === last.facility?.id && between.length) {
    const [only, ...more] = between;
    const from = place(first, trip);
    return only && !more.length ? `${from} to ${place(only, trip)} and back` : `${from}, round trip`;
  }
  return `${place(first, trip)} to ${place(last, trip)}`;
}

/** The time a stop is expected or was reached, on the best knowledge there is. */
export const arrival = (stop: Stop): string | null =>
  stop.actualArrival ?? stop.eta ?? stop.appointmentStart ?? null;

export function appointment(
  stop: Stop,
  now = Date.now(),
  /** A time said just before it: on the same day, the day isn't said again. */
  beside?: string | null,
): string | undefined {
  if (stop.unscheduled) return "No appointment";
  if (!stop.appointmentStart) return undefined;
  const { appointmentStart, appointmentEnd, timezone } = stop;
  const sameDay = appointmentEnd && dayOf(appointmentStart, timezone) === dayOf(appointmentEnd, timezone);
  const end = appointmentEnd
    ? ` to ${sameDay ? clock(appointmentEnd, timezone) : when(appointmentEnd, timezone, now)}`
    : "";
  const own = !stop.load && stop.appointmentKind !== "appointment";
  const kind = stop.appointmentKind === "fcfs" ? "First come, first served" : own ? "Planned" : "Appointment";
  const told = beside && dayOf(beside, timezone) === dayOf(appointmentStart, timezone);
  return `${kind} ${told ? clock(appointmentStart, timezone) : when(appointmentStart, timezone, now)}${end}`;
}

/** Whether a truck came, or is still to come, after the time booked and yet isn't late. */
export function withinGrace(stop: Stop, now: number): boolean {
  const due = Date.parse(stop.appointmentEnd ?? stop.appointmentStart ?? "");
  const until = due + (stop.arrivalGrace?.minutes ?? 0) * MINUTE;
  if (!(until > due) || stop.skipped) return false;
  // Where arriving and leaving are the same moment, nobody knows when it came.
  if (stop.actualArrival) return stop.lateMinutes === 0 && Date.parse(stop.actualArrival) - due >= MINUTE;
  if (!stop.eta || stop.runningLateMinutes) return false;
  // A truck that finds the gate shut has come only when it opens.
  const comes = Math.max(Date.parse(stop.eta), Date.parse(stop.etaOpensAt ?? stop.eta));
  return comes - due >= MINUTE && comes <= until && comes >= now;
}

/**
 * How a trip is going, in the words somebody would use on the phone. An ETA that has
 * passed with nobody arriving says nothing any more, so the clock takes over from it.
 */
export function headline(trip: Trip, now = Date.now(), plan?: HoursPlan): { title: string; tone: Tone } {
  const stop = currentStop(trip);
  if (trip.status === "cancelled") return { title: "Canceled", tone: "quiet" };
  if (trip.status === "completed") return { title: `Closed, ${routeName(trip)}`, tone: "quiet" };
  if (trip.status === "delivered") return { title: `Done, ${routeName(trip)}`, tone: "good" };
  if (!stop) return { title: routeName(trip), tone: "quiet" };
  if (trip.status === "planned" || trip.status === "assigned") {
    const starts = arrival(stop);
    const what =
      trip.status === "planned"
        ? !trip.truck
          ? "No truck"
          : trip.drivers.length
            ? "Planned"
            : "No driver"
        : "Not dispatched";
    return {
      title: `${what}, ${routeName(trip)}`,
      tone: starts && Date.parse(starts) - now < 4 * HOUR ? "watch" : "quiet",
    };
  }
  if (isAt(stop)) {
    const came = Date.parse(stop.actualArrival as string);
    // Coming early is the truck's own wait: the stop's starts with its appointment.
    const held = now - Math.max(came, stop.appointmentStart ? Date.parse(stop.appointmentStart) : 0);
    return {
      title: `${standing(stop, trip)} for ${duration((now - came) / MINUTE)}`,
      tone: held > 2 * HOUR ? "watch" : "good",
    };
  }
  const end = stop.appointmentEnd ?? stop.appointmentStart;
  const due = end ? Date.parse(end) : Number.POSITIVE_INFINITY;
  const eta = stop.eta ? Date.parse(stop.eta) : undefined;
  if (stop.runningLateMinutes && eta && eta >= now)
    return { title: `${duration(stop.runningLateMinutes)} late to ${place(stop, trip)}`, tone: "bad" };
  // Somebody who may not see a grace, such as a driver, is told of no lateness that the server doesn't say.
  const untold = !!stop.load && stop.arrivalGrace === null;
  if (untold && end && due < now && !(eta && now - eta > 15 * MINUTE))
    return {
      title: `${place(stop, trip)} was due ${when(end, stop.timezone, now)}`,
      tone: "watch",
    };
  // Up to here it isn't late yet. How late it is counts from the appointment all the same.
  const until = untold ? Number.POSITIVE_INFINITY : due + (stop.arrivalGrace?.minutes ?? 0) * MINUTE;
  if (until < now)
    return eta && eta >= now
      ? { title: `${duration((eta - due) / MINUTE)} late to ${place(stop, trip)}`, tone: "bad" }
      : { title: `${duration((now - due) / MINUTE)}+ late to ${place(stop, trip)}`, tone: "bad" };
  const short = plan?.verdict === "late" && plan.stops.find((s) => s.lateMinutes > 0);
  if (short) {
    const where = trip.stops?.find((s) => s.id === short.tripStopId);
    return {
      title: `Short on hours, about ${duration(short.lateMinutes)} late to ${where ? place(where, trip) : short.name}`,
      tone: "bad",
    };
  }
  if (eta && now - eta > 15 * MINUTE)
    return {
      title: `ETA to ${place(stop, trip)} passed ${duration((now - eta) / MINUTE)} ago`,
      tone: "watch",
    };
  const begun = trip.stops?.some((s) => s.actualArrival);
  return {
    title: begun ? `En route to ${place(stop, trip)}` : `Dispatched, ${routeName(trip)}`,
    tone: "good",
  };
}

export interface Segment {
  kind: "loaded" | "empty" | "stop" | "rest";
  from: number;
  to: number;
  /** Worked out by the hours planner, or guessed, rather than reported. */
  estimated: boolean;
  label: string;
}

const REST = new Set(["break", "rest", "split_rest", "recap", "restart"]);

/**
 * A trip as stretches of time: what happened, from the stops' actual times, then
 * what the hours plan expects. Without a plan, the drive to each stop's ETA or
 * appointment, and nothing said about how long the stop takes.
 */
export function segments(trip: Trip, plan: HoursPlan | undefined, now = Date.now()): Segment[] {
  const stops = (trip.stops ?? []).filter((stop) => !stop.skipped);
  const out: Segment[] = [];
  const aboard = new Set<string>();
  /** Loaded or empty on the way to each stop. */
  const drive = new Map<string, "loaded" | "empty">();
  for (const stop of stops) {
    drive.set(stop.id, aboard.size ? "loaded" : "empty");
    if (stop.load && stop.type === "pickup") aboard.add(stop.load.id);
    if (stop.load && stop.type === "delivery") aboard.delete(stop.load.id);
  }
  const add = (kind: Segment["kind"], from: number, to: number, estimated: boolean, label: string) => {
    if (to > from) out.push({ kind, from, to, estimated, label });
  };

  let left: number | undefined;
  for (const stop of stops) {
    if (!stop.actualArrival) {
      if (left !== undefined) add(drive.get(stop.id) ?? "empty", left, now, false, `To ${place(stop, trip)}`);
      break;
    }
    const came = Date.parse(stop.actualArrival);
    if (left !== undefined) add(drive.get(stop.id) ?? "empty", left, came, false, `To ${place(stop, trip)}`);
    left = stop.actualDeparture ? Date.parse(stop.actualDeparture) : undefined;
    add("stop", came, left ?? now, false, place(stop, trip));
  }

  if (plan) {
    for (const event of plan.events) {
      const id = event.stop === null ? undefined : plan.stops[event.stop]?.tripStopId;
      const stop = stops.find((s) => s.id === id);
      const kind = REST.has(event.type) ? "rest" : event.type === "drive" ? drive.get(id ?? "") : "stop";
      const label =
        event.type === "break"
          ? "Break"
          : kind === "rest"
            ? "Rest"
            : stop
              ? kind === "stop"
                ? place(stop, trip)
                : `To ${place(stop, trip)}`
              : "";
      add(kind ?? "empty", Math.max(now, Date.parse(event.from)), Date.parse(event.to), true, label);
    }
  } else if (isOpen(trip)) {
    let from = left ?? (isAt(currentStop(trip)) || trip.status === "in_transit" ? now : undefined);
    for (const stop of stops) {
      if (stop.actualArrival) continue;
      const due = arrival(stop);
      if (!due) break;
      if (from !== undefined)
        add(
          drive.get(stop.id) ?? "empty",
          Math.max(from, now),
          Date.parse(due),
          true,
          `To ${place(stop, trip)}`,
        );
      from = Date.parse(due);
    }
  }
  // One stretch, drawn once: the part before now and the part after it stay apart only by how sure they are.
  return out.reduce<Segment[]>((joined, next) => {
    const last = joined.at(-1);
    if (
      last &&
      last.kind === next.kind &&
      last.label === next.label &&
      last.estimated === next.estimated &&
      next.from - last.to < MINUTE
    )
      last.to = next.to;
    else joined.push({ ...next });
    return joined;
  }, []);
}

/** A stretch as it is drawn: cut to the hours shown, or several that would be too narrow to tell apart. */
export interface Block extends Segment {
  /** How many stops it stands for, where it stands for several. */
  stops?: number;
  /** What it stands for, in order. */
  parts: Segment[];
}

/** Narrower than this, in pixels, a stretch can't be told from the one beside it. */
const NARROW = 12;

/**
 * Stretches as blocks on a line that shows `from` to `to` in `width` pixels. Stops that follow
 * each other too closely to draw apart become one block, which says how many there are.
 */
export function blocks(all: Segment[], from: number, to: number, width: number): Block[] {
  const pixels = ({ from: a, to: b }: Segment) => ((b - a) / (to - from)) * width;
  const out: Block[] = [];
  let run: Block[] = [];
  const close = () => {
    // Work before the first drive is at no stop. Two in one city are two: there is a drive between them.
    const stops = run.filter(({ kind, label }) => kind === "stop" && label).length;
    const [first, last] = [run[0], run.at(-1)];
    if (first && last && stops > 1)
      out.push({
        ...first,
        kind: "stop",
        to: last.to,
        label: `${stops} stops`,
        stops,
        parts: run.flatMap(({ parts }) => parts),
      });
    else out.push(...run);
    run = [];
  };
  for (const one of all) {
    if (one.to <= from || one.from >= to) continue;
    const block = { ...one, from: Math.max(one.from, from), to: Math.min(one.to, to), parts: [one] };
    const last = run.at(-1);
    // What happened and what is only expected are never one block.
    if (last && (last.estimated !== one.estimated || block.from - last.to >= MINUTE)) close();
    if (pixels(block) < NARROW && one.kind !== "rest") run.push(block);
    else {
      close();
      out.push(block);
    }
  }
  close();
  return out;
}

/** The first and last moment a trip is known or expected to run, if any: the server's own rule for its lists. */
export function span(trip: Trip, now = Date.now()): { from: number; to: number } | undefined {
  const times = (trip.stops ?? [])
    .filter((stop) => !stop.skipped)
    .flatMap(({ actualArrival, actualDeparture, eta, appointmentStart, appointmentEnd }) =>
      actualDeparture
        ? [actualArrival, actualDeparture]
        : actualArrival
          ? [actualArrival, later(actualArrival, appointmentStart)]
          : [eta, appointmentStart, appointmentEnd],
    )
    .flatMap((iso) => (iso ? [Date.parse(iso)] : []));
  if (!times.length) return undefined;
  // A truck sent out is on the road until somebody says that it's done.
  if (trip.status === "dispatched" || trip.status === "in_transit") times.push(now);
  return { from: Math.min(...times), to: Math.max(...times) };
}

const later = (a: string, b: string | null | undefined) => (b && Date.parse(b) > Date.parse(a) ? b : a);

export interface Lane {
  id: string;
  truck: Trip["truck"];
  drivers: Trip["drivers"];
  trips: Trip[];
}

/** Trips by the truck that runs them, each truck's in order of time. A trip with no truck is on its own, and first. */
export function lanes(trips: Trip[], now = Date.now()): Lane[] {
  const byTruck = new Map<string, Lane>();
  const start = (trip: Trip) => span(trip, now)?.from ?? Number.POSITIVE_INFINITY;
  for (const trip of [...trips].sort((a, b) => start(a) - start(b))) {
    // Trips still to get a truck have nothing to do with each other.
    const id = trip.truck?.id ?? `none:${trip.id}`;
    const lane = byTruck.get(id) ?? { id, truck: trip.truck, drivers: trip.drivers, trips: [] };
    if (!lane.drivers.length) lane.drivers = trip.drivers;
    lane.trips.push(trip);
    byTruck.set(id, lane);
  }
  return [...byTruck.values()].sort((a, b) =>
    (a.truck?.unitNumber ?? "").localeCompare(b.truck?.unitNumber ?? "", "en", { numeric: true }),
  );
}

export const crew = (drivers: Trip["drivers"]): string =>
  drivers.map((driver) => driver.name).join(" and ") || "No driver";

/** Late, held up, past due without word, or about to start undispatched. */
export const needsSomeone = (trip: Trip, now = Date.now()): boolean =>
  isOpen(trip) && ["bad", "watch"].includes(headline(trip, now).tone);

type Hours = HoursPlan["drivers"][number]["hoursAtEnd"];
/** What can still be driven before a long rest: a driver runs out of whichever limit comes first. */
export const beforeRest = (hours: NonNullable<Hours>): number =>
  Math.min(hours.driveMinutes, hours.windowMinutes, hours.cycleMinutes);

/** "4h left to drive", or both of a team's. */
export function leftToDrive(hours: (Hours | undefined)[]): string | undefined {
  const left = hours.flatMap((h) => (h ? [duration(beforeRest(h))] : []));
  return left.length ? `${left.join(" and ")} left to drive` : undefined;
}

/** Whether a trip runs in a span of time, as the server's list counts it. */
export function runsIn(trip: Trip, from: number, to: number, now = Date.now()): boolean {
  const runs = span(trip, now);
  return !!runs && runs.to >= from && runs.from < to;
}

/** On its first stop within hours, and the driver hasn't been told. */
export function isDueOut(trip: Trip, now = Date.now()): boolean {
  const starts = arrivalOf(currentStop(trip));
  return trip.status === "assigned" && starts !== undefined && starts - now < 4 * HOUR;
}
const arrivalOf = (stop: Stop | undefined) => {
  const at = stop && arrival(stop);
  return at ? Date.parse(at) : undefined;
};

/** Which of a trip's trailers its truck doesn't pull, and what it pulls instead. */
export function hitched(trip: Pick<Trip, "trailers">, pulled: string[]) {
  const planned = trip.trailers.map(({ id }) => id);
  return {
    missing: trip.trailers.filter(({ id }) => !pulled.includes(id)).map(({ unitNumber }) => unitNumber),
    instead: pulled.filter((id) => !planned.includes(id)),
  };
}
