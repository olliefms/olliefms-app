import type { Result, Schema } from "@olliefms/sdk";

export type Account = Schema<"IdpUser">;
export type Principal = Result<"principals.list">["items"][number];
export type Device = Schema<"Device">;
export type Terminal = Schema<"Terminal">;
export type Setting = Schema<"FleetSetting">;
export type Role = "owner" | "fleet_manager" | "dispatcher" | "billing" | "safety" | "driver";

// ---- who may do what ----

/** The server's ready-made sets of access. Only for giving them to people: nothing here is decided by one. */
export const ROLES: Record<Role, { label: string; gives: string }> = {
  owner: { label: "Owner", gives: "Everything, the company's own settings and who is an owner among it" },
  fleet_manager: { label: "Fleet manager", gives: "Everything but the company's own settings" },
  dispatcher: { label: "Dispatcher", gives: "Loads, trips, the map, customers, hours and expenses" },
  billing: { label: "Billing", gives: "Invoices, payments, driver pay, fuel tax and the books" },
  safety: { label: "Safety", gives: "Drivers, equipment, maintenance, compliance and fuel tax" },
  driver: { label: "Driver", gives: "Their own trips, hours, papers, expenses and pay, and nobody else's" },
};
export const roleName = (role: string): string => ROLES[role as Role]?.label ?? role;

/** Each kind of record, what it is called in the server's scopes, and what else than see and change there is. */
const AREAS: [name: string, label: string, more?: Record<string, string>][] = [
  ["loads", "Loads", { cancel: "cancel", invoice: "invoice" }],
  ["rates", "What customers are charged"],
  ["customers", "Customers"],
  ["revenue-settlements", "Customers' payments"],
  ["trips", "Trips"],
  ["stops", "Stops"],
  ["check-calls", "Check calls"],
  ["positions", "Where trucks are"],
  ["hos", "Drivers' hours"],
  ["facilities", "Places"],
  ["drivers", "Drivers"],
  ["assets", "Trucks and trailers"],
  ["pay", "Pay rates"],
  ["driver-settlements", "Drivers' statements"],
  ["expenses", "Expenses", { review: "review" }],
  ["maintenance", "Maintenance"],
  ["compliance", "Permits, insurance and licences"],
  ["scale-tickets", "Scale tickets"],
  ["blobs", "Documents"],
  ["ifta", "Fuel tax"],
  ["accounting", "The books"],
  ["terminals", "Terminals"],
  ["devices", "Truck tablets"],
  ["users", "People and their access"],
  ["system", "The company's own settings", { admin: "change" }],
];
const VERBS: Record<string, string> = { read: "see", write: "change", delete: "delete" };
/** Everybody who signs in has these, for themselves. */
const EVERYBODYS = ["me", "notifications", "webhooks", "events"];

export interface Area {
  key: string;
  label: string;
  /** The scopes, as the server spells them, with what each lets somebody do. */
  can: { scope: string; verb: string }[];
  /** Only what is about the person's own trips, truck or pay. */
  own: boolean;
}

/** A list of scopes in plain words, one line for each kind of record. */
export function areasOf(scopes: readonly string[], prefix: string): Area[] {
  const areas = new Map<string, Area>();
  for (const scope of scopes) {
    const [name = "", verb = "", self] = scope.replace(prefix, "").split(":");
    if (EVERYBODYS.includes(name)) continue;
    const known = AREAS.find(([key]) => key === name);
    const words = known?.[2]?.[verb] ?? VERBS[verb];
    // A module adds scopes of its own, which only it can name.
    const [key, label] = known && words ? [name, known[1]] : [scope, scope.replace(prefix, "")];
    const area = areas.get(key) ?? { key, label, can: [], own: true };
    if (!self) {
      area.can.push({ scope, verb: words ?? "allowed" });
      area.own = false;
    }
    areas.set(key, area);
  }
  const order = AREAS.map(([key]) => key);
  const at = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...areas.values()].sort((a, b) => at(a.key) - at(b.key));
}
export const areaSays = (area: Area): string => {
  if (area.own) return "only their own";
  const words = area.can.map(({ verb }) => verb).join(", ");
  return `${words[0]?.toUpperCase()}${words.slice(1)}`;
};

/** Whether somebody holds all of these. A scope for every record covers the one for the person's own. */
export const covers = (mine: readonly string[], theirs: readonly string[]): boolean =>
  theirs.every((scope) => mine.includes(scope) || mine.includes(scope.replace(/:self$/, "")));

/** What an account got besides its roles, as a list the server takes back. */
export const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item) => b.includes(item));

// ---- how the fleet is run ----

