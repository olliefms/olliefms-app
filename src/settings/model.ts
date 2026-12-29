import type { Result, Schema } from "@olliefms/sdk";

export type Account = Schema<"IdpUser">;
export type Principal = Result<"principals.list">["items"][number];
export type Device = Schema<"Device">;
export type Terminal = Schema<"Terminal">;
export type Program = Schema<"IdpClient">;

/** The program a page is about. The router would turn a "%2F" in its id into a slash, so this reads the address. */
export function programIn(pathname: string): string {
  try {
    return decodeURIComponent(pathname.replace(/\/+$/, "").split("/").pop() ?? "");
  } catch {
    return "";
  }
}

/** What sort of program this is. An agent chose its own name, so its host is what tells whose it is. */
export function kindSays({ kind, clientId }: Pick<Program, "kind" | "clientId">): string {
  if (kind === "service") return "Service account";
  if (kind === "interactive") return "User sign-in";
  if (kind === "dynamic") return "User sign-in (self-registered)";
  return URL.canParse(clientId) ? `Agent from ${new URL(clientId).host}` : "Agent";
}
export type Module = Schema<"Module">;
export type Setting = Schema<"FleetSetting">;
export type Role = "owner" | "fleet_manager" | "dispatcher" | "billing" | "safety" | "driver";

// ---- who may do what ----

/** The server's ready-made sets of access. Only for giving them to people: nothing here is decided by one. */
export const ROLES: Record<Role, { label: string; gives: string }> = {
  owner: { label: "Owner", gives: "Full access, including company settings and owners" },
  fleet_manager: { label: "Fleet manager", gives: "Full access except company settings" },
  dispatcher: {
    label: "Dispatcher",
    gives: "Loads, trips, billing, expenses, drivers (with birth dates and license numbers) and equipment",
  },
  billing: { label: "Billing", gives: "Loads, invoices, payments, driver pay, fuel tax and accounting" },
  safety: {
    label: "Safety",
    gives:
      "Drivers (with birth dates and license numbers), equipment, maintenance, permits, hours and fuel tax",
  },
  driver: { label: "Driver", gives: "Own trips, hours, documents, expenses and pay only" },
};
export const roleName = (role: string): string => ROLES[role as Role]?.label ?? role;

/** Each kind of record, what it is called in the server's scopes, and what else than see and change there is. */
const AREAS: [name: string, label: string, more?: Record<string, string>][] = [
  // Operations
  ["loads", "Loads", { cancel: "cancel", invoice: "invoice" }],
  ["customers", "Customers"],
  ["trips", "Trips"],
  ["stops", "Stops"],
  ["check-calls", "Check calls"],
  ["positions", "Truck positions", { write: "report" }],
  ["hos", "Driver hours"],
  ["facilities", "Locations"],
  ["blobs", "Documents"],
  // Fleet
  ["drivers", "Drivers"],
  ["assets", "Trucks and trailers"],
  ["maintenance", "Maintenance"],
  ["compliance", "Compliance and safety"],
  ["scale-tickets", "Scale tickets"],
  ["devices", "Truck tablets"],
  ["terminals", "Terminals and fleets"],
  // Finance
  ["rates", "Rates and charges"],
  ["revenue-settlements", "Payments and carrier statements"],
  ["pay", "Pay rates"],
  ["driver-settlements", "Driver statements"],
  ["expenses", "Expenses", { review: "review" }],
  ["ifta", "Fuel tax"],
  ["accounting", "Accounting"],
  // Administration
  ["users", "Users and access"],
  ["system", "Company settings", { admin: "edit" }],
  ["events", "Audit history"],
  ["company", "All company records", { export: "export", import: "import from OllieFMS v2" }],
];
const VERBS: Record<string, string> = { read: "view", write: "edit", delete: "delete" };
/** Everybody who signs in has these, for themselves. */
const EVERYBODYS: Record<string, string> = {
  me: "Own account",
  notifications: "Own notifications",
  webhooks: "Own webhooks",
};

