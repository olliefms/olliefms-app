import { over, parseTheme, type Theme } from "../theme/theme.js";
import { smaller } from "./logo.js";
import type { Pair } from "./logoColors.js";
import type { Files } from "./zip.js";

// A theme folder made for an install (docs/themes.md), as the server takes a company's own: without its colors and
// manifest, its pictures as PNGs, and its files by plain names.

const KB = 1024;
/** What the server takes of a file, and of all of them together. */
const FILE = 512 * KB;
const TOTAL = 2 * KB * KB;
const FONTS = 4;
/** What is opened of one that is made smaller here. */
const SOURCE = 20 * KB * KB;
/** An address that none of its files can leave, and that nothing is asked of. */
const HERE = "https://theme.invalid/theme/";
/** How wide or high a drawing is made: four times what the menu shows. */
const DRAWN = 720;

/** The theme as the server takes it. */
export interface ThemeBody {
  format: 1;
  name: string;
  publisher?: string;
  version?: string;
  brand?: { name?: string; logo?: string; logoDark?: string; icon?: string };
  font?: { family: string; files: { src: string; weight: string; style: "normal" | "italic" }[] };
  radius?: number;
  density?: Theme["density"];
  navigation?: Theme["navigation"];
}
export interface ThemeFile {
  theme: ThemeBody;
  files: Map<string, Blob>;
  /** Its main button's and its menu's color, which a company sets apart from its theme. */
  colors: Pair | null;
}

