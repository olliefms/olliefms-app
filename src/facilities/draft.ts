import type { Body, Result } from "@olliefms/sdk";
import type { Hours } from "./hours.js";

export type Facility = Result<"facilities.get">;
export type Patch = Body<"facilities.update">;
type Day = Hours["weekly"][number]["days"][number];
export type For = "" | "pickup" | "delivery";

/** One stretch the place is open, on the days ticked. */
export interface OpenRow {
  key: string;
  days: Day[];
  allDay: boolean;
  opens: string;
  closes: string;
  for: For;
}
/** A date that differs. One with several windows takes a row for each. */
export interface DateRow {
  key: string;
  date: string;
  closed: boolean;
  allDay: boolean;
  opens: string;
  closes: string;
  for: For;
  note: string;
}
export interface ContactRow {
  key: string;
  name: string;
  role: string;
  phone: string;
  email: string;
  notes: string;
  forDrivers: boolean;
}

export const newKey = () => crypto.randomUUID();
const DAY_LONG = { opens: "00:00", closes: "24:00" };

export const newOpen = (): OpenRow => ({
  key: newKey(),
  days: ["mon", "tue", "wed", "thu", "fri"],
  allDay: false,
  opens: "",
  closes: "",
  for: "",
});
export const newDate = (): DateRow => ({
  key: newKey(),
  date: "",
  closed: true,
  allDay: false,
  opens: "",
  closes: "",
  for: "",
  note: "",
});
export const newContact = (): ContactRow => ({
  key: newKey(),
  name: "",
  role: "",
  phone: "",
  email: "",
  notes: "",
  forDrivers: false,
});

interface Window {
  opens: string;
  closes: string;
  for?: "pickup" | "delivery" | undefined;
}
// A time box has no 24:00. Midnight says the same there: at or before the opening, it is the next day's.
const boxes = ({ opens, closes, for: what }: Window) => ({
  allDay: opens === DAY_LONG.opens && closes === DAY_LONG.closes,
  opens,
  closes: closes === "24:00" ? "00:00" : closes,
  for: (what ?? "") as For,
});
const windowOf = (row: Pick<OpenRow, "allDay" | "opens" | "closes" | "for">) => ({
  ...(row.allDay ? DAY_LONG : { opens: row.opens, closes: row.closes === "00:00" ? "24:00" : row.closes }),
  ...(row.for ? { for: row.for } : {}),
});

export const openRows = (hours: Hours | null | undefined): OpenRow[] =>
  hours?.weekly.map((entry) => ({ key: newKey(), days: entry.days, ...boxes(entry) })) ?? [];
export const dateRows = (hours: Hours | null | undefined): DateRow[] =>
  hours?.exceptions.flatMap(({ date, windows, note = "" }) =>
    windows.length
      ? windows.map((one, i) => ({
          key: newKey(),
          date,
          closed: false,
          ...boxes(one),
          note: i ? "" : note,
        }))
      : [{ ...newDate(), date, note }],
  ) ?? [];
export const contactRows = (facility: Facility | undefined): ContactRow[] =>
  facility?.contacts.map((contact) => ({ ...newContact(), ...contact })) ?? [];

/** The hours as the server takes them. None are known without a week to go by. */
export function hoursOf(open: OpenRow[], dates: DateRow[]): Patch["hours"] {
  if (!open.length) return null;
  const by = new Map<string, DateRow[]>();
  for (const row of dates) by.set(row.date, [...(by.get(row.date) ?? []), row]);
  return {
    weekly: open.map((row) => ({ days: row.days, ...windowOf(row) })),
    exceptions: [...by]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, rows]) => {
        const note = rows
          .map((row) => row.note.trim())
          .filter(Boolean)
          .join(". ");
        return {
          date,
          windows: rows.filter((row) => !row.closed).map(windowOf),
          ...(note ? { note } : {}),
        };
      }),
  };
}

