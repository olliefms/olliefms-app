import { describe, expect, it } from "vitest";
import {
  boundsKey,
  endsOf,
  linesOf,
  type Route,
  routeNotes,
  startOf,
  trailsOf,
  wantsTrail,
} from "../src/map/route.js";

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
// By the road's side for the first half of the way, a few miles off it.
const trail = [
  { lat: 32.1, lng: -96 },
  { lat: 33.2, lng: -95 },
];
const trails = new Map([["b", trail]]);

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
    expect(linesOf(undefined, { trails })).toEqual([]);
  });

  it("starts a straight line at the truck, and shows where it was seen in place of one behind it", () => {
    const off = route(
      [
        leg({ kind: "straight", progress: "done", driven: line([-97, 32], [-96, 32]) }),
        leg({ stopId: "c", kind: "straight", progress: "current", ahead: line([-96, 32], [-90, 35]) }),
      ],
      { status: "off", provider: null },
    );
    const truck = { lat: 33.5, lng: -94 };
    expect(wantsTrail(off)).toBe(true);
    expect(linesOf(off, { trails, truck })).toEqual([
      {
        kind: "driven",
        straight: true,
        points: [
          { lat: 32, lng: -97 },
          { lat: 32.1, lng: -96 },
        ],
      },
      { kind: "driven", straight: false, points: trail },
      {
        kind: "driven",
        straight: true,
        points: [
          { lat: 33.2, lng: -95 },
          { lat: 32, lng: -96 },
        ],
      },
      { kind: "ahead", straight: true, points: [truck, { lat: 35, lng: -90 }] },
    ]);
    expect(linesOf(off).map(({ kind, straight }) => [kind, straight])).toEqual([
      ["driven", true],
      ["ahead", true],
    ]);
  });

  it("shows where the truck was seen only where the road doesn't tell", () => {
    expect(wantsTrail(route([split], { truck: near }))).toBe(false);
    expect(linesOf(route([split], { truck: near }), { trails })).toHaveLength(2);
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

  it("doesn't say a truck drove the road it left, and draws each leg once", () => {
    const whole = leg({ progress: "current", ahead: line([-96, 32], [-95, 33], [-90, 35]) });
    const done = leg({ fromStopId: "z", stopId: "a", progress: "done", driven: line([-97, 31], [-96, 32]) });
    const left = route([done, whole], { truck: { ...near, onRoute: false } });
    const truck = { lat: 33.21, lng: -95 };
    const lines = linesOf(left, { trails: new Map([...trails, ["a", trail]]), truck });
    expect(lines.map(({ kind, straight, points }) => [kind, straight, points[0], points.at(-1)])).toEqual([
      // The leg that is done keeps its road, with no trail beside it.
      ["driven", false, { lat: 31, lng: -97 }, { lat: 32, lng: -96 }],
      ["driven", true, { lat: 32, lng: -96 }, trail[0]],
      ["driven", false, trail[0], truck],
      // The road starts where it passes the truck, not back at the stop.
      ["ahead", false, { lat: 33, lng: -95 }, { lat: 35, lng: -90 }],
    ]);
    // Seen only once, all that is known is that it got there.
    expect(linesOf(left, { truck }).slice(1)).toMatchObject([
      { kind: "driven", straight: true, points: [{ lat: 32, lng: -96 }, truck] },
      { kind: "ahead" },
    ]);
  });

  it("keeps a straight leg the truck wasn't seen on, and drops what a closed trip never drove", () => {
    const old = route([
      leg({ stopId: "a", kind: "straight", progress: "done", driven: line([-99, 30], [-97, 32]) }),
      leg({ kind: "straight", progress: "done", driven: line([-96, 32.1], [-95, 33.2]) }),
    ]);
    expect(linesOf(old, { trails }).map(({ straight }) => straight)).toEqual([true, false]);
    expect(linesOf(route([split]), { over: true }).map(({ kind }) => kind)).toEqual(["driven"]);
  });

  it("gives each leg what was seen between leaving one stop and reaching the next", () => {
    const [t, stop] = [
      (hour: number) => `2026-12-22T${String(hour).padStart(2, "0")}:00:00Z`,
      (id: string, came: string | null, left: string | null, skipped = false) => ({
        id,
        skipped,
        actualArrival: came,
        actualDeparture: left,
      }),
    ];
    const seen = [1, 3, 5, 7, 9].map((hour) => ({ lat: hour, lng: 0, at: Date.parse(t(hour)) }));
    const stops = [
      stop("a", t(1), t(2)),
      stop("x", null, null, true),
      stop("b", t(6), t(8)),
      stop("c", null, null),
    ];
    const by = trailsOf([...stops, stop("d", null, null)], seen);
    expect([...by].map(([id, points]) => [id, points.map(({ lat }) => lat)])).toEqual([
      ["b", [3, 5]],
      ["c", [9]],
    ]);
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
    expect(says(route([split], { truck: far }), { now: now + 7_140_000 })).toEqual([
      "6.2 mi off route when last seen, 2h ago",
    ]);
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
