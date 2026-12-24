import { readJson } from "../config.js";
import { BUILTIN } from "./builtin.js";
import { type CompanyColors, colorsIn, companyColors, type Shown } from "./company.js";
import { companyTheme, type Mode, parseTheme, type Theme } from "./theme.js";

/** What a person picked on their account page, for this browser. */
export type Appearance = "system" | Mode;
const APPEARANCE_KEY = "olliefms.appearance";

export function appearance(): Appearance {
  try {
    const kept = localStorage.getItem(APPEARANCE_KEY);
    return kept === "light" || kept === "dark" ? kept : "system";
  } catch {
    return "system"; // a browser that blocks storage still gets a readable page
  }
}

/** The colours to use: the theme's only ones, else what the person or their system asks for. */
export function modeFor(theme: Theme, wanted: Appearance, systemDark: boolean): Mode {
  if (!theme.colors.light) return "dark";
  if (!theme.colors.dark) return "light";
  return wanted === "system" ? (systemDark ? "dark" : "light") : wanted;
}

const systemDark = matchMedia("(prefers-color-scheme: dark)");

let shown: Mode = "light";
let colors: Shown = colorsIn(BUILTIN, "light", null);
let worn: Theme | undefined;
let company: CompanyColors | null = null;
const painted = new Set<() => void>();
export const shownMode = () => shown;
export const shownColors = () => colors;
export function onPaint(listener: () => void): () => void {
  painted.add(listener);
  return () => painted.delete(listener);
}

function paint(theme: Theme) {
  const mode = modeFor(theme, appearance(), systemDark.matches);
  worn = theme;
  colors = colorsIn(theme, mode, company);
  const root = document.documentElement;
  for (const [name, color] of Object.entries(colors))
    root.style.setProperty(`--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`, color);
  root.style.colorScheme = mode;
  root.toggleAttribute("data-dark", mode === "dark");
  shown = mode;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors.nav);
  for (const listener of painted) listener();
}

export function setAppearance(theme: Theme, wanted: Appearance) {
  if (wanted === "system") localStorage.removeItem(APPEARANCE_KEY);
  else localStorage.setItem(APPEARANCE_KEY, wanted);
  paint(theme);
}

/** Puts the company's colors over the theme, or takes them off. `brand` is as the server gives it. */
export function wearCompany(brand: unknown) {
  const next = companyColors(brand);
  if (JSON.stringify(next) === JSON.stringify(company)) return;
  company = next;
  if (worn) paint(worn);
}

/** The page's own icons and font, for when a theme with others goes. */
const LINKS = ["icon", "apple-touch-icon", "manifest"] as const;
const link = (rel: string) => document.querySelector(`link[rel="${rel}"]`);
const first = new Map(LINKS.map((rel) => [rel, link(rel)?.getAttribute("href")]));
let faces: FontFace[] = [];

/** Puts a theme on the page: colours, corners, spacing, font, icon and install details. */
function put(theme: Theme) {
  const root = document.documentElement;
  root.style.setProperty("--radius", `${theme.radius}px`);
  root.dataset.density = theme.density;
  for (const face of faces) document.fonts.delete(face);
  faces = [];
  if (theme.font) {
    // By a name of its own: a theme's files never stand in for the app's own font, which the legal notices keep.
    const family = `Theme ${theme.font.family}`;
    root.style.setProperty("--font", `"${family}", "${theme.font.family}", system-ui, sans-serif`);
    for (const { src, weight, style } of theme.font.files) {
      const face = new FontFace(family, `url("${src}")`, { weight, style, display: "swap" });
      document.fonts.add(face);
      faces.push(face);
      face.load().catch(() => console.warn(`The theme's font could not be loaded: ${src}`));
    }
  } else root.style.removeProperty("--font");
  const { icon, manifest } = theme.brand;
  for (const [rel, own] of [
    ["icon", icon],
    ["apple-touch-icon", icon],
    ["manifest", manifest],
  ] as const) {
    const href = own ?? first.get(rel);
    if (href && link(rel)?.getAttribute("href") !== href) link(rel)?.setAttribute("href", href);
  }
  paint(theme);
}

/** The theme the page has on, and why the company's own was not used. */
export interface Worn {
  theme: Theme;
  problem?: string;
}
let install: Theme = BUILTIN;
let now: Worn = { theme: BUILTIN };
let asked = "null";
let listening = false;
export const wornTheme = () => now;
/** The one it goes back to without a company's own. */
export const installTheme = () => install;

/** Puts the install's theme on the page, and keeps it for whatever a company's own leaves out. */
export function applyTheme(theme: Theme) {
  install = theme;
  now = { theme };
  asked = "null";
  put(theme);
  document.title = theme.brand.name;
  if (listening) return;
  listening = true;
  const again = () => worn && paint(worn);
  systemDark.addEventListener("change", again);
  addEventListener("storage", (e) => {
    if (e.key === APPEARANCE_KEY || e.key === null) again();
  });
}

/** Puts the company's own theme over the install's, or takes it off. `raw` is as the server gives it. */
export function wearTheme(raw: unknown, server: string) {
  const asks = JSON.stringify(raw ?? null);
  if (asks === asked) return;
  asked = asks;
  try {
    now = { theme: raw ? companyTheme(install, raw, server) : install };
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error(`The company's theme was not used: ${problem}`);
    now = { theme: install, problem };
  }
  put(now.theme);
}

/** Loads the install's theme, or the built-in one with the reason when it can't be used. */
export async function loadTheme(url: string | undefined): Promise<{ theme: Theme; problem?: string }> {
  if (!url) return { theme: BUILTIN };
  try {
    return { theme: parseTheme(await readJson(url, "theme.json"), url) };
  } catch (e) {
    const problem = e instanceof Error ? e.message : String(e);
    console.error(`The theme at ${url} was not used: ${problem}`);
    return { theme: BUILTIN, problem };
  }
}
