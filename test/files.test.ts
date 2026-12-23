import { expect, test } from "vitest";
import { ending, named } from "../src/files/save.js";
import { sharpness, shownSize } from "../src/files/size.js";
import { lookOf } from "../src/ui/Glyph.js";

const LETTER = { width: 612, height: 792 };

test("a page fits across, no wider than is easy to read", () => {
  expect(shownSize(LETTER, 0, 360, 1)).toEqual({ width: 360, height: 466 });
  expect(shownSize(LETTER, 0, 2000, 1).width).toBe(900);
  expect(shownSize(LETTER, 0, 360, 2).width).toBe(720);
  expect(shownSize(LETTER, 90, 360, 1)).toEqual({ width: 360, height: 278 });
  // A narrow receipt isn't blown up to the size of a letter.
  expect(shownSize({ width: 200, height: 700 }, 0, 1200, 1)).toEqual({ width: 400, height: 1400 });
});

test("a page is drawn as sharp as the screen, within what phones can hold", () => {
  expect(sharpness({ width: 390, height: 505 }, 3)).toBe(3);
  const big = { width: 3600, height: 4659 };
  expect(big.width * big.height * sharpness(big, 3) ** 2).toBeLessThanOrEqual(16_000_001);
});

test("files are named by what they are, and pages apart", () => {
  expect(["application/pdf", "image/jpeg; q=1", "image/heic", "text/html", null].map(ending)).toEqual([
    "pdf",
    "jpg",
    "heic",
    "bin",
    "bin",
  ]);
  const get = () => Promise.reject(new Error());
  expect(named("POD", [get]).map(({ name }) => name)).toEqual(["POD"]);
  expect(named("POD", [get, get]).map(({ name }) => name)).toEqual(["POD 1", "POD 2"]);
});

test("the viewer's buttons have icons", () => {
  expect(["Zoom in", "Zoom out", "Rotate", "Close", "Download", "View PDF"].map(lookOf)).toEqual([
    "larger",
    "smaller",
    "turn",
    "close",
    "download",
    "eye",
  ]);
});
