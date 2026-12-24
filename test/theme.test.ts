import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BUILTIN } from "../src/theme/builtin.js";
import { companyTheme, contrast, parseTheme } from "../src/theme/theme.js";

const url = "https://fleet.example.com/themes/acme/theme.json";
const parse = (more: object = {}) => parseTheme({ format: 1, name: "Acme", ...more }, url);

it("measures contrast as WCAG does", () => {
  expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
});

it("the built-in theme passes its own checks", () => {
  expect(parse({ colors: BUILTIN.colors }).colors).toEqual(BUILTIN.colors);
});

it("every example theme is valid", () => {
  for (const name of readdirSync("examples/themes"))
    expect(() =>
      parseTheme(JSON.parse(readFileSync(`examples/themes/${name}/theme.json`, "utf8")), url),
    ).not.toThrow();
});

describe("a theme", () => {
  it("falls back to the built-in values for what it leaves out", () => {
    expect(parse()).toEqual({ ...BUILTIN, name: "Acme", publisher: undefined });
    const { colors } = parse({ colors: { light: { accent: "#7A1FA2" } } });
    expect(colors.light?.accent).toBe("#7a1fa2");
    expect(colors.light?.text).toBe(BUILTIN.colors.light?.text);
    expect(colors.dark).toBeUndefined();
  });

  it("finds its files beside theme.json", () => {
    const theme = parse({
      brand: { name: "Acme Trucking", logo: "img/logo.svg" },
      font: { family: "Acme Sans", files: [{ src: "acme.woff2", weight: "300 900" }] },
    });
    expect(theme.brand.logo).toBe("https://fleet.example.com/themes/acme/img/logo.svg");
    expect(theme.font?.files).toEqual([
      { src: "https://fleet.example.com/themes/acme/acme.woff2", weight: "300 900", style: "normal" },
    ]);
  });

  it.each([
    [{ format: 2 }, "format must be 1"],
    [{ name: undefined }, "name is missing"],
    [{ script: "alert(1)" }, 'unknown entry, "script"'],
    [{ brand: { logo: "https://elsewhere.example/logo.svg" } }, "own folder"],
    [{ brand: { logo: "../other/logo.svg" } }, "own folder"],
    [{ brand: { logo: "..%2fother/logo.html" } }, "own folder"],
    [{ brand: { logo: "..%2fother/logo.svg" } }, "own folder"],
    [{ brand: { logo: "javascript:alert(1)//.svg" } }, "own folder"],
    [{ colors: { light: { accent: "red" } } }, "must be a color"],
    [{ colors: { light: { accent: "#fff;background:url(x)" } } }, "must be a color"],
    [{ colors: { light: { nope: "#ffffff" } } }, 'unknown entry, "nope"'],
    [{ colors: { light: { text: "#cccccc" } } }, "text on background is too hard to read"],
    [{ colors: { light: { accent: "#ffffff", onAccent: "#000000" } } }, "accent on surface"],
    [{ font: { family: 'x"; color: red' } }, "letters, digits"],
    [{ font: { family: "X", files: [{ src: "x.woff2", weight: "bold" }] } }, "weight"],
    [{ radius: 99 }, "radius"],
    [{ navigation: "bottom" }, "side, top"],
  ])("is refused for %j", (more, reason) => {
    expect(() => parse(more)).toThrow(reason);
  });

  it("says everything that is wrong at once", () => {
    expect(() => parse({ radius: -1, density: "airy" })).toThrow(/density.*radius/);
  });
});

describe("a company's own theme", () => {
  const server = "https://api.example.com/fleet";
  const png = `/brand/theme/${"0a".repeat(32)}.png`;
  const install = parse({
    brand: { name: "Host", logo: "logo.svg", icon: "icon.png" },
    radius: 3,
    density: "compact",
  });
  const own = (more: object = {}) => companyTheme(install, { format: 1, name: "Own", ...more }, server);

  it("leaves the install's as it was where it says nothing", () => {
    const { name, publisher, ...rest } = install;
    expect(own()).toEqual({ ...rest, name: "Own" });
    expect(own().brand).toBe(install.brand);
  });

  it("goes over it, with its files on the server", () => {
    const theme = own({ brand: { logo: png }, radius: 20, navigation: "top" });
    expect(theme.brand).toEqual({ name: "Host", logo: server + png, icon: install.brand.icon });
    expect(theme).toMatchObject({
      radius: 20,
      density: "compact",
      navigation: "top",
      colors: install.colors,
    });
  });

  it("never shows its name beside the install's logo", () => {
    expect(own({ brand: { name: "Acme" } }).brand).toEqual({ name: "Acme", icon: install.brand.icon });
    expect(own({ brand: { icon: png } }).brand).toEqual({ ...install.brand, icon: server + png });
  });

  it.each([
    [{ brand: { logo: "https://elsewhere.example/a.png" } }, "own folder"],
    [{ brand: { logo: "/brand/theme/../logo/a.png" } }, "own folder"],
    [{ font: { family: "A", files: [{ src: "/v1/me.woff2" }] } }, "own folder"],
    [{ nope: 1 }, "unknown entry"],
  ])("is refused for %j", (more, reason) => {
    expect(() => own(more)).toThrow(reason);
  });
});
