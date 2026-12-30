import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { type Change, gather, readChanged } from "../src/live.js";
import { requestKeys } from "../src/save.js";
import { clock, duration, when } from "../src/time.js";
import {
  blocks,
  emptyLegs,
  endOf,
  type HoursPlan,
  headline,
  hitched,
  lanes,
  leftToDrive,
  likelyBefore,
  needsSomeone,
  type OpenTrips,
  place,
  routeName,
  type Segment,
  type Stop,
  segments,
  standing,
  stopTitle,
  type Trip,
} from "../src/trips/model.js";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const h = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
let n = 0;
const stop = (type: Stop["type"], city: string, more: Partial<Stop> = {}) =>
  ({
    id: `s${++n}`,
    type,
    name: city,
    label: null,
    facility: { id: city, name: city, city, state: "TX" },
    timezone: "America/Chicago",
    ...more,
  }) as Stop;
const load = { id: "l1", loadNumber: "L-1" } as Stop["load"];
const trip = (status: Trip["status"], stops: Stop[], more: Partial<Trip> = {}) =>
  ({
    id: `t${++n}`,
    status,
    stops,
    truck: { id: "k", unitNumber: "114" },
    drivers: [{ id: "d", name: "Marcus Bell" }],
    ...more,
  }) as Trip;
const done = (came: number, left: number) => ({ actualArrival: h(came), actualDeparture: h(left) });

describe("times", () => {
  it("names the zone only where the reader's clock says something else", () => {
    expect(clock("2026-12-22T18:35:00Z", "America/Chicago")).toBe("12:35 pm CST");
    expect(clock("2026-12-22T18:35:00Z", "America/New_York")).toBe("1:35 pm");
  });
  it("names the day unless it is today where the stop is", () => {
    expect(when("2026-12-23T04:00:00Z", "America/Chicago", NOW)).not.toContain("Dec");
    expect(when("2026-12-23T07:00:00Z", "America/Chicago", NOW)).toContain("Wed, Dec 23");
  });
  it("says how long", () => {
    expect([35, 60, 250, 3000, 4200, 7200].map(duration)).toEqual([
      "35 min",
      "1h",
      "4h 10m",
      "50h",
      "70h",
      "5 days",
    ]);
  });
});

describe("a trip's headline", () => {
  const run = (more: Partial<Stop>) =>
    trip("in_transit", [stop("pickup", "Dallas", done(-6, -5)), stop("delivery", "Memphis", more)]);
  it.each([
    [run({ eta: h(2), runningLateMinutes: 35 }), "35 min late to Memphis", "bad"],
    [run({ eta: h(2) }), "En route to Memphis", "good"],
    [run({ appointmentStart: h(-1) }), "1h+ late to Memphis", "bad"],
    [run({ appointmentStart: h(-3), eta: h(-3.1) }), "3h+ late to Memphis", "bad"],
    // Within the grace it isn't late; past it, lateness counts from the appointment.
    [
      run({ appointmentStart: h(-1), eta: h(0.5), arrivalGrace: { minutes: 120, source: "customer" } }),
      "En route to Memphis",
      "good",
    ],
    [
      run({ appointmentStart: h(-3), arrivalGrace: { minutes: 120, source: "load" } }),
      "3h+ late to Memphis",
      "bad",
    ],
    // Somebody who isn't shown the grace isn't told of a lateness the server doesn't say.
    [
      run({ appointmentStart: h(-1), arrivalGrace: null, load: {} as Stop["load"] }),
      "Memphis was due 11:00 am CST",
      "watch",
    ],
    [run({ appointmentStart: h(2), eta: h(-1) }), "ETA to Memphis passed 1h ago", "watch"],
    [
      trip("dispatched", [stop("pickup", "Dallas", { appointmentStart: h(72) }), stop("delivery", "Waco")]),
      "Dispatched, Dallas to Waco",
      "good",
    ],
    [run({ actualArrival: h(-1) }), "In Memphis for 1h", "good"],
    [run({ actualArrival: h(-2.5) }), "In Memphis for 2h 30m", "watch"],
    [
      trip("assigned", [stop("pickup", "Dallas", { appointmentStart: h(3) })]),
      "Not dispatched, Pick up, Dallas",
      "watch",
    ],
    [
      trip("assigned", [
        stop("maintenance", "Dallas", { label: "Eight drive tires", appointmentStart: h(20) }),
      ]),
      "Not dispatched, Eight drive tires",
      "quiet",
    ],
    [
      trip("planned", [stop("pickup", "Dallas"), stop("delivery", "Waco")], { truck: null }),
      "No truck, Dallas to Waco",
      "quiet",
    ],
  ])("%#: %s", (t, title, tone) => {
    expect(headline(t as Trip, NOW)).toEqual({ title, tone });
    expect(needsSomeone(t as Trip, NOW)).toBe(tone === "bad" || tone === "watch");
  });
  it("says when the drivers' hours won't make it, though nobody has given an ETA", () => {
    const t = run({ appointmentStart: h(2) });
    const plan = { verdict: "late", stops: [{ tripStopId: t.stops?.[1]?.id, lateMinutes: 421 }] };
    expect(headline(t, NOW, plan as unknown as HoursPlan)).toEqual({
      title: "Short on hours, about 7h 1m late to Memphis",
      tone: "bad",
    });
  });
  it("leaves skipped stops out of the route", () => {
    expect(
      routeName(
        trip("dispatched", [
          stop("pickup", "Dallas"),
          stop("delivery", "Waco", { skipped: true }),
          stop("delivery", "Austin"),
        ]),
      ),
    ).toBe("Dallas to Austin");
  });
});

