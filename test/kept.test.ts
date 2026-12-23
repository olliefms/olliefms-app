import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { bringBack, keepable, merged } from "../src/kept.js";
import { DAY } from "../src/time.js";

const NOW = Date.parse("2026-12-22T12:00:00Z");

it("keeps what was read before beside what was read since, the newer of each, and nothing old", () => {
  const rows = merged(
    [
      [["trips", "open"], "before", NOW - 3000],
      [["trips", "one", "a"], "before", NOW - 1000],
      [["trips", "one", "b"], "old", NOW - 4 * DAY],
    ],
    [
      [["attention", "counts"], "now", NOW],
      [["trips", "one", "a"], "older", NOW - 2000],
      [["trips", "open"], "now", NOW],
    ],
    NOW,
  );
  expect(new Map(rows.map(([key, data]) => [key.join("/"), data]))).toEqual(
    new Map([
      ["trips/open", "now"],
      ["attention/counts", "now"],
      ["trips/one/a", "before"],
    ]),
  );
});

it("keeps no more than a few hundred", () => {
  const many = Array.from({ length: 400 }, (_, i): [string[], number, number] => [
    ["trips", "one", `${i}`],
    i,
    NOW - i,
  ]);
  const rows = merged(many, [], NOW);
  expect(rows).toHaveLength(300);
  expect(rows[0]?.[1]).toBe(0);
});

it("doesn't throw the trips away while another page is open", () => {
  const queries = new QueryClient();
  bringBack(queries, [[["trips", "one", "a"], "x", NOW]]);
  expect(queries.getQueryCache().find({ queryKey: ["trips", "one", "a"] })?.gcTime).toBeGreaterThan(DAY);
  queries.clear();
});

it("keeps tips without who wrote or reported them", () => {
  const tip = { id: "t1", text: "Ring first" };
  const told = { ...tip, driverId: "d1", createdBy: "p1", votes: [{ note: "Wrong", driverId: "d2" }] };
  expect(keepable(["tips", "trip", "a"], [{ stopIds: ["s1"], tips: [told] }])).toEqual([
    { stopIds: ["s1"], tips: [tip] },
  ]);
  expect(keepable(["trips", "open"], "as it is")).toBe("as it is");
});
