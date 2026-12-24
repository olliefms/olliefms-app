import { readJson } from "../config.js";
import { BUILTIN } from "./builtin.js";
import { type CompanyColors, companyColors } from "./company.js";
import { type Mode, type Palette, parseTheme, type Theme } from "./theme.js";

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

/** The colors on the page: the theme's, with the company's over them. */
export type Shown = Palette & { button: string; onButton: string };
export function colorsIn(theme: Theme, mode: Mode, company: CompanyColors | null): Shown {
  const own = theme.colors[mode] ?? (BUILTIN.colors[mode] as Palette);
  return { ...own, button: own.accent, onButton: own.onAccent, ...company?.[mode] };
}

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

/** Puts a theme on the page: colours, corners, spacing, font, icon and install details. */
export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.style.setProperty("--radius", `${theme.radius}px`);
  root.dataset.density = theme.density;
  if (theme.font) {
    root.style.setProperty("--font", `"${theme.font.family}", system-ui, sans-serif`);
    for (const { src, weight, style } of theme.font.files) {
      const face = new FontFace(theme.font.family, `url("${src}")`, { weight, style, display: "swap" });
      document.fonts.add(face);
      face.load().catch(() => console.warn(`The theme's font could not be loaded: ${src}`));
    }
  }
  if (theme.brand.icon) {
    document.querySelector('link[rel="icon"]')?.setAttribute("href", theme.brand.icon);
    document.querySelector('link[rel="apple-touch-icon"]')?.setAttribute("href", theme.brand.icon);
  }
  if (theme.brand.manifest)
    document.querySelector('link[rel="manifest"]')?.setAttribute("href", theme.brand.manifest);
  document.title = theme.brand.name;
  paint(theme);
  systemDark.addEventListener("change", () => paint(theme));
  addEventListener("storage", (e) => {
    if (e.key === APPEARANCE_KEY || e.key === null) paint(theme);
  });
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
