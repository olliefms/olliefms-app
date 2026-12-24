import type { OperationId } from "@olliefms/sdk";
import { HostUnreachable, readJson } from "../config.js";
import { canRead } from "../extensions/extensions.js";

// The description of a chrome module, version 1, as docs/chrome.md gives it. It is data: what it names runs
// only in frames of its own, sealed off from the app, in place of the app's bars or menu.

export const CHROME_FORMAT = 1;

/** Across the top of everything, the side menu, the line at the top of each page, and a phone's bottom bar. */
export const AREAS = ["top", "menu", "line", "bottom"] as const;
export type Area = (typeof AREAS)[number];
/** What the line can take over from the page, beside its title. */
export const TAKES = ["tabs", "buttons"] as const;
export type Taken = (typeof TAKES)[number];

export interface AreaFrame {
  /** The page it is. */
  url: string;
  /** In pixels: how high a bar is, or how wide the menu. */
  size: number;
  /** The same on a phone. */
  phoneSize: number;
  takes: Taken[];
  phoneTakes: Taken[];
  /** The "/" key goes here. */
  slash: boolean;
}

export interface Chrome {
  /** The address of its description. */
  at: string;
  id: string;
  name: string;
  publisher: string;
  version: string;
  areas: Partial<Record<Area, AreaFrame>>;
  /** The only server reads it can ask for. */
  reads: OperationId[];
  /** The other sites it can open, in a tab of their own, besides the person's own apps. */
  links: string[];
  /** For the module itself: the app hands it over and reads nothing in it. */
  settings: Record<string, unknown>;
}

const ENTRIES = ["format", "id", "name", "publisher", "version", "areas", "reads", "links", "settings"];
/** What each area can say of itself, and the least and most it can take of the screen. */
const SHAPES: Record<Area, { size: "height" | "width"; least: number; most: number; entries: string[] }> = {
  top: { size: "height", least: 24, most: 120, entries: ["url", "height", "phoneHeight", "slash"] },
  menu: { size: "width", least: 40, most: 360, entries: ["url", "width", "slash"] },
  line: {
    size: "height",
    least: 24,
    most: 120,
    entries: ["url", "height", "phoneHeight", "slash", "takes", "phoneTakes"],
  },
  bottom: { size: "height", least: 40, most: 120, entries: ["url", "height"] },
};
const MOST_LINKS = 50;
const MOST_SETTINGS = 20_000;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Checks a parsed description found at `at`. Throws one Error naming everything wrong with it. */
export function parseChrome(raw: unknown, at: string): Chrome {
  if (!isObject(raw) || raw.format !== CHROME_FORMAT)
    throw new Error(`the description must hold "format": ${CHROME_FORMAT}`);
  const wrong: string[] = [];
  const unknown = (given: object, entries: string[], where: string) => {
    for (const key of Object.keys(given))
      if (!entries.includes(key)) wrong.push(`${where} has an unknown entry, "${key}"`);
  };
  unknown(raw, ENTRIES, "the description");
  const words = (key: string, most: number) => {
    const value = raw[key];
    if (typeof value === "string" && value.trim() && value.length <= most) return value.trim();
    wrong.push(`"${key}" must be text of 1 to ${most} characters`);
    return "";
  };
  const several = <T extends string>(
    value: unknown,
    called: string,
    known: (one: string) => one is T,
    of: string,
  ): T[] => {
    if (!Array.isArray(value)) {
      wrong.push(`${called} must be a list`);
      return [];
    }
    return [...new Set<unknown>(value)].filter((one): one is T => {
      if (typeof one === "string" && known(one)) return true;
      wrong.push(`"${String(one)}" in ${called} is not ${of}`);
      return false;
    });
  };
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(id)) wrong.push('"id" must be lowercase letters, digits and -');

  const areas: Chrome["areas"] = {};
  const given = isObject(raw.areas) ? raw.areas : {};
  unknown(given, [...AREAS], '"areas"');
  const home = new URL(at).origin;
  for (const area of AREAS) {
    const one = given[area];
    if (one === undefined) continue;
    const called = `"${area}"`;
    if (!isObject(one)) {
      wrong.push(`${called} must be an object`);
      continue;
    }
    const { size: measure, least, most, entries } = SHAPES[area];
    unknown(one, entries, called);
    const page = typeof one.url === "string" && URL.canParse(one.url, at) ? new URL(one.url, at) : undefined;
    // Only /extensions/ is served in a way that seals what is in it. Another site could change it unseen.
    if (!page || page.origin !== home || !page.pathname.startsWith("/extensions/"))
      wrong.push(`${called}: "url" must be under /extensions/ on the app's own address`);
    const pixels = (key: string, otherwise?: number) => {
      const value = one[key] ?? otherwise;
      if (typeof value === "number" && value >= least && value <= most) return value;
      wrong.push(`${called}: "${key}" must be a number from ${least} to ${most}`);
      return least;
    };
    const taken = (key: string, otherwise: Taken[]) =>
      one[key] === undefined
        ? otherwise
        : several(
            one[key],
            `"${key}" of ${called}`,
            (v): v is Taken => TAKES.includes(v as Taken),
            TAKES.join(" or "),
          );
    if (one.slash !== undefined && typeof one.slash !== "boolean")
      wrong.push(`${called}: "slash" must be true or false`);
    const size = pixels(measure);
    const takes = taken("takes", []);
    areas[area] = {
      url: page?.href ?? "",
      size,
      phoneSize: one.phoneHeight === undefined ? size : pixels("phoneHeight"),
      takes,
      phoneTakes: taken("phoneTakes", takes),
      slash: one.slash === true,
    };
  }
  if (!isObject(raw.areas) || !AREAS.some((area) => given[area] !== undefined))
    wrong.push(`"areas" must hold at least one of ${AREAS.join(", ")}`);

  const links = several(
    raw.links ?? [],
    '"links"',
    // One by one: a pattern such as https://*.example.com would name nothing.
    (one): one is string =>
      /^https:\/\/[a-z0-9.:-]+$/.test(one) && URL.canParse(one) && new URL(one).origin === one,
    "a site such as https://app.example.com",
  );
  if (links.length > MOST_LINKS) wrong.push(`"links" can hold ${MOST_LINKS} sites`);
  const settings = raw.settings ?? {};
  if (!isObject(settings)) wrong.push('"settings" must be an object');
  else if (JSON.stringify(settings).length > MOST_SETTINGS)
    wrong.push(`"settings" can hold ${MOST_SETTINGS.toLocaleString("en")} characters`);

  const chrome: Chrome = {
    at,
    id,
    name: words("name", 40),
    publisher: words("publisher", 60),
    version: words("version", 30),
    areas,
    reads: several(raw.reads ?? [], '"reads"', canRead, "a server read it can have"),
    links,
    settings: isObject(settings) ? settings : {},
  };
  if (wrong.length) throw new Error(wrong.join("; "));
  return chrome;
}

/** The app waits this long for it before it opens. */
const PATIENCE = 4_000;
/** A chrome module, or none with the reason when its description can't be used. */
export async function loadChrome(
  url: string | undefined,
): Promise<{ chrome?: Chrome; problem?: string /** Likely to pass. */; unreachable?: true }> {
  if (!url) return {};
  try {
    return { chrome: parseChrome(await readJson(url, "the description", PATIENCE), url) };
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error(`The chrome module at ${url} was not used: ${problem}`);
    return { problem, ...(e instanceof HostUnreachable && { unreachable: true }) };
  }
}
