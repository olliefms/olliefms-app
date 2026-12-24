/** What whoever runs this install has set, read from `/config.json` when the app starts. */
export interface AppConfig {
  /** The OllieFMS server's address, without a trailing slash. */
  server: string;
  /** The client id the app is registered under at the authorization server. */
  clientId: string;
  /** The address of a theme's `theme.json` on this host. The built-in theme when absent. */
  theme?: string;
  /** Scopes to ask for at sign-in. Every scope the server lists when absent. */
  scope?: string;
  /** The address of the map's style, in light and in dark. */
  mapStyle: string;
  mapStyleDark: string;
  /** The style with photos from the air. The maps have no button for them when absent. */
  mapStyleAerial?: string;
  /** The address of the list of widgets and screens on this host. None when absent. */
  extensions?: string;
  /** The driver app's address, offered beside this app before sign-in. No choice when absent. */
  driverApp?: string;
  /** What is wrong with a setting that the app can do without. */
  problem?: string;
  /** The address of a chrome module's description on this host. The app's own layout when absent. */
  chrome?: string;
  /** Settings this version doesn't know. An older copy opened offline may meet a newer file. */
  unknown?: string[];
}

/** The host didn't answer: likely to pass, unlike a wrong setting. */
export class HostUnreachable extends Error {}

const KEYS = [
  "server",
  "clientId",
  "theme",
  "scope",
  "mapStyle",
  "mapStyleDark",
  "mapStyleAerial",
  "extensions",
  "driverApp",
  "chrome",
];
const MAP = {
  mapStyle: "https://tiles.openfreemap.org/styles/positron",
  mapStyleDark: "https://tiles.openfreemap.org/styles/dark",
  mapStyleAerial: "/aerial.json",
};
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;

/** Checks a parsed config.json. Throws an Error a person setting up the app can act on. */
export function parseConfig(raw: unknown, origin: string): AppConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("config.json must hold one object");
  const given = raw as Record<string, unknown>;
  for (const key of KEYS)
    if (given[key] !== undefined && typeof given[key] !== "string")
      throw new Error(`config.json: "${key}" must be text`);
  const { server, clientId, theme, scope, extensions, chrome, driverApp } = given as Partial<
    Record<string, string>
  >;

  let url: URL;
  try {
    url = new URL(server || origin);
  } catch {
    throw new Error(`config.json: "server" is not a web address: ${server}`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL.test(url.hostname)))
    throw new Error(`config.json: "server" must start with https:// (http:// works for localhost only)`);
  if (url.search || url.hash || url.username)
    throw new Error(`config.json: "server" must be a plain address, with nothing after the path`);

  const style = (key: keyof typeof MAP, otherwise: string) => {
    const value = (given[key] as string | undefined) || otherwise;
    const at = URL.canParse(value, origin) ? new URL(value, origin) : undefined;
    if (!at || (at.protocol !== "https:" && at.origin !== origin && !LOCAL.test(at.hostname)))
      throw new Error(
        `config.json: "${key}" must start with https://, or be a path on the app's own address`,
      );
    return at.href;
  };
  const mapStyle = style("mapStyle", MAP.mapStyle);
  const config: AppConfig = {
    server: url.href.replace(/\/+$/, ""),
    clientId: clientId || "olliefms-app",
    mapStyle,
    // An install with one style of its own uses it for both.
    mapStyleDark: style("mapStyleDark", given.mapStyle ? mapStyle : MAP.mapStyleDark),
  };
  // The built-in photos read from hosts that an install with a style of its own may not let the browser reach.
  const aerial = given.mapStyleAerial || (given.mapStyle ? "none" : "");
  if (aerial !== "none") config.mapStyleAerial = style("mapStyleAerial", MAP.mapStyleAerial);
  const own = (key: string, value: string) => {
    if (!URL.canParse(value, origin) || new URL(value, origin).origin !== origin)
      throw new Error(`config.json: "${key}" must be on the app's own address`);
    return new URL(value, origin).href;
  };
  if (theme) config.theme = own("theme", theme);
  if (extensions) config.extensions = own("extensions", extensions);
  if (chrome) config.chrome = own("chrome", chrome);
  if (scope) config.scope = scope;
  // Only a link, which is no reason to keep the office out. The host fills in {tenant} from the app's own address,
  // and leaves nothing where that has no company in it.
  if (driverApp && !/^https?:\/\/\./.test(driverApp)) {
    const at = URL.canParse(driverApp) ? new URL(driverApp) : undefined;
    if (/[{}]/.test(driverApp))
      config.problem = `config.json: the web server has to fill in ${driverApp}, as the Caddyfile does`;
    else if (!at || (at.protocol !== "https:" && !(at.protocol === "http:" && LOCAL.test(at.hostname))))
      config.problem = `config.json: "driverApp" must start with https:// (http:// works for localhost only)`;
    else if (at.origin !== origin) config.driverApp = at.href;
  }
  const unknown = Object.keys(given).filter((key) => !KEYS.includes(key));
  if (unknown.length) config.unknown = unknown;
  return config;
}

/** Reads a JSON file from the app's own host. A host that answers every path with a page is told apart. */
export async function readJson(url: string, name: string, patience?: number): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      cache: "no-cache",
      ...(patience && { signal: AbortSignal.timeout(patience) }),
    });
  } catch {
    throw new HostUnreachable(`${name} could not be reached`);
  }
  if (res.status >= 500) throw new HostUnreachable(`${name} could not be read (${res.status})`);
  if (!res.ok) throw new Error(`${name} could not be read (${res.status})`);
  try {
    return await res.json();
  } catch (e) {
    if (e instanceof DOMException) throw new HostUnreachable(`${name} took too long`);
    throw new Error(`${name} is missing or is not valid JSON`);
  }
}

export async function loadConfig(): Promise<AppConfig> {
  return parseConfig(await readJson("/config.json", "config.json"), location.origin);
}
