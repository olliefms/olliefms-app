import { readFileSync } from "node:fs";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { expect, it } from "vitest";

const style = JSON.parse(readFileSync("public/aerial.json", "utf8"));

it("is a style that MapLibre can draw", () => {
  expect(validateStyleMin(style)).toEqual([]);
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
