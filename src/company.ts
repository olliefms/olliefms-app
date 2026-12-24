import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { useInstall } from "./app.js";
import { wearChrome } from "./chrome/used.js";
import { SUSPENDED, saysSuspended } from "./export/closed.js";
import { wearTheme } from "./theme/apply.js";
import { contrast } from "./theme/theme.js";

/** The company as its sign-in page shows it, which the server tells anyone. */
export interface Company {
  name: string;
  color?: string;
  /** What it chose for the bar at the top, where that isn't its main color. */
  menu?: string;
  logo?: string;
}

const KEY = "olliefms.company";
/** How long the page waits before it shows itself without the company. */
const PATIENCE_MS = 2_000;
const HEX = /^#[0-9a-f]{6}$/;
const LOGO = /^\/brand\/logo\/[0-9a-f]{64}\.(png|jpg|webp)$/;

/** Reads the server's answer. Null when the company has no name yet, or the answer is something else. */
export function companyOf(answer: unknown, server: string): Company | null {
  const brand = (answer as { brand?: unknown } | null)?.brand as Record<string, unknown> | null | undefined;
  if (typeof brand?.name !== "string" || !brand.name.trim()) return null;
  const { name, mainColor, menuColor, logoUrl } = brand;
  return {
    name,
    ...(typeof mainColor === "string" && HEX.test(mainColor) && { color: mainColor }),
    ...(typeof menuColor === "string" && HEX.test(menuColor) && { menu: menuColor }),
    ...(typeof logoUrl === "string" && LOGO.test(logoUrl) && { logo: server + logoUrl }),
  };
}

/** The brand this server gave last, whoever asked: its colors, until the person signed in is known. */
export const keptBrand = (server: string): unknown => keptAnswer(server)?.brand;
/** Its theme, the same way: it is on from the start, whoever is signed in. */
export const keptTheme = (server: string): unknown => keptAnswer(server)?.theme;
/** Where its chrome module is. */
export const keptChrome = (server: string): unknown => keptAnswer(server)?.chrome;
function keptAnswer(server: string): { brand?: unknown; theme?: unknown; chrome?: unknown } | undefined {
  try {
    const { from, answer } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return from === server ? answer : undefined;
  } catch {
    return undefined;
  }
}

/** What this browser was told last, so that the page opens in the company's dress at once, and offline. */
const kept = (server: string): Company | null | undefined => {
  const brand = keptBrand(server);
  return brand === undefined ? undefined : companyOf({ brand }, server);
};

/** No company has this address, which a server for many says with an empty 404. */
export const NOBODY = "nobody";
type Missing = typeof NOBODY | typeof SUSPENDED;

const keep = (server: string, answer: unknown) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ from: server, answer }));
  } catch {} // full or blocked: it is asked again next time
};

/** Another copy of the server can go on giving the old answer for 5 seconds after a change. */
export const SHOWN_MS = 6_000;
const changed: { [part in "theme" | "chrome"]?: { value: unknown; until: number } } = {};
/** What was saved in this tab, whatever answers from before it still say. */
function change(part: "theme" | "chrome", value: unknown, server: string) {
  changed[part] = { value, until: performance.now() + SHOWN_MS };
  keep(server, { ...keptAnswer(server), [part]: value });
}
/** Puts on a theme that was saved, or taken off. */
export function wearSaved(theme: unknown, server: string) {
  change("theme", theme, server);
  wearTheme(theme, server);
}
/** The same for the chrome module: where it is, or null for off. */
export function wearSwitched(path: string | null, server: string) {
  change("chrome", path, server);
  void wearChrome(path);
}

export async function ask(server: string): Promise<Company | Missing | null> {
  const asked = performance.now();
  try {
    const res = await fetch(`${server}/v1/brand`, { signal: AbortSignal.timeout(PATIENCE_MS) });
    if (res.status === 404 && !(await res.text())) return NOBODY;
    if (res.status === 403 && saysSuspended(await res.json())) return SUSPENDED;
    // A server from before it could say asks for a sign-in.
    if (!res.ok) throw new Error(`${res.status}`);
    const told = await res.json();
    const answer = { ...told };
    for (const [part, { value, until }] of Object.entries(changed)) if (asked < until) answer[part] = value;
    keep(server, answer);
    wearTheme(answer?.theme, server);
    void wearChrome(answer?.chrome);
    return companyOf(answer, server);
  } catch {
    return kept(server) ?? null;
  }
}

/** The company to show before anyone is signed in. Undefined until that is known. */
export function useCompany(refetchInterval: number | false = false): Company | Missing | null | undefined {
  const { server } = useInstall().config;
  return useQuery({
    queryKey: ["company", server],
    queryFn: () => ask(server),
    // Offline it answers with what it was told last, or nobody.
    networkMode: "always",
    refetchInterval,
    placeholderData: () => kept(server),
  }).data;
}

const DARK = "#000000";

/** The company's colors on what carries them, as it chose them. The words on it are white or black, whichever reads better. */
export const dress = (color: string, menu = color) =>
  ({
    "--band": menu,
    "--button": color,
    "--on-button": contrast("#ffffff", color) >= contrast(DARK, color) ? "#ffffff" : DARK,
    "--edge": "var(--control)",
  }) as CSSProperties;