describe("a trip within one town", () => {
  const at = (type: Stop["type"], name: string, more: Partial<Stop> = {}) =>
    stop(type, "Suwanee", {
      name,
      facility: { id: name, name, city: "Suwanee", state: "GA" } as never,
      ...more,
    });
  const [start, fuel, shop] = [at("terminal", "Start"), at("fuel", "Kroger"), at("waypoint", "Publix")];
  const back = at("terminal", "Start", { label: "Back at Start" });
  it("tells its places apart by their own names", () => {
    const round = trip("in_transit", [start, shop, back]);
    expect(place(shop, round)).toBe("Publix");
    expect(standing(shop, round)).toBe("At Publix");
    expect(standing(shop, trip("in_transit", [shop, stop("delivery", "Waco")]))).toBe("In Suwanee");
    expect(place(shop, trip("in_transit", [at("fuel", "Kroger", { skipped: true }), shop]))).toBe("Suwanee");
  });
  it("is named as a round trip", () => {
    expect(routeName(trip("planned", [start, shop, back]))).toBe("Start to Publix and back");
    expect(routeName(trip("planned", [start, fuel, shop, back]))).toBe("Start to Publix and back");
    const far = [stop("delivery", "Waco"), stop("delivery", "Austin")];
    expect(routeName(trip("planned", [start, ...far, back]))).toBe("Suwanee, round trip");
  });
  it("calls a stop where nothing is done by its name alone", () => {
    expect([start, back, shop, fuel].map(stopTitle)).toEqual([
      "Start",
      "Back at Start",
      "Publix",
      "Fuel, Kroger",
    ]);
  });
});

