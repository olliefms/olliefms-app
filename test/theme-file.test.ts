// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readTheme } from "../src/settings/themeFile.js";
import { folder, unzip } from "../src/settings/zip.js";
import { zipOf } from "./zip.js";

const zip = (files: Record<string, string | Uint8Array>) => unzip(new Blob([new Uint8Array(zipOf(files))]));
const made: string[] = [];
const read = async (files: Record<string, string | Uint8Array>) => {
  made.length = 0;
  return readTheme(await zip(files), "Acme Freight", async (file) => {
    made.push(`${file.name} ${file.type}`);
    return new Blob([`png of ${await file.text()}`]);
  });
};
const json = (more: object = {}) => JSON.stringify({ format: 1, name: "Acme", ...more });
const font = (size = 100) => {
  const bytes = new Uint8Array(size);
  bytes.set(new TextEncoder().encode("wOF2"));
  return bytes;
};

describe("a ZIP file", () => {
  it("gives back what was put in it", async () => {
    const files = await zip({ "a/b.txt": "hello ".repeat(500), "c.woff2": font() });
    expect(await (await files.get("a/b.txt")?.(5_000))?.text()).toBe("hello ".repeat(500));
    expect((await files.get("c.woff2")?.(100))?.size).toBe(100);
  });

  it("stops at the size asked for, whatever it would unpack to", async () => {
    const files = await zip({ "big.txt": "0".repeat(5_000_000), "c.woff2": font() });
    await expect(files.get("big.txt")?.(1_000_000)).rejects.toThrow("big.txt is too large");
    await expect(files.get("c.woff2")?.(99)).rejects.toThrow("c.woff2 is too large");
  });

  it("is read past a comment that looks like its end", async () => {
    const whole = zipOf({ "a.txt": "hello" });
    const comment = Buffer.concat([Buffer.from("PK\x05\x06"), Buffer.alloc(30)]);
    whole.writeUInt16LE(comment.length, whole.length - 2);
    const files = await unzip(new Blob([new Uint8Array(Buffer.concat([whole, comment]))]));
    expect([...files.keys()]).toEqual(["a.txt"]);
  });

  it("is refused when it is none, or cut off", async () => {
    await expect(unzip(new Blob(["nothing of the kind"]))).rejects.toThrow("can't be opened");
    await expect(unzip(new Blob([]))).rejects.toThrow("can't be opened");
    const whole = new Uint8Array(zipOf({ "a.txt": "hello" }));
    await expect(unzip(new Blob([whole.slice(20)]))).rejects.toThrow("can't be opened");
  });
});

describe("a theme that is uploaded", () => {
  it("has plain names, PNGs for its pictures, and its colors apart", async () => {
    const { theme, files, colors } = await read({
      "__MACOSX/acme/theme.json": "junk",
      "acme/theme.json": `\uFEFF${json({
        publisher: "Acme",
        brand: { name: "Acme Fleet", logo: "img/My logo.svg", icon: "img/My logo.svg", manifest: "/x" },
        colors: { light: { accent: "#7A1FA2", nav: "#112233", text: "unreadable" } },
        font: { family: "Acme Sans", files: [{ src: "a.woff2", weight: 700 }] },
        navigation: "top",
      })}`,
      "acme/img/My logo.svg": "<svg/>",
      "acme/a.woff2": font(),
    });
    expect(theme).toEqual({
      format: 1,
      name: "Acme",
      publisher: "Acme",
      brand: { name: "Acme Fleet", logo: "logo.png", icon: "logo.png" },
      font: { family: "Acme Sans", files: [{ src: "font-1.woff2", weight: "700", style: "normal" }] },
      navigation: "top",
    });
    expect([...files.keys()]).toEqual(["logo.png", "font-1.woff2"]);
    expect(made).toEqual(["img/My logo.svg image/svg+xml"]);
    expect(colors).toEqual({ mainColor: "#7a1fa2", menuColor: "#112233" });
  });

  it("says nothing of what theme.json leaves out", async () => {
    const { theme, colors } = await read({ "theme.json": json() });
    expect(theme).toEqual({ format: 1, name: "Acme" });
    expect(colors).toBeNull();
  });

  it("gets the company's name for a logo that comes without one", async () => {
    const { theme } = await read({ "theme.json": json({ brand: { logo: "a.png" } }), "a.png": "x" });
    expect(theme.brand).toEqual({ name: "Acme Freight", logo: "logo.png" });
    // Not a PNG, whatever it is called: it is drawn anew.
    expect(made).toEqual(["a.png image/webp"]);
  });

  it("finds a name with an accent, however it was packed", async () => {
    const { files } = await read({
      "theme.json": json({ brand: { icon: "log\u00f3.png" } }),
      "logo\u0301.png": "\u0089PNG",
    });
    expect([...files.keys()]).toEqual(["icon.png"]);
    expect(made[0]).toContain("log\u00f3.png");
  });

  it.each<[string, Record<string, string | Uint8Array>, string]>([
    ["no theme.json", { "a.txt": "" }, "no theme.json"],
    ["two themes", { "a/theme.json": json(), "b/theme.json": json() }, "more than one"],
    ["bad JSON", { "theme.json": "{" }, "not valid JSON"],
    ["a list", { "theme.json": "[]" }, "one object"],
    ["something unknown", { "theme.json": json({ script: "x" }) }, 'unknown entry, "script"'],
    ["a missing file", { "theme.json": json({ brand: { logo: "logo.png" } }) }, "logo.png is not in it"],
    [
      "a file outside its folder",
      { "a/theme.json": json({ brand: { logo: "../logo.png" } }), "logo.png": "x" },
      "own folder",
    ],
    [
      "a font of another kind",
      { "theme.json": json({ font: { family: "A", files: [{ src: "a.woff2" }] } }), "a.woff2": "OTTO" },
      "not a WOFF2 font",
    ],
    [
      "a font that is too large",
      {
        "theme.json": json({ font: { family: "A", files: [{ src: "a.woff2" }] } }),
        "a.woff2": font(512 * 1024 + 1),
      },
      "larger than 512 KB",
    ],
  ])("is refused with %s", async (_, files, reason) => {
    await expect(read(files)).rejects.toThrow(reason);
  });

  it("can be a folder that was chosen", async () => {
    const file = Object.assign(new File([json()], "theme.json"), { webkitRelativePath: "acme/theme.json" });
    expect((await readTheme(folder([file]), null)).theme.name).toBe("Acme");
  });
});
