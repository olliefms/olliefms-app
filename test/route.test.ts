import { describe, expect, it } from "vitest";
import { boundsKey, endsOf, linesOf, type Route, routeNotes, startOf, wantsTrail } from "../src/map/route.js";

type Leg = Route["legs"][number];
const line = (...coordinates: number[][]) => ({ type: "LineString" as const, coordinates });
const leg = (over: Partial<Leg>): Leg =>
  ({
    fromStopId: "a",
    stopId: "b",
    loaded: true,
    kind: "road",
    progress: "ahead",
    miles: 100,
    hazmat: "none",
    issue: null,
    driven: null,
    ahead: null,
    ...over,
  }) as Leg;
const route = (legs: Leg[], over: Partial<Route> = {}): Route =>
  ({ provider: "osrm", status: "ready", attribution: null, truck: null, legs, ...over }) as Route;
const near = {
  recordedAt: "2026-12-22T12:00:00Z",
  onRoute: true,
  milesFromRoute: 0.1,
  milesToNextStop: 131.6,
};

const split = leg({
  progress: "current",
  driven: line([-96, 32], [-95, 33]),
  ahead: line([-95, 33], [-90, 35]),
});
const trail = [
  { lat: 1, lng: 2 },
  { lat: 3, lng: 4 },
];

describe("a route on the map", () => {
  it("is driven up to the truck, and ahead from there", () => {
    expect(linesOf(route([split]))).toEqual([
      {
        kind: "driven",
        straight: false,
        points: [
          { lat: 32, lng: -96 },
          { lat: 33, lng: -95 },
        ],
      },
      {
        kind: "ahead",
        straight: false,
        points: [
          { lat: 33, lng: -95 },
          { lat: 35, lng: -90 },
        ],
      },
    ]);
  });

  it("draws nothing for a leg without a line, or before it is read", () => {
    expect(linesOf(route([leg({ kind: null, issue: "no_coordinates" })]))).toEqual([]);
    expect(linesOf(undefined, { trail })).toEqual([]);
  });

  it("starts a straight line at the truck, and shows where it was seen in place of one behind it", () => {
    const off = route(
      [
        leg({ kind: "straight", progress: "done", driven: line([-97, 32], [-96, 32]) }),
        leg({ kind: "straight", progress: "current", ahead: line([-96, 32], [-90, 35]) }),
      ],
      { status: "off", provider: null },
    );
    const truck = { lat: 33.5, lng: -94 };
    expect(wantsTrail(off)).toBe(true);
    expect(linesOf(off, { trail, truck, covered: new Set(["b"]) })).toEqual([
      { kind: "driven", straight: false, points: trail },
      { kind: "ahead", straight: true, points: [truck, { lat: 35, lng: -90 }] },
    ]);
    expect(linesOf(off).map(({ kind, straight }) => [kind, straight])).toEqual([
      ["driven", true],
      ["ahead", true],
    ]);
  });

  it("shows where the truck was seen only where the road doesn't tell", () => {
    expect(wantsTrail(route([split], { truck: near }))).toBe(false);
    expect(linesOf(route([split], { truck: near }), { trail })).toHaveLength(2);
    expect(wantsTrail(route([split], { truck: { ...near, onRoute: false } }))).toBe(true);
    const start = leg({ fromStopId: null, kind: null, progress: "done", issue: "no_previous_trip" });
    expect(wantsTrail(route([start, split], { truck: near }))).toBe(false);
  });

  it("knows where stops are from the ends of the lines", () => {
    expect([...endsOf(route([split]))]).toEqual([
      ["a", { lat: 32, lng: -96 }],
      ["b", { lat: 35, lng: -90 }],
    ]);
  });

  it("runs from the truck to the stop where the leg has no line of its own", () => {
    const truck = { lat: 33.5, lng: -94 };
    const stop = { lat: 35, lng: -90 };
    const unknown = route([
      leg({ fromStopId: null, kind: null, progress: "current", issue: "no_previous_trip" }),
    ]);
    expect(linesOf(unknown, { truck, stops: new Map([["b", stop]]) })).toEqual([
      { kind: "ahead", straight: true, points: [truck, stop] },
    ]);
    expect(linesOf(unknown, { truck })).toEqual([]);
  });

  it("doesn't say a truck drove the road it left", () => {
    const left = route([split], { truck: { ...near, onRoute: false } });
    expect(linesOf(left, { trail }).map(({ kind, points }) => [kind, points[0]])).toEqual([
      ["driven", trail[0]],
      ["ahead", { lat: 33, lng: -95 }],
    ]);
  });

  it("keeps a straight leg the trail doesn't go back to, and drops what a closed trip never drove", () => {
    const old = route([
      leg({ stopId: "a", kind: "straight", progress: "done", driven: line([-99, 30], [-97, 32]) }),
      leg({ kind: "straight", progress: "done", driven: line([-97, 32], [-96, 32]) }),
    ]);
    expect(linesOf(old, { trail, covered: new Set(["b"]) }).map(({ straight }) => straight)).toEqual([
      false,
      true,
    ]);
    expect(linesOf(route([split]), { over: true }).map(({ kind }) => kind)).toEqual(["driven"]);
  });

  it("moves a map for a longer road, and not for each mile", () => {
    const a = { lat: 32, lng: -96 };
    const b = { lat: 35, lng: -90 };
    expect(boundsKey([a, { lat: 33, lng: -95 }, b])).toBe(boundsKey([a, { lat: 34, lng: -92 }, b]));
    expect(boundsKey([a, b, { lat: 31, lng: -95 }])).not.toBe(boundsKey([a, b]));
    expect(boundsKey([])).toBe("");
  });

  it("says what the lines can't", () => {
    const now = Date.parse(near.recordedAt) + 60_000;
    const says = (one: Route, more = {}) => routeNotes(one, linesOf(one), { now, ...more });
    expect(says(route([split], { truck: near }), { next: "Memphis" })).toEqual(["132 mi to Memphis"]);
    expect(says(route([split], { truck: near }), { next: "Memphis", now: now + 3_600_000 })).toEqual([]);
    const far = { ...near, onRoute: false, milesFromRoute: 6.2, milesToNextStop: null };
    expect(says(route([split], { truck: far }), { next: "Memphis" })).toEqual(["6.2 mi off route"]);
    const unchecked = leg({ hazmat: "not_checked" });
    expect(says(route([unchecked]))).toEqual(["Route not checked for hazmat"]);
    expect(says(route([{ ...unchecked, progress: "done" }]))).toEqual([]);
    expect(says(route([unchecked]), { over: true })).toEqual([]);
    const dashed = leg({ kind: "straight", ahead: line([-96, 32], [-90, 35]) });
    expect(says(route([dashed], { status: "pending" }))).toEqual(["Finding the route…"]);
    expect(says(route([dashed], { status: "off" }))).toEqual(["Dashed: straight line, not the road"]);
  });
});

it("starts where the trip before ended only when the first leg comes from there", () => {
  const way = line([-96, 32], [-95, 33]);
  expect(startOf(route([leg({ fromStopId: null, ahead: way })]))).toEqual({ lat: 32, lng: -96 });
  expect(startOf(route([leg({ fromStopId: null, driven: line([-97, 31], [-96, 32]), ahead: way })]))).toEqual(
    {
      lat: 31,
      lng: -97,
    },
  );
  expect(startOf(route([leg({ fromStopId: null })]))).toBeUndefined();
  expect(startOf(route([leg({ ahead: way })]))).toBeUndefined();
  expect(startOf(undefined)).toBeUndefined();
});
