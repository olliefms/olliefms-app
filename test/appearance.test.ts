import { describe, expect, it } from "vitest";
import { distance, logoColors, pairOf } from "../src/settings/logoColors.js";
import { BUILTIN } from "../src/theme/builtin.js";
import { colorsIn, companyColors } from "../src/theme/company.js";
import { contrast, type Palette } from "../src/theme/theme.js";

const own = (color: string) => ({
  ...Object.fromEntries(
    Object.keys(BUILTIN.colors.light ?? {})
      .filter((name) => !/^(danger|warning|success)/.test(name))
      .map((name) => [name, color]),
  ),
  button: color,
  onButton: "#000000",
});

describe("a company's colors", () => {
  it("are the server's palette, without what is late or wrong", () => {
    const light = { ...own("#112233"), danger: "#00ff00", other: "#445566" };
    const colors = companyColors({ palette: { light, dark: own("#aabbcc"), tablet: {} } });
    expect(colors?.light).toEqual(own("#112233"));
    expect(colors?.dark.nav).toBe("#aabbcc");
  });

  it("are none without a palette that is whole", () => {
    const { nav, ...part } = own("#112233") as Record<string, string>;
    const whole = own("#112233");
    for (const palette of [
      undefined,
      null,
      {},
      { light: whole },
      { light: part, dark: whole },
      { light: { ...whole, nav: "url(x)" }, dark: whole },
    ])
      expect(companyColors({ palette })).toBeNull();
    expect(companyColors(undefined)).toBeNull();
    expect(companyColors(null)).toBeNull();
  });
});

describe("the colors on the page", () => {
  const dark = BUILTIN.colors.dark as Palette;
  const colors = companyColors({
    palette: { light: own("#112233"), dark: { ...own("#dddddd"), surface: "#2a2a2a", text: "#ffffff" } },
  });

  it("are the theme's without a company's, with its accent on buttons", () => {
    expect(colorsIn(BUILTIN, "dark", null)).toEqual({
      ...dark,
      button: dark.accent,
      onButton: dark.onAccent,
    });
  });

  it("are the company's over them, but for red, amber and green that can be read there", () => {
    const theme = { ...BUILTIN, colors: { dark: { ...dark, danger: "#ffb3a7", dangerSoft: "#402020" } } };
    const all = colorsIn(theme, "dark", colors);
    expect(all).toMatchObject({ nav: "#dddddd", button: "#dddddd", onButton: "#000000" });
    expect(all).toMatchObject({ danger: "#ffb3a7", dangerSoft: "#402020" });
  });

  it("take the built-in red where the theme's was made for a darker page", () => {
    const theme = { ...BUILTIN, colors: { dark: { ...dark, surface: "#000000", danger: "#dc4437" } } };
    expect(contrast("#dc4437", "#000000")).toBeGreaterThan(4.5);
    const all = colorsIn(theme, "dark", colors);
    expect(all).toMatchObject({ danger: dark.danger, dangerSoft: dark.dangerSoft });
    expect(contrast(all.danger, all.surface)).toBeGreaterThan(4.5);
    expect(colorsIn(theme, "dark", null).danger).toBe("#dc4437");
  });
});

/** Pixels of a logo: so many of each color, on white and on nothing. */
const drawn = (...parts: [n: number, r: number, g: number, b: number, a?: number][]) =>
  new Uint8ClampedArray(
    [...parts, [500, 255, 255, 255] as const, [500, 9, 9, 9, 0] as const].flatMap(([n, r, g, b, a = 255]) =>
      Array.from({ length: n }, () => [r, g, b, a]).flat(),
    ),
  );

describe("a logo's colors", () => {
  it("are the strongest one, and the darkest other for the menu", () => {
    const found = logoColors(drawn([400, 29, 47, 102], [300, 211, 32, 47], [5, 0, 200, 0]));
    expect(found).toEqual(["#d3202f", "#1d2f66"]);
    expect(pairOf(found)).toEqual({ mainColor: "#d3202f", menuColor: "#1d2f66" });
  });

  it("are one where its shades are all alike", () => {
    const found = logoColors(drawn([300, 28, 98, 209], [200, 34, 106, 216], [100, 24, 90, 198]));
    expect(found).toHaveLength(1);
    expect(distance(found[0] ?? "", "#1c62d1")).toBeLessThan(0.05);
    expect(pairOf(found)?.menuColor).toBeNull();
  });

  it("put black after a real color, and take it alone", () => {
    expect(pairOf(logoColors(drawn([900, 0, 0, 0], [100, 255, 212, 0])))).toEqual({
      mainColor: "#ffd400",
      menuColor: "#000000",
    });
    expect(pairOf(logoColors(drawn([100, 0, 0, 0])))?.mainColor).toBe("#000000");
  });

  it("are none in a white or empty picture", () => {
    expect(pairOf(logoColors(drawn()))).toBeNull();
    expect(logoColors(new Uint8ClampedArray())).toEqual([]);
  });
});
