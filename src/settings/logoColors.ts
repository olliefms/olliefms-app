// The colors a logo is drawn in, read here so that the server needs nothing that opens pictures.

/** Björn Ottosson's OKLab, where a step looks as big in every hue. */
function lab(hex: string): [l: number, a: number, b: number] {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}
const lightness = (hex: string) => lab(hex)[0];
const strength = (hex: string) => Math.hypot(lab(hex)[1], lab(hex)[2]);
/** How different two colors look: 0 the same, 1 black and white. */
export function distance(a: string, b: string): number {
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/**
 * The colors in these pixels (RGBA, as a canvas gives them), the one that stands out most first: at most four.
 * Paper-white and what is see-through don't count. Black and greys come after any real color.
 */
export function logoColors(pixels: Uint8ClampedArray): string[] {
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
  let drawn = 0;
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    const [r = 0, g = 0, b = 0, a = 0] = pixels.subarray(i, i + 4);
    if (a < 200 || Math.min(r, g, b) > 236) continue;
    drawn += 1;
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    bin.n += 1;
    bin.r += r;
    bin.g += g;
    bin.b += b;
    bins.set(key, bin);
  }
  const hex = (v: number) => Math.round(v).toString(16).padStart(2, "0");
  // The commonest shade speaks for those near it, so a gradient or the soft edge of a letter is no color of its own.
  const found: { color: string; n: number }[] = [];
  for (const { n, r, g, b } of [...bins.values()].sort((x, y) => y.n - x.n)) {
    const color = `#${hex(r / n)}${hex(g / n)}${hex(b / n)}`;
    const near = found.find((one) => distance(one.color, color) < 0.14);
    if (near) near.n += n;
    else found.push({ color, n });
  }
  const weight = ({ color, n }: { color: string; n: number }) => (n / drawn) * (0.02 + strength(color));
  return found
    .filter(({ n }) => n / drawn >= 0.03)
    .sort((x, y) => weight(y) - weight(x))
    .slice(0, 4)
    .map(({ color }) => color);
}

export interface Pair {
  mainColor: string | null;
  menuColor: string | null;
}

/** What to start from: a logo's main color, and its next one for the menu if one differs enough. */
export function pairOf(colors: string[]): Pair | null {
  const [mainColor, ...rest] = colors;
  if (!mainColor) return null;
  // White words read best on a menu, so the darkest of the others.
  const menuColor = rest
    .filter((one) => distance(one, mainColor) > 0.18)
    .sort((x, y) => lightness(x) - lightness(y))[0];
  return { mainColor, menuColor: menuColor ?? null };
}

/** What a logo's file suggests. Null for one with nothing drawn in it. */
export async function readLogo(file: Blob): Promise<Pair | null> {
  const drawn = await createImageBitmap(file);
  const { width, height } = drawn;
  const pen = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
  if (!pen) return null;
  // At its own size: made smaller, its colors would run into each other.
  pen.drawImage(drawn, 0, 0);
  return pairOf(logoColors(pen.getImageData(0, 0, width, height).data));
}
