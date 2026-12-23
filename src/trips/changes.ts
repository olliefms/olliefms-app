import type { Result } from "@olliefms/sdk";
import { type Line, words } from "../history/model.js";
import { clock, dayName, when } from "../time.js";
import { SERVICE, type Trip } from "./model.js";

// What changed on a trip after its driver was given it, for the driver to confirm and the office to see.

export type ToConfirm = Result<"me.tripChanges">["items"][number];
export type Confirmation = NonNullable<Trip["confirmations"]>[number];
export type TripChange = ToConfirm["changes"][number];
type Value = NonNullable<TripChange["was"]>;

/** What became of a trip that is no longer its driver's to run, and what more to say of it. */
export const ENDED: Record<Exclude<ToConfirm["what"], "changed">, [is: string, more: string]> = {
  taken_back: ["taken back", "Wait for dispatch."],
  cancelled: ["canceled", ""],
  tonu: ["canceled", "Truck ordered, not used."],
  reassigned: ["given to another driver", ""],
};
/** What a driver hasn't confirmed, as the office is told of it. */
export const UNCONFIRMED: Record<ToConfirm["what"], string> = {
  changed: "the changes",
  taken_back: "that it was taken back",
  cancelled: "that it was canceled",
  tonu: "that it was canceled",
  reassigned: "coming off the trip",
};

/** A time as the server writes it for a stop: on that stop's clock, with its offset. */
function atStop(iso: string, zone: string | undefined, now: number): string {
  if (zone) return when(iso, zone, now);
  // A stop that is gone, or on a trip that can't be opened, has a clock but no named zone.
  const shown = new Date(`${iso.slice(0, 16)}Z`);
  const time = shown
    .toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" })
    .toLowerCase();
  return `${dayName(iso.slice(0, 10))}, ${time}`;
}

function times({ start, end, appointmentKind }: Value, zone: string | undefined, now: number): string {
  if (!start) return appointmentKind === "fcfs" ? "First come, first served" : "Not scheduled";
  const until = !end
    ? ""
    : start.slice(0, 10) !== end.slice(0, 10)
      ? ` to ${atStop(end, zone, now)}`
      : ` to ${zone ? clock(end, zone) : atStop(end, zone, now).replace(/^.*, /, "")}`;
  return `${appointmentKind === "fcfs" ? "First come, first served, " : ""}${atStop(start, zone, now)}${until}`;
}

const LABELS: Record<TripChange["what"], string> = {
  truck: "Truck",
  trailers: "Trailers",
  drivers: "Drivers",
  trip_notes: "Driver notes",
  stop_added: "added",
  stop_removed: "removed",
  stop_order: "Stop order",
  stop_type: "stop type",
  stop_name: "name",
  facility: "facility",
  address: "address",
  appointment: "appointment",
  service_type: "service",
  reference: "number",
  hazmat: "hazmat",
  instructions: "instructions",
};

/** One change in a line, old beside new. `zones` has the clock of each stop that is known. */
export function changeLine(change: TripChange, zones: ReadonlyMap<string, string>, now = Date.now()): Line {
  const { what, stopId, stopName, was, now: is } = change;
  const label = stopName ? `${stopName}, ${LABELS[what]}` : LABELS[what];
  const zone = stopId ? zones.get(stopId) : undefined;
  if (what === "stop_added" && is)
    return {
      label: `${stopName ?? "Stop"} added`,
      to: [is.text, times(is, zone, now)].filter(Boolean).join(", "),
    };
  if (what === "stop_removed") return { label: `${stopName ?? "Stop"} removed` };
  const say = (value: Value | null): string => {
    if (!value) return "None";
    if (what === "appointment") return times(value, zone, now);
    const { text } = value;
    if (!text) return "None";
    if (what === "service_type") return SERVICE[text as keyof typeof SERVICE] ?? words(text);
    if (what === "stop_type" || what === "hazmat") return words(text);
    return what === "stop_order" ? text.replaceAll("\n", ", ") : text;
  };
  return { label, from: say(was), to: say(is) };
}

/** The clock of each stop of a trip. */
export const zonesOf = (trip: Trip | undefined): ReadonlyMap<string, string> =>
  new Map(trip?.stops?.map((stop) => [stop.id, stop.timezone]));
