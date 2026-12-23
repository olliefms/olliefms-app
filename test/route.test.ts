import { describe, expect, it } from "vitest";
import type { Point } from "../src/map/provider.js";
import {
  boundsKey,
  creditOf,
  endsOf,
  laterLines,
  linesOf,
  milesLeft,
  placesOf,
  type Route,
  routeNotes,
  startOf,
  trailsOf,
  wantsTrail,
} from "../src/map/route.js";
import { toward } from "../src/map/Toward.js";
import type { Trip } from "../src/trips/model.js";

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
  minutesToNextStop: null,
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
const HOUR = 3_600_000;
const [first, second] = trail as [Point, Point];
const trails = new Map([
  [
    "b",
    {
      since: 0,
      until: 3 * HOUR,
      points: [
        { ...first, at: HOUR },
        { ...second, at: HOUR + 600_000 },
      ],
    },
  ],
]);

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
      // Nobody can say how it came from there, only that it did.
      { kind: "driven", straight: true, points: [{ lat: 32, lng: -96 }, truck] },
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
    const truck = { lat: 33, lng: -95, at: HOUR + 700_000 };
    const lines = linesOf(left, {
      trails: new Map([...trails, ["a", { since: 0, until: HOUR, points: trail }]]),
      truck,
    });
    expect(lines.map(({ kind, straight, points }) => [kind, straight, points[0], points.at(-1)])).toEqual([
      // The leg that is done keeps its road, with no trail beside it.
      ["driven", false, { lat: 31, lng: -97 }, { lat: 32, lng: -96 }],
      ["driven", true, { lat: 32, lng: -96 }, trail[0]],
      ["driven", false, trail[0], { lat: 33, lng: -95 }],
      // The road starts where it passes the truck, not back at the stop.
      ["ahead", false, { lat: 33, lng: -95 }, { lat: 35, lng: -90 }],
    ]);
    // Seen only once, all that is known is that it got there.
    expect(linesOf(left, { truck }).slice(1)).toMatchObject([
      {
        kind: "driven",
        straight: true,
        points: [
          { lat: 32, lng: -96 },
          { lat: 33, lng: -95 },
        ],
      },
      { kind: "ahead" },
    ]);
  });

  it("keeps the driven road of a truck close to it, until it is known where else it was", () => {
    const near2 = route([split], { truck: { ...near, onRoute: false, milesFromRoute: 1.2 } });
    const truck = { lat: 33.01, lng: -95.01, at: HOUR + 700_000 };
    for (const around of [{}, { truck }])
      expect(linesOf(near2, around).map(({ kind, straight, points }) => [kind, straight, points[0]])).toEqual(
        [
          ["driven", false, { lat: 32, lng: -96 }],
          ["ahead", false, { lat: 33, lng: -95 }],
        ],
      );
    expect(linesOf(near2, { truck, trails }).filter(({ kind }) => kind === "driven")).toHaveLength(2);
  });

  it("doesn't take the truck back to where it was before it left on this leg", () => {
    const off = route([leg({ kind: "straight", progress: "current", ahead: line([-96, 32], [-90, 35]) })], {
      status: "off",
      provider: null,
    });
    const left = new Map([["b", { since: 2 * HOUR, until: undefined, points: [] }]]);
    const at = (hour: number) => ({ lat: 33, lng: -94, at: hour * HOUR });
    expect(linesOf(off, { truck: at(1), trails: left })).toEqual([
      {
        kind: "ahead",
        straight: true,
        points: [
          { lat: 32, lng: -96 },
          { lat: 35, lng: -90 },
        ],
      },
    ]);
    expect(linesOf(off, { truck: at(3), trails: left }).map(({ kind }) => kind)).toEqual(["driven", "ahead"]);
  });

  it("dashes the hours nobody saw the truck", () => {
    const left = route([leg({ progress: "current", ahead: line([-96, 32], [-90, 35]) })], {
      truck: { ...near, onRoute: false },
    });
    const at = (hour: number, lng: number) => ({ lat: 32, lng, at: hour * HOUR });
    const points = [at(0.1, -95.9), at(0.2, -95.8), at(4, -92), at(4.1, -91.9)];
    const lines = linesOf(left, { trails: new Map([["b", { since: 0, until: undefined, points }]]) });
    expect(lines.filter(({ kind }) => kind === "driven").map(({ straight }) => straight)).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("moves a cut made minutes ago to where the truck is by now", () => {
    const way = route([split], { truck: near });
    const truck = { lat: 33.04, lng: -94.9, at: HOUR + 700_000 };
    const [driven, ahead] = linesOf(way, { truck });
    expect(ahead?.points).toHaveLength(2);
    expect(ahead?.points[0]?.lng).toBeCloseTo(-94.9, 1);
    expect(driven?.points.at(-1)).toEqual(ahead?.points[0]);
    // What is planned after it is a kind of line of its own.
    expect(laterLines([undefined, route([leg({ ahead: line([-96, 32], [-90, 35]) })])])).toMatchObject([
      { kind: "later", straight: false },
    ]);
    // A long time without an answer is a long way.
    const straight = route([leg({ ...split, ahead: line([-95, 33], [-94, 33], [-93, 33], [-92, 33]) })], {
      truck: near,
    });
    const at = Date.parse(near.recordedAt) + 3 * HOUR;
    const [, rest] = linesOf(straight, { truck: { lat: 33, lng: -92.5, at } });
    expect(rest?.points[0]?.lng).toBeCloseTo(-92.5, 1);
    // The route may not have the truck yet, just after it left.
    const whole = route([leg({ progress: "current", ahead: line([-96, 32], [-90, 32]) })]);
    expect(linesOf(whole, { truck: { lat: 32, lng: -95 } }).map(({ kind }) => kind)).toEqual([
      "driven",
      "ahead",
    ]);
    expect(linesOf(whole, { truck: { lat: 34, lng: -95 } }).map(({ kind }) => kind)).toEqual(["ahead"]);
  });

  it("names a place once where one trip ends and the next begins, and both of two in a city", () => {
    const dock = { name: "Memphis", lat: 35.049, lng: -90.05 };
    const other = { ...dock, lat: 35.12 };
    expect(placesOf([dock, { ...dock, lat: 35.051 }, other])).toEqual([dock, other]);
  });

  it("credits everybody whose lines are drawn, once", () => {
    const by = (attribution: string | null) => route([], { attribution });
    expect(creditOf([by(null), undefined, by("A | OSM"), by("B | OSM")])).toBe("A | OSM | B");
  });

  it("says how far the next stop is only of that stop, and only while it is known", () => {
    const now = Date.parse(near.recordedAt) + 60_000;
    const stop = {
      id: "b",
      name: "Dock",
      timezone: "America/Chicago",
      eta: "2026-12-22T15:00:00Z",
      actualArrival: null,
      actualDeparture: null,
      skipped: false,
      facility: { city: "Memphis" },
    };
    const trip = (over = {}, status = "in_transit") =>
      ({ status, stops: [{ ...stop, ...over }] }) as unknown as Trip;
    const way = route([split], { truck: near });
    expect(toward(trip(), way, undefined, now)).toMatchObject({ title: "Memphis · 132 mi", late: false });
    expect(toward(trip({ id: "c" }), way, undefined, now)?.title).toBe("Memphis");
    // The stops list says the same number, and none for another stop or an old position.
    expect(milesLeft(way, trip().stops?.[0]?.id ?? "", now).miles).toBeCloseTo(132, 0);
    expect(milesLeft(way, "c", now).miles).toBeUndefined();
    expect(milesLeft(way, trip().stops?.[0]?.id ?? "", now + HOUR).miles).toBeNull();
    expect(toward(trip(), way, undefined, now + HOUR)?.title).toMatch(
      /^Memphis · distance unknown, last seen 1h/,
    );
    expect(toward(trip(), way, undefined, now + 4 * HOUR)).toMatchObject({
      says: expect.stringMatching(/^ETA .*, passed$/),
      late: true,
    });
    expect(toward(trip({ eta: null }), way, undefined, now)?.says).toBe("No arrival estimate");
    expect(toward(trip({ actualArrival: "x" }), way, undefined, now)?.title).toBe("At Memphis");
    expect(toward(trip({ eta: null }, "assigned"), way, undefined, now)).toBeUndefined();
    expect(toward(trip({}, "assigned"), way, undefined, now)?.title).toBe("Memphis");
    expect(toward(trip({}, "delivered"), undefined, undefined, now)).toBeUndefined();
  });

  it("starts the road ahead beside the truck, between two far points of it", () => {
    const left = route([leg({ progress: "current", ahead: line([-96, 32], [-90, 32]) })], {
      truck: { ...near, onRoute: false },
    });
    const ahead = linesOf(left, { truck: { lat: 32.2, lng: -93 } }).find(({ kind }) => kind === "ahead");
    expect(ahead?.points[0]?.lng).toBeCloseTo(-93);
    expect(ahead?.points).toHaveLength(2);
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
    const lats = (sent?: string) =>
      [...trailsOf([...stops, stop("d", null, null)], seen, sent)].map(([id, { points }]) => [
        id,
        points.map(({ lat }) => lat),
      ]);
    // On the way to the first stop from when it was sent out.
    expect(lats(t(0))[0]).toEqual(["a", [1]]);
    expect(lats()).toEqual([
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
    // Up close a mile is much of the map.
    expect(boundsKey([{ lat: 32.01, lng: -96 }])).not.toBe(boundsKey([{ lat: 32.03, lng: -96 }]));
    expect(boundsKey([{ lat: 32.01, lng: -96 }, b])).toBe(boundsKey([{ lat: 32.03, lng: -96 }, b]));
  });

  it("says what the lines can't", () => {
    const now = Date.parse(near.recordedAt) + 60_000;
    const says = (one: Route, more = {}) => routeNotes(one, linesOf(one), { now, ...more });
    expect(says(route([split], { truck: near }))).toEqual([]);
    const far = {
      ...near,
      onRoute: false,
      milesFromRoute: 6.2,
      milesToNextStop: null,
      minutesToNextStop: null,
    };
    expect(says(route([split], { truck: far }))).toEqual(["6.2 mi off route"]);
    expect(says(route([split], { truck: far }), { now: now + 7_140_000 })).toEqual([
      "6.2 mi off route when last seen, 2h ago",
    ]);
    const unchecked = leg({ hazmat: "not_checked" });
    expect(says(route([unchecked]))).toEqual(["Route not checked for hazmat"]);
    expect(says(route([{ ...unchecked, progress: "done" }]))).toEqual([]);
    expect(says(route([unchecked]), { over: true })).toEqual([]);
    const main = leg({ provider: "highways" });
    const words = ["Not a truck route: check bridges and weight limits"];
    expect(says(route([main]))).toEqual(words);
    // Lines an earlier service gave are kept, so each leg speaks for itself.
    expect(says(route([leg({ provider: "openrouteservice" })], { provider: "highways" }))).toEqual([]);
    expect(says(route([{ ...main, progress: "done" }]))).toEqual([]);
    const dashed = leg({ kind: "straight", ahead: line([-96, 32], [-90, 35]) });
    expect(says(route([dashed], { status: "pending" }))).toEqual(["Finding the route…"]);
    expect(says(route([dashed], { status: "off" }))).toEqual(["Dashed: straight line"]);
    // From a yard to the stop beside it: too short to see on a map of the whole way, or no way at all.
    const road = leg({ ahead: line([-96, 32], [-90, 35]) });
    const beside = leg({ kind: "straight", ahead: line([-96.05, 32], [-96, 32]) });
    const same = leg({ kind: "straight", ahead: line([-96, 32], [-96, 32]) });
    expect(says(route([beside, road]))).toEqual([]);
    expect(says(route([same]))).toEqual([]);
    // Short beside the rest, but there for whoever zooms in.
    const across = leg({ ahead: line([-96, 32], [-80, 40]) });
    const start = leg({ kind: "straight", ahead: line([-96.5, 32], [-96, 32]) });
    expect(says(route([start, across]))).toEqual(["Dashed: straight line"]);
    expect(says(route([dashed, road]))).toEqual(["Dashed: straight line"]);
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