/** A name as it is on disk. One with a % of its own is in no address, and is looked for as it stands. */
function plain(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

type Raw = Record<string, unknown>;
const isObject = (value: unknown): value is Raw =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Where theme.json is: at the top, or in the one folder that was packed. */
function findTheme(files: Files): string {
  const found = [...files.keys()]
    // What a Mac adds to a ZIP file.
    .filter((path) => /(^|\/)theme\.json$/.test(path) && !/(^|\/)(__MACOSX|\.[^/]*)\//.test(path))
    .map((path) => ({ path, depth: path.split("/").length }))
    .sort((a, b) => a.depth - b.depth);
  const [first, second] = found;
  if (!first) throw new Error("There is no theme.json in it.");
  if (second?.depth === first.depth) throw new Error("There is more than one theme in it.");
  return first.path;
}

function colorsOf(colors: unknown): Pair | null {
  const of = (mode: string) => (isObject(colors) && isObject(colors[mode]) ? (colors[mode] as Raw) : {});
  const { accent, nav } = { ...of("dark"), ...of("light") };
  const color = (value: unknown) =>
    typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
  const mainColor = color(accent);
  return mainColor ? { mainColor, menuColor: color(nav) } : null;
}

/**
 * Reads and checks a theme. Throws one Error that says everything wrong with its theme.json. A logo that comes
 * without a name for the app gets the company's, which screen readers and the browser's tab say.
 */
export async function readTheme(
  files: Files,
  company: string | null,
  toPng: (file: File) => Promise<Blob> = png,
): Promise<ThemeFile> {
  const path = findTheme(files);
  const folder = path.slice(0, -"theme.json".length);
  const text = await (await files.get(path)?.(256 * KB))?.text();
  let raw: unknown;
  try {
    raw = JSON.parse((text ?? "").replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("theme.json is not valid JSON.");
  }
  if (!isObject(raw)) throw new Error("theme.json must hold one object.");
  // Not used, so nothing in them is a reason to refuse it.
  const { colors, ...rest } = raw;
  if (isObject(rest.brand)) {
    const { manifest, ...brand } = rest.brand;
    rest.brand = brand;
  }
  const checked = parseTheme(rest, `${HERE}theme.json`);
  if ((checked.font?.files.length ?? 0) > FONTS) throw new Error(`Use at most ${FONTS} font files.`);

  const taken = new Map<string, { name: string; file: Blob }>();
  const take = async (src: string, name: string, make: (file: Blob, called: string) => Promise<Blob>) => {
    const had = taken.get(src);
    if (had) return had.name;
    const called = plain(src.slice(HERE.length));
    // A Mac can spell an accent as a sign of its own.
    const open = files.get((folder + called).normalize());
    if (!open) throw new Error(`${called} is not in it.`);
    taken.set(src, { name, file: await make(await open(SOURCE), called) });
    return name;
  };
  const picture = (src: string, name: string) =>
    take(src, name, async (file, called) => {
      // By what it is, whatever it is called. All but a drawing and a PNG are drawn anew, as a WebP always is.
      const isPng = (await file.slice(1, 4).text()) === "PNG";
      const type = /\.svg$/.test(called) ? "image/svg+xml" : isPng ? "image/png" : "image/webp";
      return toPng(new File([file], called, { type })).catch(() => {
        throw new Error(`${called} can't be used. Try it as a PNG.`);
      });
    });
  const font = (src: string, name: string) =>
    take(src, name, async (file, called) => {
      if ((await file.slice(0, 4).text()) !== "wOF2") throw new Error(`${called} is not a WOFF2 font.`);
      if (file.size > FILE)
        throw new Error(`${called} is larger than 512 KB. Leave out alphabets that you don't use.`);
      return file;
    });

  const { logo, logoDark, icon } = checked.brand;
  const brand: ThemeBody["brand"] = {};
  if (isObject(rest.brand) && rest.brand.name !== undefined) brand.name = checked.brand.name;
  if ((logo || logoDark) && !brand.name && company?.trim()) brand.name = company.trim().slice(0, 40).trim();
  if (logo) brand.logo = await picture(logo, "logo.png");
  if (logoDark) brand.logoDark = await picture(logoDark, "logo-dark.png");
  if (icon) brand.icon = await picture(icon, "icon.png");
  const theme: ThemeBody = {
    format: 1,
    name: checked.name,
    ...(checked.publisher && { publisher: checked.publisher }),
    ...(checked.version && { version: checked.version }),
    ...(Object.keys(brand).length && { brand }),
    ...(rest.radius !== undefined && { radius: checked.radius }),
    ...(rest.density !== undefined && { density: checked.density }),
    ...(rest.navigation !== undefined && { navigation: checked.navigation }),
  };
  if (checked.font) {
    theme.font = { family: checked.font.family, files: [] };
    for (const [i, { src, weight, style }] of checked.font.files.entries())
      theme.font.files.push({
        src: await font(src, `font-${i + 1}.woff2`),
        weight,
        style: style === "italic" ? "italic" : "normal",
      });
  }
  const made = new Map([...taken.values()].map(({ name, file }) => [name, file]));
  if ([...made.values()].reduce((sum, { size }) => sum + size, 0) > TOTAL)
    throw new Error("Its files are larger than 2 MB together.");
  return { theme, files: made, colors: colorsOf(colors) };
}

/** A drawing as a PNG, and a picture as `smaller` gives it. The server takes no SVG, which can hold a script. */
async function png(file: File): Promise<Blob> {
  if (file.type !== "image/svg+xml") return smaller(file);
  const src = URL.createObjectURL(await sized(file));
  try {
    // As an image, nothing in it runs or is asked of anybody.
    const drawing = new Image();
    drawing.src = src;
    await drawing.decode();
    const { naturalWidth: width, naturalHeight: height } = drawing;
    if (!width || !height) throw new Error("no size");
    const by = DRAWN / Math.max(width, height);
    const canvas = Object.assign(document.createElement("canvas"), {
      width: Math.max(1, Math.round(width * by)),
      height: Math.max(1, Math.round(height * by)),
    });
    canvas.getContext("2d")?.drawImage(drawing, 0, 0, canvas.width, canvas.height);
    const made = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    if (!made) throw new Error("no picture");
    return made.size > FILE ? smaller(new File([made], file.name, { type: "image/png" })) : made;
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** A drawing with only a view box is of no size in some browsers, and square in others. */
async function sized(file: File): Promise<Blob> {
  const drawing = new DOMParser().parseFromString(await file.text(), "image/svg+xml");
  const root = drawing.documentElement;
  const [, , width = 0, height = 0] = (root.getAttribute("viewBox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!(width > 0 && height > 0)) return file;
  const by = DRAWN / Math.max(width, height);
  root.setAttribute("width", String(width * by));
  root.setAttribute("height", String(height * by));
  return new Blob([new XMLSerializer().serializeToString(drawing)], { type: file.type });
}

export const dataUrl = (file: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => failed(new Error("This file can't be opened."));
    reader.readAsDataURL(file);
  });

/** Its files as the server takes them. */
export async function inBase64(files: Map<string, Blob>): Promise<Record<string, string>> {
  const sent: Record<string, string> = {};
  for (const [name, file] of files) sent[name] = (await dataUrl(file)).split(",")[1] ?? "";
  return sent;
}

/** The theme as the app would have it on, with its pictures in it. */
export async function lookOf(install: Theme, { theme, files }: ThemeFile): Promise<Theme> {
  const look = over(install, theme, `${HERE}theme.json`);
  const brand = { ...look.brand };
  for (const key of ["logo", "logoDark", "icon"] as const) {
    const file = brand[key]?.startsWith(HERE) && files.get(brand[key].slice(HERE.length));
    if (file) brand[key] = await dataUrl(file);
  }
  return { ...look, brand };
}

/** What the preview calls a theme's font, which the page itself may have by its own name. */
export const PREVIEW_FONT = "OllieFMS preview";
/** Its font for the preview, from its bytes: the page may load fonts from nowhere but its own hosts. */
export async function facesOf({ theme, files }: ThemeFile): Promise<FontFace[]> {
  const faces: FontFace[] = [];
  for (const { src, weight, style } of theme.font?.files ?? []) {
    const file = files.get(src);
    if (!file) continue;
    const face = new FontFace(PREVIEW_FONT, await file.arrayBuffer(), { weight, style });
    await face.load().catch(() => {
      throw new Error("Its font can't be opened.");
    });
    faces.push(face);
  }
  return faces;
}
