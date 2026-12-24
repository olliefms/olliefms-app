import { COLORS, type ColorName, type Mode } from "./theme.js";

// The company's own colors, which the server works out from the one or two that it chose. They go over the
// install's theme name by name. What is late or wrong keeps the theme's colors.

type Status = "danger" | "dangerSoft" | "warning" | "warningSoft" | "success" | "successSoft";
/**
 * Every color of a palette. `button` and `onButton` are for what is filled and has words on it, and `accent` is
 * for marks without words: for a yellow company the two differ. A theme has one color for both, its accent.
 */
export type ShadeName = Exclude<ColorName, Status> | "button" | "onButton";
export type Shades = Record<ShadeName, string>;
export type CompanyColors = Record<Mode, Shades>;

const SHADES = [
  ...COLORS.filter((name) => !/^(danger|warning|success)/.test(name)),
  "button",
  "onButton",
] as ShadeName[];
const HEX = /^#[0-9a-f]{6}$/i;

const shadesOf = (said: unknown): Shades | null => {
  const all = said as Record<string, unknown> | null | undefined;
  return SHADES.every((name) => typeof all?.[name] === "string" && HEX.test(all[name]))
    ? (Object.fromEntries(SHADES.map((name) => [name, all?.[name]])) as Shades)
    : null;
};

/** A brand's palette, or null where the company chose no color or the server is from before palettes. */
export function companyColors(brand: unknown): CompanyColors | null {
  const palette = (brand as { palette?: Partial<Record<Mode, unknown>> | null } | null | undefined)?.palette;
  const [light, dark] = [shadesOf(palette?.light), shadesOf(palette?.dark)];
  return light && dark ? { light, dark } : null;
}
