import type { Result } from "@olliefms/sdk";
import { clock, duration, HOUR, MINUTE, when } from "../time.js";

export type Trip = Result<"trips.get">;
export type Stop = NonNullable<Trip["stops"]>[number];
export type Status = Trip["status"];
export type HoursPlan = Result<"trips.hoursPlan">;
export type Tone = "bad" | "watch" | "good" | "quiet";

export const STATUS: Record<Status, string> = {
  planned: "Planned",
  assigned: "Not dispatched",
  dispatched: "Dispatched",
  in_transit: "Under way",
  delivered: "Delivered",
  completed: "Closed",
  cancelled: "Cancelled",
};

const VERB: Record<Stop["type"], [doing: string, done: string]> = {
  pickup: ["Pick up", "Picked up"],
  delivery: ["Deliver", "Delivered"],
  relay: ["Relay", "Relayed"],
  empty_move: ["Empty move to", "Moved empty to"],
  fuel: ["Fuel", "Fuelled"],
  terminal: ["Terminal", "Stopped at"],
  maintenance: ["Shop", "Shop done"],
  waypoint: ["Pass", "Passed"],
};

export const stopTitle = (stop: Stop): string =>
  `${VERB[stop.type][stop.actualDeparture ? 1 : 0]}, ${stop.label ?? stop.name}`;
export const place = (stop: Stop): string => (stop.facility ? stop.facility.city : stop.name);

export const isOpen = (trip: Trip): boolean =>
  trip.status === "planned" ||
  trip.status === "assigned" ||
  trip.status === "dispatched" ||
  trip.status === "in_transit";

/** The stop a trip is at or heading to. */
export const currentStop = (trip: Trip): Stop | undefined =>
  trip.stops?.find((stop) => !stop.skipped && !stop.actualDeparture);

/** Whether the truck stands at its current stop. */
export const isAt = (stop: Stop | undefined): boolean => !!stop?.actualArrival && !stop.actualDeparture;

/** The load numbers a trip carries, in the order it picks them up. */
export const loadsOf = (trip: Trip) => [
  ...new Map((trip.stops ?? []).flatMap((s) => (s.load ? [[s.load.id, s.load] as const] : []))).values(),
];

/** "Dallas to Memphis", or what a trip with no such ends is for. */
export function routeName(trip: Trip): string {
  const stops = (trip.stops ?? []).filter((stop) => !stop.skipped);
  const first = stops[0];
  const last = stops.at(-1);
  if (!first || !last) return "No stops yet";
  if (stops.length === 1) return first.label ?? stopTitle(first);
  return `${place(first)} to ${place(last)}`;
}

/** The time a stop is expected or was reached, on the best knowledge there is. */
export const arrival = (stop: Stop): string | null =>
  stop.actualArrival ?? stop.eta ?? stop.appointmentStart ?? null;

export function appointment(stop: Stop, now = Date.now()): string | undefined {
  if (stop.unscheduled) return "No appointment yet";
  if (!stop.appointmentStart) return undefined;
  const end = stop.appointmentEnd ? ` to ${clock(stop.appointmentEnd, stop.timezone)}` : "";
  return `Appointment ${when(stop.appointmentStart, stop.timezone, now)}${end}`;
}

/** How a trip is going, in the words somebody would use on the phone. */
export function headline(trip: Trip, now = Date.now()): { title: string; tone: Tone } {
  const stop = currentStop(trip);
  if (trip.status === "cancelled") return { title: "Cancelled", tone: "quiet" };
  if (trip.status === "completed") return { title: `Closed, ${routeName(trip)}`, tone: "quiet" };
  if (trip.status === "delivered") return { title: `Done, ${routeName(trip)}`, tone: "good" };
  if (!stop) return { title: routeName(trip), tone: "quiet" };
  if (trip.status === "planned" || trip.status === "assigned") {
    const starts = arrival(stop);
    const what =
      trip.status === "planned"
        ? !trip.truck
          ? "No truck yet"
          : trip.drivers.length
            ? "Planned"
            : "No driver yet"
        : "Not dispatched";
    return {
      title: `${what}, ${routeName(trip)}`,
      tone: starts && Date.parse(starts) - now < 4 * HOUR ? "watch" : "quiet",
    };
  }
  if (isAt(stop)) {
    const held = (now - Date.parse(stop.actualArrival as string)) / MINUTE;
    return { title: `In ${place(stop)} for ${duration(held)}`, tone: held > 120 ? "watch" : "good" };
  }
  if (stop.runningLateMinutes)
    return { title: `${duration(stop.runningLateMinutes)} late to ${place(stop)}`, tone: "bad" };
  const due = stop.appointmentEnd ?? stop.appointmentStart;
  if (!stop.eta && due && Date.parse(due) < now)
    return { title: `Past its appointment in ${place(stop)}, and no ETA`, tone: "bad" };
  return { title: `On the way to ${place(stop)}`, tone: "good" };
}

export interface Segment {
  kind: "loaded" | "empty" | "stop" | "rest";
  from: number;
  to: number;
  /** Worked out by the hours planner, or guessed, rather than reported. */
  estimated: boolean;
  label: string;
}

const REST = new Set(["break", "rest", "recap", "restart"]);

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
      if (left !== undefined) add(drive.get(stop.id) ?? "empty", left, now, false, `To ${place(stop)}`);
      break;
    }
    const came = Date.parse(stop.actualArrival);
    if (left !== undefined) add(drive.get(stop.id) ?? "empty", left, came, false, `To ${place(stop)}`);
    left = stop.actualDeparture ? Date.parse(stop.actualDeparture) : undefined;
    add("stop", came, left ?? now, false, place(stop));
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
                ? place(stop)
                : `To ${place(stop)}`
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
        add(drive.get(stop.id) ?? "empty", Math.max(from, now), Date.parse(due), true, `To ${place(stop)}`);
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

/** The first and last moment a trip is known or expected to run, if any. */
export function span(trip: Trip, now = Date.now()): { from: number; to: number } | undefined {
  const times = (trip.stops ?? [])
    .filter((stop) => !stop.skipped)
    .flatMap((stop) => [arrival(stop), stop.actualDeparture ?? null])
    .flatMap((iso) => (iso ? [Date.parse(iso)] : []));
  if (trip.status === "in_transit") times.push(now);
  return times.length ? { from: Math.min(...times), to: Math.max(...times) } : undefined;
}

export interface Lane {
  id: string;
  truck: Trip["truck"];
  drivers: Trip["drivers"];
  trips: Trip[];
}

/** Trips by the truck that runs them, each truck's in order of time. Trips with no truck come first. */
export function lanes(trips: Trip[], now = Date.now()): Lane[] {
  const byTruck = new Map<string, Lane>();
  const start = (trip: Trip) => span(trip, now)?.from ?? Number.POSITIVE_INFINITY;
  for (const trip of [...trips].sort((a, b) => start(a) - start(b))) {
    const id = trip.truck?.id ?? "";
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