export interface Access {
  scope: string;
  verb: string;
  /** Only for what is about the person's own trips, truck or pay. */
  own: boolean;
}
export interface Area {
  key: string;
  label: string;
  /** The scopes, as the server spells them, with what each lets somebody do. */
  can: Access[];
}

/** A list of scopes in plain words, one line for each kind of record. A program has what everybody has only if given. */
export function areasOf(scopes: readonly string[], prefix: string, program = false): Area[] {
  const areas = new Map<string, Area>();
  for (const scope of scopes) {
    const [name = "", verb = "", self] = scope.replace(prefix, "").split(":");
    const everybodys = EVERYBODYS[name];
    if (everybodys && !program) continue;
    const known = AREAS.find(([key]) => key === name);
    const words = known?.[2]?.[verb] ?? VERBS[verb];
    // A module adds scopes of its own, which only it can name.
    const called = known?.[1] ?? everybodys;
    const [key, label] = called && words ? [name, called] : [scope, scope.replace(prefix, "")];
    const area = areas.get(key) ?? { key, label, can: [] };
    area.can.push({ scope, verb: words ?? "allowed", own: !!self });
    areas.set(key, area);
  }
  const order = AREAS.map(([key]) => key);
  const at = (key: string) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...areas.values()].sort((a, b) => at(a.key) - at(b.key));
}
/** The first kind of record under each heading, in the order above. */
const HEADINGS = [
  ["Operations", "loads"],
  ["Fleet", "drivers"],
  ["Finance", "rates"],
  ["Administration", "users"],
] as const;
/** The same under the menu's own headings. What a module adds goes with the last. */
export function areaGroups(areas: readonly Area[]): { title: string; areas: Area[] }[] {
  const order = AREAS.map(([key]) => key);
  const from = (key: string) => order.indexOf(key);
  const under = (area: Area) =>
    order.includes(area.key)
      ? HEADINGS.findLast(([, first]) => from(first) <= from(area.key))?.[0]
      : "Administration";
  return HEADINGS.map(([title]) => ({ title, areas: areas.filter((area) => under(area) === title) })).filter(
    (group) => group.areas.length,
  );
}
/** "View, edit", with what somebody may do only to their own records after it. */
export function areaSays({ can }: Area): string {
  const all = can.filter(({ own }) => !own).map(({ verb }) => verb);
  const own = can.filter((access) => access.own && !all.includes(access.verb)).map(({ verb }) => verb);
  const words = all.join(", ");
  if (!own.length) return capital(words);
  return capital(words ? `${words}; own only: ${own.join(", ")}` : `${own.join(", ")} (own only)`);
}
export const capital = (words: string): string => `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;

/** What stays given when a tick is set or taken away: nobody can change what they can't see. */
export function ticked(extra: string[], area: Area, { scope, own }: Access, on: boolean): string[] {
  const alike = area.can.filter((access) => access.own === own);
  const see = alike.find(({ verb }) => verb === "view")?.scope;
  if (on) return [...new Set([...extra, scope, ...(see ? [see] : [])])];
  const gone = scope === see ? alike.map((access) => access.scope) : [scope];
  return extra.filter((other) => !gone.includes(other));
}

/** What the server gives only when told that it is meant, and why somebody should think twice. */
const PRIVILEGED: Record<string, string> = {
  "system:admin": "change the company's settings and who is an owner",
  "users:write": "change users' access",
  "company:export": "download everything, including pay and license details",
  "company:import": "replace the company's records",
};
/** What somebody or something with these scopes could do that the server wants a plain yes for. */
export const privileges = (scopes: readonly string[], prefix: string): string[] =>
  Object.entries(PRIVILEGED).flatMap(([scope, does]) => (scopes.includes(prefix + scope) ? [does] : []));
/** Whether somebody holds all of these. A scope for every record covers the one for the person's own. */
export const covers = (mine: readonly string[], theirs: readonly string[]): boolean =>
  theirs.every((scope) => mine.includes(scope) || mine.includes(scope.replace(/:self$/, "")));

/** What an account got besides its roles, as a list the server takes back. */
export const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((item) => b.includes(item));

// ---- how the fleet is run ----

export interface Rule {
  label: string;
  feature?: string;
  unit?: string;
  /** What the server takes: a whole number between two, one of a few words, or days with commas between. */
  takes: { from: number; to: number } | Record<string, string> | "days";
}
/** The server's fleet settings in plain words. One it has that isn't here is still shown, in its own. */
export const RULES: { title: string; about?: string; feature?: string; rules: Record<string, Rule> }[] = [
  {
    title: "Arrivals and departures",
    about: "Recorded automatically from truck positions.",

    rules: {
      GEOFENCE: {
        label: "Automatic times",
        takes: { on: "Arrivals and departures", arrival: "Arrivals only", off: "Off" },
      },
      GEOFENCE_RADIUS_METERS: {
        label: "Default geofence radius",
        unit: "meters",
        takes: { from: 50, to: 5000 },
      },
      GEOFENCE_DWELL_SECONDS: {
        label: "Delay before recording",
        unit: "seconds",
        takes: { from: 0, to: 3600 },
      },
    },
  },
  {
    title: "Miles",
    about: "Used when none are entered.",
    rules: {
      MILES_FILL: {
        label: "Calculated miles",
        takes: {
          auto: "Fill in from the routing service",
          all: "Fill in, built-in map too",
          suggest: "Suggest only",
        },
      },
    },
  },
  {
    title: "Attention thresholds",
    rules: {
      RUNNING_LATE_NOTIFY_MINUTES: {
        label: "Trip late by",
        unit: "minutes",
        takes: { from: 1, to: 1440 },
      },
      ATTENTION_SILENT_MINUTES: {
        label: "No contact from truck for",
        unit: "minutes",
        takes: { from: 15, to: 1440 },
      },
      ATTENTION_FREE_MINUTES: {
        label: "Detained at a stop for",
        unit: "minutes",
        takes: { from: 0, to: 1440 },
      },
      ATTENTION_PICKUP_HOURS: {
        label: "Unassigned load before pickup",
        unit: "hours",
        takes: { from: 1, to: 336 },
      },
    },
  },
  {
    title: "Hours of service",
    feature: "hours_of_service",
    rules: {
      HOS_CYCLE: {
        label: "Cycle",
        takes: { "70_8": "70 hours in 8 days", "60_7": "60 hours in 7 days" },
      },
      HOS_AVERAGE_SPEED_MPH: { label: "Average speed", unit: "mph", takes: { from: 20, to: 75 } },
      HOS_SERVICE_MINUTES: {
        label: "Default time per stop",
        unit: "minutes",
        takes: { from: 0, to: 1440 },
      },
      HOS_PRE_TRIP_MINUTES: {
        label: "Pre-trip inspection",
        unit: "minutes",
        takes: { from: 0, to: 120 },
      },
      HOS_SPLIT_SLEEPER: {
        label: "Split sleeper rests",
        takes: { suggest: "Suggest when it avoids being late", off: "Not suggested" },
      },
      HOS_FROM_POSITIONS: {
        label: "Estimate hours from truck location",
        takes: { on: "On", off: "Off" },
      },
    },
  },
  {
    title: "Maintenance and compliance",
    rules: {
      MAINTENANCE_DUE_SOON_DAYS: {
        feature: "maintenance",
        label: "Service due within",
        unit: "days",
        takes: { from: 0, to: 365 },
      },
      MAINTENANCE_DUE_SOON_MILES: {
        feature: "maintenance",
        label: "Service due within",
        unit: "miles",
        takes: { from: 0, to: 100_000 },
      },
      MAINTENANCE_DUE_SOON_ENGINE_HOURS: {
        feature: "maintenance",
        label: "Service due within",
        unit: "engine hours",
        takes: { from: 0, to: 10_000 },
      },
      COMPLIANCE_NOTICE_DAYS: {
        label: "Expiration notice",
        unit: "days",
        takes: "days",
      },
    },
  },
  {
    title: "Customer tracking links",
    feature: "tracking",
    rules: {
      TRACKING_EXPIRE_AFTER_DELIVERY_DAYS: {
        label: "After delivery",
        unit: "days",
        takes: { from: 0, to: 90 },
      },
      TRACKING_MAX_DAYS: { label: "Maximum", unit: "days", takes: { from: 1, to: 365 } },
    },
  },
];

const known = new Set(RULES.flatMap(({ rules }) => Object.keys(rules)));
/** The settings the server has, in their groups, and last those this version of the app has no words for. */
export function rulesOf(settings: Setting[], on: (feature?: string) => boolean = () => true) {
  const by = new Map<string, Setting>(settings.map((setting) => [setting.name, setting]));
  const groups = RULES.filter(({ feature }) => on(feature)).map(({ title, about, rules }) => ({
    title,
    about,
    rows: Object.entries(rules).flatMap(([name, rule]) => {
      const setting = by.get(name);
      return setting && on(rule.feature) ? [{ setting, rule: rule as Rule | undefined }] : [];
    }),
  }));
  const others = settings.filter(({ name }) => !known.has(name));
  groups.push({
    title: "Other settings",
    about: "Not recognized by this app version.",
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

// ---- what a module asks to be set ----

/** One setting of a module. Its author names and describes it; the app only makes the name readable. */
export interface Field {
  name: string;
  label: string;
  about?: string;
  type: "string" | "integer" | "boolean" | "enum";
  options: string[];
  required: boolean;
  secret: boolean;
  /** What it is when nobody chose. */
  standard?: string | number | boolean;
  min?: number;
  max?: number;
}

/** "apiToken" as "Api token". */
export const readable = (name: string): string =>
  capital(
    name
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .toLowerCase(),
  );

/** The settings in the JSON Schema that the server makes of a module's own list. */
export function fieldsOf(schema: Record<string, unknown>): Field[] {
  const required = (schema.required ?? []) as string[];
  return Object.entries((schema.properties ?? {}) as Record<string, Record<string, unknown>>).map(
    ([name, of]) => {
      const options = (of.enum ?? []) as string[];
      const min = (of.minimum ?? of.minLength) as number | undefined;
      const max = (of.maximum ?? of.maxLength) as number | undefined;
      return {
        name,
        label: readable(name),
        ...(of.description ? { about: String(of.description) } : {}),
        type: options.length ? "enum" : (of.type as "string" | "integer" | "boolean"),
        options,
        required: required.includes(name),
        secret: of.writeOnly === true,
        ...(of.default === undefined ? {} : { standard: of.default as string | number | boolean }),
        ...(min === undefined ? {} : { min }),
        ...(max === undefined ? {} : { max }),
      };
    },
  );
}

/**
 * All of a module's settings as the server takes them. One left empty, or as it is when nobody chose,
 * is left out, so that it keeps following the module. A secret is sent only when it is typed anew, or
 * as null to be forgotten.
 */
export function settingsBody(
  fields: Field[],
  now: Record<string, string>,
  forget: string[],
): Record<string, string | number | boolean | null> {
  const body: Record<string, string | number | boolean | null> = {};
  for (const { name, type, secret, standard } of fields) {
    const typed = now[name];
    if (secret) {
      if (typed) body[name] = typed;
      else if (forget.includes(name)) body[name] = null;
      continue;
    }
    if (typed === undefined || typed === "") continue;
    const value = type === "integer" ? Number(typed) : type === "boolean" ? typed === "true" : typed;
    if (value !== standard) body[name] = value;
  }
  return body;
}
