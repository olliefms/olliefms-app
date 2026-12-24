import { useQuery } from "@tanstack/react-query";
import type { CSSProperties } from "react";
import { useInstall } from "./app.js";
import { SUSPENDED, saysSuspended } from "./export/closed.js";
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
export function keptBrand(server: string): unknown {
  try {
    const { from, answer } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return from === server ? answer?.brand : undefined;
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

export async function ask(server: string): Promise<Company | Missing | null> {
  try {
    const res = await fetch(`${server}/v1/brand`, { signal: AbortSignal.timeout(PATIENCE_MS) });
    if (res.status === 404 && !(await res.text())) return NOBODY;
    if (res.status === 403 && saysSuspended(await res.json())) return SUSPENDED;
    // A server from before it could say asks for a sign-in.
    if (!res.ok) throw new Error(`${res.status}`);
    const answer = await res.json();
    try {
      localStorage.setItem(KEY, JSON.stringify({ from: server, answer }));
    } catch {} // full or blocked: it is asked again next time
    return companyOf(answer, server);
  } catch {
    return kept(server) ?? null;
  }
}

/** The company to show before anyone is signed in. Undefined until that is known. */
export function useCompany(): Company | Missing | null | undefined {
  const { server } = useInstall().config;
  return useQuery({
    queryKey: ["company", server],
    queryFn: () => ask(server),
    // Offline it answers with what it was told last, or nobody.
    networkMode: "always",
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
