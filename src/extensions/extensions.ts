import { OPERATIONS, type OperationId } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import type { AppConfig } from "../config.js";
import { readJson } from "../config.js";
import { can } from "../features/model.js";

// The list of widgets and screens, version 1, as docs/extensions.md describes it. The list is data: what it
// names runs only in a frame of its own, sealed off from the app.

export const EXTENSION_FORMAT = 1;

/** Where one can be shown: a page of its own in the menu, or a card on every trip's or load's page. */
export const PLACES = ["menu", "trip", "load"] as const;
export type Place = (typeof PLACES)[number];

export interface Extension {
  id: string;
  name: string;
  publisher: string;
  version: string;
  /** The page it is. */
  url: string;
  places: Place[];
  /** The only server reads it can ask for. It shows only to people who may do all of them. */
  reads: OperationId[];
}

const MOST = 20;
const ENTRIES = ["id", "name", "publisher", "version", "url", "places", "reads"];
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Reads never offered: how the server is run, and answers that hold a secret, such as a link that lets anybody in. */
const NEVER =
  /^(devices|documents\.accesses|email|idp|instance|modules|principals|push|tracking|users|webhooks)(\.|$)/;
/** Reads for which the server wants more than their operation says. */
const ALSO: Partial<Record<OperationId, string[]>> = {
  "maintenance.costs": ["expenses:read"],
  "trips.hoursPlan": ["trips:read", "stops:read"],
};

/** Reads that answer with data, and change nothing. Not files, streams or what needs no sign-in. */
export function canRead(operation: string): operation is OperationId {
  if (!Object.hasOwn(OPERATIONS, operation) || NEVER.test(operation)) return false;
  const { method, response, public: open } = OPERATIONS[operation as OperationId];
  return method === "GET" && response === "json" && !open;
}

/** Checks a parsed list found at `at`. Throws one Error naming everything wrong with it. */
export function parseExtensions(raw: unknown, at: string): Extension[] {
  if (!isObject(raw) || raw.format !== EXTENSION_FORMAT || !Array.isArray(raw.extensions))
    throw new Error(`the list must hold "format": ${EXTENSION_FORMAT} and a list of "extensions"`);
  const wrong: string[] = [];
  for (const key of Object.keys(raw))
    if (key !== "format" && key !== "extensions") wrong.push(`the list has an unknown entry, "${key}"`);
  if (raw.extensions.length > MOST) wrong.push(`the list can hold ${MOST} extensions`);
  const seen = new Set<string>();
  const home = new URL(at).origin;
  const list = raw.extensions.map((one: unknown, i): Extension => {
    const given = isObject(one) ? one : {};
    const id = typeof given.id === "string" ? given.id : "";
    const called = id ? `"${id}"` : `extension ${i + 1}`;
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id))
      wrong.push(`${called}: "id" must be lowercase letters, digits and -`);
    else if (seen.has(id)) wrong.push(`${called} is listed twice`);
    seen.add(id);
    for (const key of Object.keys(given))
      if (!ENTRIES.includes(key)) wrong.push(`${called} has an unknown entry, "${key}"`);
    const words = (key: string, most: number) => {
      const value = given[key];
      if (typeof value === "string" && value.trim() && value.length <= most) return value.trim();
      wrong.push(`${called}: "${key}" must be text of 1 to ${most} characters`);
      return "";
    };
    const several = <T extends string>(
      key: string,
      known: (value: string) => value is T,
      of: string,
    ): T[] => {
      const value = given[key];
      const values = Array.isArray(value) ? value : [];
      if (!Array.isArray(value)) wrong.push(`${called}: "${key}" must be a list`);
      return [...new Set(values)].filter((v): v is T => {
        if (typeof v === "string" && known(v)) return true;
        wrong.push(`${called}: "${String(v)}" in "${key}" is not ${of}`);
        return false;
      });
    };
    const url = words("url", 500);
    const page = URL.canParse(url, at) ? new URL(url, at) : undefined;
    // On the app's own address only /extensions/ is served in a way that seals what is in it.
    const fits =
      page &&
      !page.username &&
      (page.origin === home ? page.pathname.startsWith("/extensions/") : page.protocol === "https:");
    if (url && !fits)
      wrong.push(
        `${called}: "url" must start with https://, or be under /extensions/ on the app's own address`,
      );
    const places = several("places", (v): v is Place => PLACES.includes(v as Place), PLACES.join(", "));
    if (Array.isArray(given.places) && !given.places.length) wrong.push(`${called}: "places" is empty`);
    return {
      id,
      name: words("name", 30),
      publisher: words("publisher", 60),
      version: words("version", 30),
      url: page?.href ?? "",
      places,
      reads: several("reads", canRead, "a server read it can have"),
    };
  });
  if (wrong.length) throw new Error(wrong.join("; "));
  return list;
}

/** The install's widgets and screens, or none with the reason when the list can't be used. */
export async function loadExtensions(
  url: AppConfig["extensions"],
): Promise<{ extensions: Extension[]; problem?: string }> {
  if (!url) return { extensions: [] };
  try {
    return { extensions: parseExtensions(await readJson(url, "the extensions list"), url) };
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error(`The extensions at ${url} were not used: ${problem}`);
    return { extensions: [], problem };
  }
}

type Asker = Pick<Me, "scopes" | "scopePrefix">;
/** Whether the server would do this read for this person. */
export const mayRead = (me: Asker, read: OperationId): boolean =>
  can(me, read) && (ALSO[read] ?? []).every((scope) => me.scopes.includes(me.scopePrefix + scope));

/** Those for one place that this person may use. */
export const extensionsFor = (all: readonly Extension[], place: Place, me: Asker): Extension[] =>
  all.filter(({ places, reads }) => places.includes(place) && reads.every((read) => mayRead(me, read)));