export interface Rule {
  label: string;
  unit?: string;
  /** What the server takes: a whole number between two, one of a few words, or days with commas between. */
  takes: { from: number; to: number } | Record<string, string> | "days";
}
/** The server's fleet settings in plain words. One it has that isn't here is still shown, in its own. */
export const RULES: { title: string; about: string; rules: Record<string, Rule> }[] = [
  {
    title: "Arrivals and departures",
    about: "Written down by themselves as trucks reach and leave their stops.",
    rules: {
      GEOFENCE: {
        label: "Fill in times from trucks' positions",
        takes: { on: "Arrivals and departures", arrival: "Arrivals only", off: "Neither" },
      },
      GEOFENCE_RADIUS_METERS: {
        label: "How near counts as there, at places with no size of their own",
        unit: "meters",
        takes: { from: 50, to: 5000 },
      },
      GEOFENCE_DWELL_SECONDS: {
        label: "How long a truck has to stay in or out before it counts",
        unit: "seconds",
        takes: { from: 0, to: 3600 },
      },
    },
  },
  {
    title: "What needs somebody",
    about: "When a truck, a trip or a load shows up on the lists of what needs you.",
    rules: {
      RUNNING_LATE_NOTIFY_MINUTES: {
        label: "Running late, once it is this late",
        unit: "minutes",
        takes: { from: 1, to: 1440 },
      },
      ATTENTION_SILENT_MINUTES: {
        label: "Nothing heard from a truck for",
        unit: "minutes",
        takes: { from: 15, to: 1440 },
      },
      ATTENTION_FREE_MINUTES: {
        label: "Held at a stop for",
        unit: "minutes",
        takes: { from: 0, to: 1440 },
      },
      ATTENTION_PICKUP_HOURS: {
        label: "A load without a truck, this long before its pickup",
        unit: "hours",
        takes: { from: 1, to: 336 },
      },
    },
  },
  {
    title: "Hours of service",
    about: "What plans go by when they work out whether a driver can make it.",
    rules: {
      HOS_CYCLE: {
        label: "The limit your drivers run under",
        takes: { "70_8": "70 hours in 8 days", "60_7": "60 hours in 7 days" },
      },
      HOS_AVERAGE_SPEED_MPH: { label: "Average speed", unit: "mph", takes: { from: 20, to: 75 } },
      HOS_SERVICE_MINUTES: {
        label: "Time at a stop nobody has been to yet",
        unit: "minutes",
        takes: { from: 0, to: 1440 },
      },
      HOS_PRE_TRIP_MINUTES: {
        label: "Pre-trip inspection after a rest",
        unit: "minutes",
        takes: { from: 0, to: 120 },
      },
      HOS_SPLIT_SLEEPER: {
        label: "Split sleeper rests",
        takes: { suggest: "Suggested where one makes a late trip on time", off: "Not suggested" },
      },
    },
  },
  {
    title: "Maintenance and paperwork",
    about: "How early service and expiring papers are brought up.",
    rules: {
      MAINTENANCE_DUE_SOON_DAYS: {
        label: "Service is due soon within",
        unit: "days",
        takes: { from: 0, to: 365 },
      },
      MAINTENANCE_DUE_SOON_MILES: {
        label: "Service is due soon within",
        unit: "miles",
        takes: { from: 0, to: 100_000 },
      },
      MAINTENANCE_DUE_SOON_ENGINE_HOURS: {
        label: "Service is due soon within",
        unit: "engine hours",
        takes: { from: 0, to: 10_000 },
      },
      COMPLIANCE_NOTICE_DAYS: {
        label: "Say that a paper expires, this many days before",
        unit: "days",
        takes: "days",
      },
    },
  },
  {
    title: "Customers' tracking links",
    about: "How long a link to follow a load keeps working.",
    rules: {
      TRACKING_EXPIRE_AFTER_DELIVERY_DAYS: {
        label: "After the load is delivered",
        unit: "days",
        takes: { from: 0, to: 90 },
      },
      TRACKING_MAX_DAYS: { label: "At most, whatever happens", unit: "days", takes: { from: 1, to: 365 } },
    },
  },
];

const known = new Set(RULES.flatMap(({ rules }) => Object.keys(rules)));
/** The settings the server has, in their groups, and last those this version of the app has no words for. */
export function rulesOf(settings: Setting[]) {
  const by = new Map<string, Setting>(settings.map((setting) => [setting.name, setting]));
  const groups = RULES.map(({ title, about, rules }) => ({
    title,
    about,
    rows: Object.entries(rules).flatMap(([name, rule]) => {
      const setting = by.get(name);
      return setting ? [{ setting, rule: rule as Rule | undefined }] : [];
    }),
  }));
  const others = settings.filter(({ name }) => !known.has(name));
  groups.push({
    title: "Other settings",
    about: "Newer than this version of the app.",
    rows: others.map((setting) => ({ setting, rule: undefined })),
  });
  return groups.filter(({ rows }) => rows.length);
}
/** A value of one of them as people say it. */
export function valueSays(rule: Rule | undefined, value: string): string {
  if (!rule) return value;
  if (rule.takes === "days") {
    const days = value.split(",").map((day) => day.trim());
    const last = days.pop();
    return `${days.length ? `${days.join(", ")} and ${last}` : last} days`;
  }
  if (!isRange(rule.takes)) return rule.takes[value] ?? value;
  const count = Number(value);
  return `${count.toLocaleString("en-US")} ${count === 1 ? rule.unit?.replace(/s$/, "") : rule.unit}`;
}
export const isRange = (takes: Rule["takes"]): takes is { from: number; to: number } =>
  typeof takes === "object" && typeof takes.from === "number";
