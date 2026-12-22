import { beforeEach, expect, it } from "vitest";
import { homeSection, keepSection, SECTIONS, sectionsFor } from "../src/sections.js";

const me = (...scopes: string[]) => ({ id: "u1", scopes, scopePrefix: "" });
const ids = (...scopes: string[]) => sectionsFor(me(...scopes)).map((s) => s.id);

beforeEach(() => localStorage.clear());

it("shows a section only to someone who may use it", () => {
  expect(ids()).toEqual([]);
  expect(ids("loads:read")).toEqual(["loads"]);
  expect(ids("positions:read", "trips:read")).toEqual(["trips", "map"]);
});

it("opens on the section last used, unless it is gone", () => {
  const both = me("trips:read", "loads:read");
  expect(homeSection(both)?.id).toBe("trips");
  keepSection(both, SECTIONS.find((s) => s.id === "loads") as (typeof SECTIONS)[number]);
  expect(homeSection(both)?.id).toBe("loads");
  expect(homeSection(me("trips:read"))?.id).toBe("trips");
  expect(homeSection(me())).toBeUndefined();
});
