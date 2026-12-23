import { beforeEach, expect, it } from "vitest";
import { homeSection, keepSection, SECTIONS, sectionsFor } from "../src/sections.js";

const me = (...scopes: string[]) => ({ scopes, scopePrefix: "" });
const ids = (...scopes: string[]) => sectionsFor(me(...scopes)).map((s) => s.id);

beforeEach(() => localStorage.clear());

it("shows a section only to someone who may use it", () => {
  expect(ids()).toEqual([]);
  expect(ids("loads:read")).toEqual(["loads"]);
  expect(ids("positions:read", "trips:read")).toEqual(["trips", "map"]);
});

it("has no Loads for somebody shown only their own, who finds them on their trips", () => {
  expect(ids("trips:read:self", "loads:read:self")).toEqual(["trips"]);
  expect(ids("trips:read:self", "loads:read:self", "loads:read")).toEqual(["trips", "loads"]);
});

it("has a driver's own records only for somebody who drives", () => {
  const read = me("me:read");
  expect(sectionsFor({ ...read, driverProfileId: null })).toEqual([]);
  expect(sectionsFor({ ...read, driverProfileId: "d1" }).map(({ id }) => id)).toEqual(["me"]);
});

it("opens on the section last used, unless it is gone", () => {
  const both = me("trips:read", "loads:read");
  expect(homeSection(both)?.id).toBe("trips");
  keepSection(SECTIONS.find((s) => s.id === "loads") as (typeof SECTIONS)[number]);
  expect(homeSection(both)?.id).toBe("loads");
  expect(homeSection(me("trips:read"))?.id).toBe("trips");
  expect(homeSection(me())).toBeUndefined();
});