describe("a trip as stretches of time", () => {
  const stops = [
    stop("terminal", "Waco", done(-8, -7)),
    stop("pickup", "Dallas", { ...done(-6, -5), load }),
    stop("delivery", "Memphis", { load, eta: h(2) }),
  ];
  const said = (plan?: HoursPlan) =>
    segments(trip("in_transit", stops), plan, NOW).map((s) => [
      s.kind,
      (s.from - NOW) / 3_600_000,
      (s.to - NOW) / 3_600_000,
      s.estimated,
    ]);
  const past = [
    ["stop", -8, -7, false],
    ["empty", -7, -6, false],
    ["stop", -6, -5, false],
    ["loaded", -5, 0, false],
  ];
  it("goes by the ETA without a plan", () => expect(said()).toEqual([...past, ["loaded", 0, 2, true]]));
  it("puts the plan's breaks after what happened", () => {
    const event = (type: string, from: number, to: number) => ({ type, from: h(from), to: h(to), stop: 0 });
    const plan = {
      stops: [{ tripStopId: stops[2]?.id }],
      events: [
        event("drive", -0.1, 1),
        event("break", 1, 1.5),
        event("drive", 1.5, 3),
        event("service", 3, 5),
      ],
    } as unknown as HoursPlan;
    expect(said(plan)).toEqual([
      ...past,
      ["loaded", 0, 1, true],
      ["rest", 1, 1.5, true],
      ["loaded", 1.5, 3, true],
      ["stop", 3, 5, true],
    ]);
  });
});

describe("a trip as blocks on a line", () => {
  const M = 60_000;
  const run = (...minutes: number[]) => {
    let from = NOW;
    return minutes.map((length, i): Segment => {
      const start = from;
      from += length * M;
      const kind = i % 2 ? "loaded" : "stop";
      return { kind, from: start, to: from, estimated: false, label: `${kind} ${i}` };
    });
  };
  // One pixel a minute.
  const drawn = (all: Segment[], from = 0, to = 600) =>
    blocks(all, NOW + from * M, NOW + to * M, to - from).map((b) => [
      b.label,
      (b.from - NOW) / M,
      (b.to - NOW) / M,
      b.parts.length,
    ]);
  it("makes one of stops too close to draw apart, and leaves the rest", () => {
    expect(drawn(run(8, 5, 9, 4, 6, 120, 30))).toEqual([
      ["3 stops", 0, 32, 5],
      ["loaded 5", 32, 152, 1],
      ["stop 6", 152, 182, 1],
    ]);
  });
  it("draws them apart where there is room", () => {
    expect(drawn(run(20, 15, 30, 15, 20))).toHaveLength(5);
  });
  it("leaves one short stop between two drives as it is", () => {
    expect(drawn(run(60, 60, 5, 60)).map(([label]) => label)).toEqual([
      "stop 0",
      "loaded 1",
      "stop 2",
      "loaded 3",
    ]);
  });
  it("never makes one of what happened and what is expected", () => {
    const all = run(8, 5, 9, 4, 6).map((s, i) => ({ ...s, estimated: i > 2 }));
    expect(drawn(all).map(([label]) => label)).toEqual(["2 stops", "loaded 3", "stop 4"]);
  });
  it("counts stops in one city one by one", () => {
    const all = run(8, 5, 9, 5, 8).map((s) => (s.kind === "stop" ? { ...s, label: "Dallas" } : s));
    expect(drawn(all).map(([label]) => label)).toEqual(["3 stops"]);
  });
  it("doesn't count work before the first drive as a stop", () => {
    const all = run(8, 5, 9).map((s, i) => (i ? s : { ...s, label: "" }));
    expect(drawn(all)).toHaveLength(3);
  });
  it("cuts them to the hours shown", () => {
    expect(drawn(run(60, 60, 60), 30, 90)).toEqual([
      ["stop 0", 30, 60, 1],
      ["loaded 1", 60, 90, 1],
    ]);
  });
});

it("puts trucks in number order, and each one's trips in time order", () => {
  const on = (unit: string, at: number) =>
    trip("assigned", [stop("pickup", "Dallas", { appointmentStart: h(at) })], {
      truck: { id: unit, unitNumber: unit },
    });
  const [late, early, other] = [on("114", 9), on("114", 2), on("20", 5)];
  expect(
    lanes([late, early, other], NOW).map((l) => [l.truck?.unitNumber, l.trips.map((t) => t.id)]),
  ).toEqual([
    ["20", [other.id]],
    ["114", [early.id, late.id]],
  ]);
});

