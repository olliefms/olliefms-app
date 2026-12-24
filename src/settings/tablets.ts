import type { Body, Schema } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { isOn } from "../features/model.js";
import { ago, MINUTE } from "../time.js";
import type { Device } from "./model.js";

export type TabletSettings = Schema<"TabletSettings">;
export type OwnTabletSettings = Schema<"OwnTabletSettings">;
export type TabletPatch = Body<"settings.truckTablets.update">;

/** A tablet reports about every 5 minutes, so what it said longer ago than this may no longer hold. */
const OLD = 20 * MINUTE;

export const STATUS = { active: "", disabled: "Off", revoked: "Retired" };

/** How a tablet is doing: "Seen 3 min ago · Battery 62% · On power · App 1.4.0 · 2 unsent". */
export function healthSays(
  device: Pick<Device, "lastSeenAt" | "health" | "secretRotatedAt">,
  now = Date.now(),
): string {
  // What came before it was paired again is another tablet's, or this one's before its reset.
  const since = (at: string | null | undefined) =>
    at && Date.parse(at) >= Date.parse(device.secretRotatedAt ?? "1970-01-01") ? at : undefined;
  const health = since(device.health?.reportedAt) ? device.health : null;
  // The server notes a call only every 5 minutes, so a report can be the later of the two.
  const seen = [since(device.lastSeenAt), health?.reportedAt]
    .filter((at) => at !== undefined)
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const says = [seen ? `Seen ${ago(seen, now)}` : "Not seen yet"];
  if (health) {
    const { batteryPercent, onPower, appVersion, unsent, reportedAt } = health;
    if (batteryPercent !== null) says.push(`Battery ${batteryPercent}%`);
    if (onPower !== null) says.push(onPower ? "On power" : "Not on power");
    says.push(`App ${appVersion}`);
    if (unsent) says.push(`${unsent} unsent`);
    if (reportedAt !== seen && now - Date.parse(reportedAt) > OLD)
      says.push(`Reported ${ago(reportedAt, now)}`);
  }
  return says.join(" · ");
}

export const FEATURES = [
  ["trip", "Trips"],
  ["checkCalls", "Check calls"],
  ["trailers", "Hook and drop trailers"],
  ["hours", "Hours of service"],
  ["permitBook", "Permit book"],
  ["defects", "Defect reports"],
  ["inspections", "Inspection reports"],
  ["scaleTickets", "Scale tickets"],
  ["photos", "Photos and documents"],
] as const satisfies [keyof TabletSettings, string][];

const OFF_CHARGER = { normal: "Same as on charger", less: "Less often", paused: "Paused" };

type Says = Record<string, string>;
export type TabletRow = {
  name: keyof TabletSettings;
  label: string;
  /** The words for each value it may have, or the whole numbers it takes. */
  takes: Says | { from: number; to: number };
};

export const LOCATION: TabletRow[] = [
  { name: "locationSeconds", label: "Seconds between locations", takes: { from: 10, to: 60 } },
  { name: "locationOffCharger", label: "Location off charger", takes: OFF_CHARGER },
  {
    name: "locationOffChargerSeconds",
    label: "Seconds between, off charger",
    takes: { from: 60, to: 540 },
  },
];
export const TABLET_ROWS: TabletRow[] = [
  ...FEATURES.map(([name, label]) => ({ name, label, takes: { true: "On", false: "Off" } })),
  ...LOCATION,
];

export const isNumbers = (takes: TabletRow["takes"]): takes is { from: number; to: number } =>
  typeof (takes as { from?: unknown }).from === "number";

/** The company's own feature behind one of a tablet's. With that off, the tablet has none of it either. */
const OF: Partial<Record<keyof TabletSettings, string>> = {
  hours: "hours_of_service",
  defects: "maintenance",
  inspections: "inspections",
  scaleTickets: "scale_tickets",
};
export const tabletHas = (me: Partial<Pick<Me, "features">>, name: keyof TabletSettings): boolean =>
  isOn(me, OF[name]);

export const tabletSays = ({ takes }: TabletRow, value: unknown): string =>
  isNumbers(takes) ? String(value) : (takes[String(value)] ?? String(value));

/** What a truck has of its own, in a few words: "Photos and documents on, Trips off". */
export const ownSays = (own: OwnTabletSettings, me: Partial<Pick<Me, "features">> = {}): string =>
  TABLET_ROWS.filter(({ name }) => own[name] !== undefined && tabletHas(me, name))
    .map((row) =>
      isNumbers(row.takes) || row.name === "locationOffCharger"
        ? `${row.label}: ${tabletSays(row, own[row.name]).toLowerCase()}`
        : `${row.label} ${own[row.name] ? "on" : "off"}`,
    )
    .join(", ");

/** The form's boxes, by setting: empty where it goes by the level above. */
export const tabletBoxes = (own: OwnTabletSettings): Record<string, string> =>
  Object.fromEntries(TABLET_ROWS.map(({ name }) => [name, own[name] === undefined ? "" : String(own[name])]));

/** Only what was changed in the form, so what somebody else chose meanwhile stays. */
export function tabletPatch(before: Record<string, string>, now: Record<string, string>): TabletPatch {
  const changed = TABLET_ROWS.flatMap(({ name, takes }) => {
    const value = (now[name] ?? "").trim();
    if (value === before[name]) return [];
    const typed = isNumbers(takes) ? Number(value) : name === "locationOffCharger" ? value : value === "true";
    return [[name, value === "" ? null : typed]];
  });
  return Object.fromEntries(changed);
}

/** Everything a truck has of its own, given up. */
export const followCompany = (own: OwnTabletSettings): TabletPatch =>
  Object.fromEntries(Object.keys(own).map((name) => [name, null]));

/** One path for all the dark squares of a QR code, one unit each, with the empty border scanners need. */
export function qrPath(squares: readonly (readonly boolean[])[]): string {
  return squares.flatMap((row, y) => row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : []))).join("");
}
