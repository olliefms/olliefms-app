import type { Body, Schema } from "@olliefms/sdk";

export type TabletSettings = Schema<"TabletSettings">;
export type OwnTabletSettings = Schema<"OwnTabletSettings">;
export type TabletPatch = Body<"settings.truckTablets.update">;

export const FEATURES = [
  ["trip", "Trips"],
  ["checkCalls", "Check calls"],
  ["trailers", "Hook and drop trailers"],
  ["hours", "Hours of service"],
  ["permitBook", "Permit book"],
  ["defects", "Defect reports"],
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

export const tabletSays = ({ takes }: TabletRow, value: unknown): string =>
  isNumbers(takes) ? String(value) : (takes[String(value)] ?? String(value));

/** What a truck has of its own, in a few words: "Photos and documents on, Trips off". */
export const ownSays = (own: OwnTabletSettings): string =>
  TABLET_ROWS.filter(({ name }) => own[name] !== undefined)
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