it("gathers a burst of changes, then waits before reading again", () => {
  vi.useFakeTimers();
  const read = vi.fn();
  const gathered = gather(read);
  for (let id = 0; id < 50; id++) gathered.add({ id, kind: "trip", entity: "t1" });
  vi.advanceTimersByTime(600);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0]?.[0]).toHaveLength(50);
  gathered.add({ id: 52, kind: "trip", entity: "t1" });
  vi.advanceTimersByTime(1000);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5000);
  expect(read).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
});

describe("a change made elsewhere", () => {
  const setUp = () => {
    const queries = new QueryClient();
    const [a, b] = [trip("in_transit", [stop("delivery", "Waco", { load })]), trip("in_transit", [])];
    queries.setQueryData(["trips", "open"], { trips: [a, b], more: false });
    const get = vi.fn(async (id: string) => ({ ...(id === a.id ? a : b), status: "completed" }));
    const invalidated = vi.spyOn(queries, "invalidateQueries");
    const read = (...changes: Omit<Change, "id">[]) =>
      readChanged(
        queries,
        { trips: { get } } as unknown as OllieClient,
        changes.map((change, i) => ({ id: i + 1, ...change })),
      );
    const open = () => queries.getQueryData<OpenTrips>(["trips", "open"])?.trips.map((t) => t.id);
    return { queries, a, b, get, invalidated, read, open };
  };
  it("reads what is counted by the day again when the company's time zone changes", async () => {
    const { read, invalidated } = setUp();
    await read({ kind: "company_time_zone", entity: "company_time_zone" }, { kind: "fleet", entity: "f1" });
    expect(invalidated.mock.calls.map(([q]) => q?.queryKey)).toEqual(
      expect.arrayContaining([
        ["settings", "time-zone"],
        ["settlements"],
        ["receivables"],
        ["pay", "perDiem"],
        ["fleets"],
      ]),
    );
  });
  it("reads the one trip it touched, and takes a closed one off the list", async () => {
    const { a, b, get, read, open, invalidated } = setUp();
    await read({ kind: "load", entity: "l1" });
    expect(get.mock.calls).toEqual([[a.id]]);
    expect(open()).toEqual([b.id]);
    expect(invalidated.mock.calls.map(([q]) => q?.queryKey)).not.toContainEqual(["trips"]);
  });
  it("reads the road and plan of the trip that follows it again", async () => {
    const { a, b, queries, read, invalidated } = setUp();
    queries.setQueryData(["trips", "one", b.id], { ...b, previousTripId: a.id });
    await read({ kind: "trip", entity: a.id });
    const keys = invalidated.mock.calls.map(([q]) => q?.queryKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        ["trips", "origin", a.id],
        ["routes", "trip", b.id],
        ["plans", b.id],
        ["trips", "one", b.id],
      ]),
    );
  });
  it("reads nothing for what isn't on a trip", async () => {
    const { get, read, invalidated } = setUp();
    await read({ kind: "webhook", entity: "w1" });
    expect(get).not.toHaveBeenCalled();
    expect(invalidated).not.toHaveBeenCalled();
    // Money has lists of its own, and no trip shows any.
    await read({ kind: "invoice", entity: "i1" });
    await read({ kind: "settlement", entity: "s1" });
    expect(get).not.toHaveBeenCalled();
    expect(invalidated).not.toHaveBeenCalledWith({ queryKey: ["trips"] });
  });
  it("reads a list once, however many changes touch it", async () => {
    const { read, invalidated } = setUp();
    await read({ kind: "truck", entity: "x1" }, { kind: "truck", entity: "x2" });
    expect(invalidated.mock.calls.filter(([q]) => JSON.stringify(q?.queryKey) === '["trips"]')).toHaveLength(
      1,
    );
  });
  it("plans again only the trips of the driver whose hours changed", async () => {
    const { queries, read } = setUp();
    queries.setQueryData(["plans", "x"], { drivers: [{ id: "d" }] });
    queries.setQueryData(["plans", "y"], { drivers: [{ id: "e" }] });
    await read({ kind: "driver_hours", entity: "h1", driver: "d" });
    const stale = (id: string) => queries.getQueryState(["plans", id])?.isInvalidated;
    expect([stale("x"), stale("y")]).toEqual([true, false]);
  });
});