/** What is wrong with the hours that a box by itself can't tell, or nothing. */
export function hoursWrong(open: OpenRow[], dates: DateRow[]): string {
  if (open.some((row) => !row.days.length)) return "Choose at least one day for each row of hours.";
  if (!open.length && dates.length) return "Add weekly hours, or remove the holidays.";
  const closed = new Set(dates.filter((row) => row.closed).map((row) => row.date));
  if (dates.some((row) => !row.closed && closed.has(row.date)))
    return "A date is listed both closed and open.";
  return "";
}

export function contactsOf(rows: ContactRow[]): NonNullable<Patch["contacts"]> {
  return rows.map(({ key: _, forDrivers, ...words }) => ({
    ...Object.fromEntries(
      Object.entries(words).flatMap(([name, value]) => (value.trim() ? [[name, value.trim()]] : [])),
    ),
    ...(forDrivers ? { forDrivers } : {}),
  }));
}

export const draftOf = (f: Facility | undefined) => {
  const byHand = f?.geocode.status === "manual";
  return {
    name: f?.name ?? "",
    line1: f?.address.line1 ?? "",
    line2: f?.address.line2 ?? "",
    city: f?.address.city ?? "",
    state: f?.address.state ?? "",
    postalCode: f?.address.postalCode ?? "",
    country: f?.address.country ?? "US",
    // What the server looked up isn't sent back to it as if somebody had said so.
    lat: byHand ? (f.lat?.toString() ?? "") : "",
    lng: byHand ? (f.lng?.toString() ?? "") : "",
    timezone: f?.timezoneSource === "manual" ? (f.timezone ?? "") : "",
    appointment: f?.appointmentRequired == null ? "" : f.appointmentRequired ? "yes" : "no",
    radius: f?.geofenceRadiusMeters?.toString() ?? "",
    driverInstructions: f?.driverInstructions ?? "",
    notes: f?.notes ?? "",
    tags: f?.tags.join(", ") ?? "",
  };
};
export type FacilityDraft = ReturnType<typeof draftOf>;
const ADDRESS = ["line1", "line2", "city", "state", "postalCode", "country"] as const;

/** Whether the server takes the address for another place, and so forgets the outline drawn around this one. */
export const relocated = (now: FacilityDraft, was: FacilityDraft): boolean =>
  ADDRESS.some((name) => name !== "line2" && now[name].trim() !== was[name].trim());

/**
 * Only what changed, as the server takes it. An address goes whole, and so do coordinates. Coordinates set by
 * hand go with a changed address too: without them the server looks the new address up and drops them.
 */
export function facilityPatch(now: FacilityDraft, was: FacilityDraft): Patch {
  const typed = (name: keyof FacilityDraft) => now[name].trim();
  const changed = (...names: (keyof FacilityDraft)[]) =>
    names.some((name) => typed(name) !== was[name].trim());
  return {
    ...(changed("name") ? { name: typed("name") } : {}),
    ...(changed(...ADDRESS)
      ? {
          address: {
            line1: typed("line1"),
            line2: typed("line2") || null,
            city: typed("city"),
            state: typed("state"),
            postalCode: typed("postalCode") || null,
            country: typed("country"),
          },
        }
      : {}),
    ...(changed("lat", "lng") || (changed(...ADDRESS) && typed("lat") && typed("lng"))
      ? typed("lat") && typed("lng")
        ? { lat: Number(typed("lat")), lng: Number(typed("lng")) }
        : { lat: null, lng: null }
      : {}),
    ...(changed("timezone") ? { timezone: typed("timezone") || null } : {}),
    ...(changed("appointment")
      ? { appointmentRequired: typed("appointment") ? typed("appointment") === "yes" : null }
      : {}),
    ...(changed("radius") ? { geofenceRadiusMeters: typed("radius") ? Number(typed("radius")) : null } : {}),
    ...(changed("driverInstructions") ? { driverInstructions: typed("driverInstructions") || null } : {}),
    ...(changed("notes") ? { notes: typed("notes") || null } : {}),
    ...(changed("tags")
      ? {
          tags: typed("tags")
            .split(/[,;\n]+/)
            .map((tag) => tag.trim())
            .filter(Boolean),
        }
      : {}),
  };
}
