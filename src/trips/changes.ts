import type { Result } from "@olliefms/sdk";
import { type Line, words } from "../history/model.js";
import { boxValue, clock, dayName, when } from "../time.js";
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
  reassigned: ["no longer yours", ""],
};
/** What a driver hasn't confirmed, as the office is told of it. */
export const UNCONFIRMED: Record<ToConfirm["what"], string> = {
  changed: "the changes",
  taken_back: "that it was taken back",
  cancelled: "that it was canceled",
  tonu: "that it was canceled",
  reassigned: "coming off the trip",
};

/** The day and time the server wrote for a stop, which are on that stop's clock with its offset. */
function atStop(iso: string, zone: string | undefined, now: number, dayBefore?: string): string {
  const day = iso.slice(0, 10);
  // A stop moved to another zone had its old time on the old clock, and one that is gone has no named zone.
  if (zone && boxValue(Date.parse(iso), zone) === iso.slice(0, 16))
    return day === dayBefore ? clock(iso, zone) : when(iso, zone, now);
  const time = new Date(`${iso.slice(0, 16)}Z`)
    .toLocaleTimeString("en-US", { timeZone: "UTC", hour: "numeric", minute: "2-digit" })
    .toLowerCase();
  const offset = /([+-])0?(\d+):(\d\d)$/.exec(iso);
  const other =
    zone && offset ? ` UTC${offset[1]}${offset[2]}${offset[3] === "00" ? "" : `:${offset[3]}`}` : "";
  return `${day === dayBefore ? "" : `${dayName(day)}, `}${time}${other}`;
}

function times(value: Value, known: string | undefined, now: number): string {
  const { start, end, appointmentKind } = value;
  // The clock of the time itself, which a stop that has moved or gone no longer has. Older changes lack it.
  const zone = value.timezone ?? known;
  if (!start) return appointmentKind === "fcfs" ? "First come, first served" : "Not scheduled";
  const until = end ? ` to ${atStop(end, zone, now, start.slice(0, 10))}` : "";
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

const NOUNS: Partial<Record<NonNullable<TripChange["stopType"]>, string>> = {
  pickup: "Pickup",
  delivery: "Delivery",
  fuel: "Fuel stop",
};
/** "Pickup at Halvorsen Grain": a stop that has come or gone, which the reader may not know by name. */
const stopSays = ({ stopName, stopType }: TripChange): string => {
  const noun = stopType && NOUNS[stopType];
  return noun && stopName ? `${noun} at ${stopName}` : (noun ?? stopName ?? "Stop");
};

/** One change in a line, old beside new. `zones` has the clock of each stop that is known. */
export function changeLine(change: TripChange, zones: ReadonlyMap<string, string>, now = Date.now()): Line {
  const { what, stopId, stopName, was, now: is } = change;
  const label = stopName ? `${stopName}, ${LABELS[what]}` : LABELS[what];
  const zone = stopId ? zones.get(stopId) : undefined;
  if (what === "stop_added" && is)
    return {
      label: `${stopSays(change)} added`,
      to: [is.text, times(is, zone, now)].filter(Boolean).join(", "),
    };
  if (what === "stop_removed") {
    const gone = [was?.text, was?.start && times(was, zone, now)].filter(Boolean).join(", ");
    return { label: `${stopSays(change)} removed`, ...(gone ? { to: gone } : {}) };
  }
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