describe("a request's key", () => {
  const answer = (status: number, code = "x") =>
    Object.assign(Object.create(OllieApiError.prototype), { status, code });
  it("stays for the same request after a lost answer, and changes with what is asked", () => {
    const keys = requestKeys();
    const first = keys.for({ notes: "FIRST" });
    for (const lost of [new Error("offline"), answer(502), answer(409, "idempotency-in-progress")]) {
      keys.done(lost);
      expect(keys.for({ notes: "FIRST" })).toBe(first);
    }
    expect(keys.for({ notes: "CORRECTED" })).not.toBe(first);
  });
  it("is new once it was answered, either way", () => {
    const keys = requestKeys();
    const first = keys.for("a");
    keys.done(answer(409));
    const second = keys.for("a");
    keys.done();
    expect(new Set([first, second, keys.for("a")]).size).toBe(3);
  });
});

it("counts a driver out at whichever limit comes first, and both drivers of a team", () => {
  const hours = (driveMinutes: number, windowMinutes: number) => ({
    driveMinutes,
    windowMinutes,
    cycleMinutes: 4200,
    breakMinutes: 480,
    drivableMinutes: 0,
  });
  expect(leftToDrive([hours(480, 4), hours(660, 840)])).toBe("4 min and 11h left to drive");
  expect(leftToDrive([undefined])).toBeUndefined();
});

