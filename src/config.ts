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
}

const KEYS = ["server", "clientId", "theme", "scope"];
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;

/** Checks a parsed config.json. Throws an Error a person setting up the app can act on. */
export function parseConfig(raw: unknown, origin: string): AppConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("config.json must hold one object");
  const given = raw as Record<string, unknown>;
  for (const key of Object.keys(given))
    if (!KEYS.includes(key))
      throw new Error(`config.json has an unknown setting, "${key}". It takes ${KEYS.join(", ")}`);
  for (const key of KEYS)
    if (given[key] !== undefined && typeof given[key] !== "string")
      throw new Error(`config.json: "${key}" must be text`);
  const { server, clientId, theme, scope } = given as Partial<Record<string, string>>;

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

  const config: AppConfig = { server: url.href.replace(/\/+$/, ""), clientId: clientId || "olliefms-app" };
  if (theme) {
    if (new URL(theme, origin).origin !== origin)
      throw new Error(`config.json: "theme" must be on the app's own address`);
    config.theme = new URL(theme, origin).href;
  }
  if (scope) config.scope = scope;
  return config;
}

/** Reads a JSON file from the app's own host. A host that answers every path with a page is told apart. */
export async function readJson(url: string, name: string): Promise<unknown> {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok) throw new Error(`${name} could not be read (${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new Error(`${name} is missing or is not valid JSON`);
  }
}

export async function loadConfig(): Promise<AppConfig> {
  return parseConfig(await readJson("/config.json", "config.json"), location.origin);
}
