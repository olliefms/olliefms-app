import { readFileSync } from "node:fs";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { expect, it } from "vitest";
import { closest } from "../src/map/photos.js";

const style = JSON.parse(readFileSync("public/aerial.json", "utf8"));

it("is a style that MapLibre can draw", () => {
  expect(validateStyleMin(style)).toEqual([]);
});

it("asks for each photo the way its service names it", () => {
  expect(style.sources.far.tiles[0]).toMatch(/\/tile\/\{z}\/\{y}\/\{x}$/);
  const near = new URL(style.sources.near.tiles[0]);
  expect(near.pathname).toMatch(/\/ImageServer\/exportImage$/);
  expect(Object.fromEntries(near.searchParams)).toEqual({
    bbox: "{bbox-epsg-3857}",
    bboxSR: "3857",
    imageSR: "3857",
    size: "512,512",
    format: "jpgpng",
    f: "image",
  });
});

it("reads only from hosts the Caddyfile lets the browser reach", () => {
  const allowed = /OLLIEFMS_MAP_HOSTS:([^}]*)}/.exec(readFileSync("Caddyfile", "utf8"))?.[1]?.split(" ");
  const read = [
    ...JSON.stringify([
      style.sources.far.tiles,
      style.sources.near.tiles,
      style.sources.openmaptiles,
      style.glyphs,
    ]).matchAll(/"(https:\/\/[^/"]+)/g),
  ].map((m) => m[1]);
  expect(read.length).toBeGreaterThan(3);
  expect(read.filter((host) => !allowed?.includes(host ?? ""))).toEqual([]);
});

it("is looked at no closer than its sharpest photos", () => {
  expect(closest(style)).toBe(18);
  const only = (source: object) => closest({ ...style, sources: { source } });
  expect(only(style.sources.far)).toBe(15);
  expect(only({ type: "raster", tiles: [], maxzoom: 19 })).toBe(19);
  expect(only(style.sources.openmaptiles)).toBeNull();
});