describe("where a trip starts", () => {
  const place = (id: string, city: string) => ({ facility: { id, city, state: "TX" } }) as Partial<Stop>;
  const before = trip("completed", [
    stop("pickup", "Dallas", { ...place("f1", "Dallas"), ...done(-9, -8) }),
    stop("delivery", "Waco", { ...place("f2", "Waco"), ...done(-5, -4) }),
    stop("fuel", "Austin", { ...place("f3", "Austin"), skipped: true }),
  ]);
  const legs = (...all: [string | null, string, boolean, number | null][]) =>
    all.map(([fromStopId, stopId, loaded, miles]) => ({ fromStopId, stopId, loaded, miles }));

  it("is the last stop the trip before it made", () => {
    expect(endOf(before)).toMatchObject({ facilityId: "f2", city: "Waco, TX", at: h(-4), left: true });
    expect(endOf({ ...before, status: "cancelled" })).toBeUndefined();
    expect(endOf(undefined)).toBeUndefined();
  });

  it("shows the miles entered for the only empty leg, and the road's for each of several", () => {
    const first = stop("pickup", "Hillsboro", { id: "a", ...place("f4", "Hillsboro") });
    const last = stop("delivery", "Dallas", { id: "b", ...place("f1", "Dallas") });
    const yard = stop("terminal", "Dallas", { id: "c", ...place("f5", "Dallas") });
    const next = trip("dispatched", [first, last, yard], { deadheadMiles: 40 });
    const one = legs([null, "a", false, 35], ["a", "b", true, 60]);
    expect(emptyLegs(next, one, endOf(before))).toEqual(new Map([["a", 40]]));
    const two = [...one, ...legs(["b", "c", false, 9])];
    expect(emptyLegs(next, two, endOf(before))).toEqual(
      new Map([
        ["a", 35],
        ["c", 9],
      ]),
    );
    // Without a known start, the miles entered aren't all the second leg's.
    expect(emptyLegs(next, two, undefined)).toEqual(new Map([["c", 9]]));
  });

  it("has no empty leg where the trip before ended", () => {
    const next = trip("dispatched", [stop("pickup", "Waco", { id: "a", ...place("f2", "Waco") })]);
    expect(emptyLegs(next, legs([null, "a", false, null]), endOf(before)).size).toBe(0);
  });

  it("says whether the time is the driver's or only the appointment", () => {
    const last = (more: Partial<Stop>) => trip("dispatched", [stop("delivery", "Waco", more)]);
    expect(endOf(last({ appointmentStart: h(2) }))).toMatchObject({ at: h(2), source: "Due", left: false });
    expect(endOf(last({ appointmentStart: h(2), eta: h(3) }))).toMatchObject({ at: h(3), source: "ETA" });
    expect(endOf(last({ appointmentStart: h(2), actualArrival: h(-1) }))).toMatchObject({ source: "" });
  });

  describe("when it isn't linked", () => {
    const truck = { id: "t1", unitNumber: "1" } as Trip["truck"];
    const run = (id: string, status: Trip["status"], stops: Stop[], more: Partial<Trip> = {}) =>
      trip(status, stops, { id, truck, ...more });
    const next = run("next", "planned", [stop("pickup", "Waco", { appointmentStart: h(8) })]);
    const older = run("older", "completed", [stop("delivery", "Waco", done(-48, -47))]);
    const was = { ...before, id: "was", truck };
    const named = (...others: Trip[]) => likelyBefore(next, others, NOW)?.id;

    it("suggests the trip its truck starts right before it", () => {
      expect(named(older, was, next)).toBe("was");
      expect(named(older, { ...was, status: "cancelled" })).toBe("older");
      expect(named({ ...was, truck: { id: "t2" } as Trip["truck"] })).toBeUndefined();
    });
    it("takes one whose delivery window is still open when this one starts", () => {
      const wide = stop("delivery", "Waco", { appointmentStart: h(2), appointmentEnd: h(10) });
      expect(named(older, run("wide", "in_transit", [wide]))).toBe("wide");
      const sent = { ...next, status: "dispatched" as const };
      expect(likelyBefore(sent, [older, run("wide", "in_transit", [wide])], NOW)?.id).toBe("wide");
    });
    it("suggests no trip that never set out where it can't have come before", () => {
      const due = (start: number, end?: number) =>
        run("due", "assigned", [
          stop("delivery", "Billings", {
            appointmentStart: h(start),
            appointmentEnd: end === undefined ? null : h(end),
          }),
        ]);
      expect(named(older, due(3))).toBe("due");
      expect(named(older, due(-3))).toBeUndefined();
      expect(named(older, due(-3, 4))).toBe("due");
      expect(named(older, { ...due(-3), status: "in_transit" })).toBe("due");
      const going = (status: Trip["status"], ...others: Trip[]) =>
        likelyBefore(run("going", status, next.stops ?? []), others, NOW)?.id;
      for (const status of ["dispatched", "in_transit"] as const) {
        expect(going(status, older, due(3))).toBeUndefined();
        expect(going(status, older)).toBe("older");
      }
      expect(going("assigned", older, due(3))).toBe("due");
    });
    it("suggests none, and never an older one, where it isn't plain", () => {
      expect(named(older, run("untimed", "assigned", [stop("delivery", "Waco")]))).toBeUndefined();
      expect(
        named(
          older,
          was,
          run("other", "planned", [stop("pickup", "Waco", { appointmentStart: h(20) })], {
            previousTripId: "was",
          }),
        ),
      ).toBeUndefined();
      const long = [
        stop("pickup", "Waco", done(-2, -1)),
        stop("delivery", "Reno", { appointmentStart: h(30) }),
      ];
      expect(named(older, run("long", "in_transit", long))).toBeUndefined();
    });
  });
});

it("says which planned trailers the truck doesn't pull, and what it pulls instead", () => {
  const trailers = [
    { id: "a", unitNumber: "53900" },
    { id: "b", unitNumber: "53901" },
  ];
  expect(hitched({ trailers }, ["b", "a"])).toEqual({ missing: [], instead: [] });
  expect(hitched({ trailers }, ["b"])).toEqual({ missing: ["53900"], instead: [] });
  expect(hitched({ trailers: trailers.slice(0, 1) }, ["c"])).toEqual({ missing: ["53900"], instead: ["c"] });
});
