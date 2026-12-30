import type { OllieClient } from "@olliefms/sdk";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import {
  type Item,
  listed,
  stillTrue,
  tabletStill,
  tabletWords,
  tripSays,
  tripWords,
} from "../src/attention/attention.js";
import { brought, readTrips } from "../src/live.js";
import { headline, isListed, type OpenTrips, runsIn, type Trip } from "../src/trips/model.js";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const h = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const trip = {
  id: "t",
  status: "in_transit",
  stops: [
    {
      id: "s",
      type: "delivery",
      name: "Dock 4",
      facility: { city: "Memphis" },
      timezone: "America/Chicago",
      eta: h(2),
    },
  ],
} as unknown as Trip;
const item = (kind: Item["kind"], facts: Item["facts"] = {}) =>
  ({ kind, subject: { id: "t" }, facts: { stopId: "s", ...facts } }) as Item;
const words = (kind: Item["kind"], facts: Item["facts"], about: Trip | null = trip) => {
  const { title, tone, more } = tripWords(item(kind, facts), about ?? undefined, NOW);
  return [title, tone, more];
};

it.each<[Item["kind"], Item["facts"], string, string, string]>([
  ["trip_late", { basis: "eta", minutesLate: 35 }, "35 min late to Memphis", "bad", ""],
  ["trip_late", { basis: "passed", minutesLate: 70 }, "1h 10m+ late to Memphis", "bad", ""],
  [
    "trip_late",
    { basis: "best_case", minutesLate: 600, opensAt: h(20) },
    "At least 10h late to Memphis",
    "bad",
    "Even with a fully rested driver.",
  ],
  [
    "trip_late",
    { basis: "plan", minutesLate: 70 },
    "Projected 1h 10m late to Memphis",
    "bad",
    "Based on driving time.",
  ],
  [
    "trip_late",
    { basis: "plan", minutesLate: 70, hoursEstimated: true },
    "Projected 1h 10m late to Memphis",
    "bad",
    "Based on estimated hours.",
  ],
  [
    "trip_late",
    { basis: "eta", opensAt: h(20) },
    "Memphis is closed at the ETA",
    "bad",
    "Opens Wed, Dec 23, 8:00 am CST.",
  ],
  [
    "trip_hours_short",
    { minutesLate: 600, rest: "rest", splitHelps: true },
    "Short on hours, about 10h late to Memphis",
    "bad",
    "10-hour rest comes first. A split sleeper rest would keep it on time.",
  ],
  [
    "trip_hours_short",
    { minutesLate: 600, rest: "rest", hoursEstimated: true },
    "Short on hours, about 10h late to Memphis",
    "bad",
    "10-hour rest comes first. Hours are estimated.",
  ],
  ["trip_silent", { minutesSilent: 250 }, "No contact for 4h 10m", "watch", "Next: Memphis."],
  [
    "trip_silent",
    {
      minutesSilent: 250,
      tabletSeenAt: h(-5),
      tabletOnPower: false,
      tabletBatteryPercent: 4,
      tabletUnsent: 0,
    },
    "No contact for 4h 10m",
    "watch",
    "Next: Memphis. Truck tablet seen 5h ago, last not on power, battery 4%.",
  ],
  [
    "trip_silent",
    { minutesSilent: 250, tabletSeenAt: h(0), tabletOnPower: true },
    "No position or check call for 4h 10m",
    "watch",
    "Next: Memphis. Truck tablet seen just now, last on power.",
  ],
  [
    "trip_silent",
    { minutesSilent: 250, tabletSeenAt: null, tabletOnPower: null },
    "No contact for 4h 10m",
    "watch",
    "Next: Memphis. Truck tablet not seen since it was paired.",
  ],
  ["trip_silent", {}, "No recent contact", "watch", "Next: Memphis."],
  ["trip_held", { minutesHeld: 164 }, "At Memphis for 2h 44m", "watch", ""],
  ["trip_unassigned", { missing: ["truck", "driver"] }, "No truck or driver yet for Memphis", "watch", ""],
])("says %s %j as a dispatcher would", (kind, facts, ...said) => {
  expect(words(kind, facts)).toEqual(said);
});

it("says which truck's tablet is quiet, how it last was, and the trip it is on", () => {
  const quiet = (facts: Item["facts"], related: { type: string; id: string; label: string }[]) => {
    const {
      title,
      facts: said,
      trip: on,
    } = tabletWords(
      { kind: "tablet_silent", subject: { type: "device", id: "d", label: "Cab" }, facts, related } as Item,
      NOW,
    );
    return [title, said.filter(Boolean).join(" "), on?.id];
  };
  const truck = { type: "truck", id: "k", label: "101" };
  const crew = [
    { type: "trip", id: "t", label: "TR-9" },
    { type: "driver", id: "a", label: "Al" },
    { type: "driver", id: "b", label: "Bo" },
  ];
  expect(
    quiet({ tabletSeenAt: h(-5), tabletOnPower: true, tabletBatteryPercent: 80, tabletUnsent: 2 }, [
      truck,
      ...crew,
    ]),
  ).toEqual([
    "No contact from truck 101's tablet for 5h",
    "TR-9, Al and Bo. Cab: last on power, battery 80%, 2 unsent.",
    "t",
  ]);
  expect(quiet({ tabletSeenAt: null, tabletOnPower: null }, [truck])).toEqual([
    "No contact from truck 101's tablet since it was paired",
    "Cab.",
    undefined,
  ]);
  // Without the right to read tablets nothing is claimed of how it was.
  expect(quiet({}, [truck])[0]).toBe("No contact from truck 101's tablet");
});

it("names the stop as the server does when the trip isn't at hand", () => {
  expect(words("trip_late", { basis: "eta", minutesLate: 35, stopName: "Dock 4" }, null)[0]).toBe(
    "35 min late to Dock 4",
  );
});

it("says how late a trip is even where the gate is closed, and no opening time that has passed", () => {
  const facts = { basis: "passed" as const, minutesLate: 360 };
  expect(words("trip_late", { ...facts, opensAt: h(12) })).toEqual([
    "6h+ late to Memphis",
    "bad",
    "Opens Wed, Dec 23, 12:00 am CST.",
  ]);
  expect(words("trip_late", { ...facts, opensAt: h(-1) })[2]).toBe("");
});

it("lets the trip's own newer state win over an item read before it", () => {
  const with_ = (more: Partial<Trip>, stop: object = {}) =>
    ({ ...trip, drivers: [], stops: [{ ...trip.stops?.[0], ...stop }], ...more }) as Trip;
  const late = item("trip_late", { basis: "passed", minutesLate: 1800 });
  const title = (of: Trip, about = late) => tripSays(of, about, NOW).title;
  expect(title(trip)).toBe("30h+ late to Memphis");
  expect(title(with_({ status: "cancelled" }))).toBe("Canceled");
  expect(title(with_({ status: "completed" }))).toContain("Closed");
  expect(title(with_({}, { actualArrival: h(-1) }))).toBe("In Memphis for 1h");
  const held = item("trip_held", { minutesHeld: 200 });
  expect(title(with_({}, { actualArrival: h(-4) }), held)).toContain("At Memphis for");
  expect(
    title(with_({ status: "delivered" }, { actualArrival: h(-4), actualDeparture: h(0) }), held),
  ).toContain("Done");
  const bare = item("trip_unassigned", { missing: ["truck"] });
  expect(title(with_({ status: "assigned" }), bare)).toContain("Not dispatched");
});

it("keeps a live change that a slower read of the list would undo", async () => {
  const queries = new QueryClient();
  const old = { ...trip, updatedAt: h(-1) } as Trip;
  const over = { ...trip, status: "completed", updatedAt: h(0) } as Trip;
  queries.setQueryData(["attention", "list", "trips"], [item("trip_late")]);
  const began = Date.now();
  await readTrips(queries, { trips: { get: async () => over } } as unknown as OllieClient, ["t"]);
  const list = { trips: [old], more: false };
  expect(brought(queries, began, list, isListed).trips).toEqual([]);
  // A read that began afterwards, or brought something newer still, is right.
  expect(brought(queries, Date.now() + 1, list, isListed).trips).toEqual([old]);
  const newer = { ...old, updatedAt: h(1) };
  expect(brought(queries, began, { ...list, trips: [newer] }, isListed).trips).toEqual([newer]);
  expect(queries.getQueryData(["attention", "list", "trips"])).toEqual([]);
});

it("counts a trip as running when the server does", () => {
  const at = (status: Trip["status"], stop: object) =>
    ({ ...trip, status, stops: [{ ...trip.stops?.[0], eta: null, ...stop }] }) as Trip;
  const between = (of: Trip) => runsIn(of, NOW - 6 * 3_600_000, NOW + 10 * 3_600_000, NOW);
  expect(between(at("dispatched", { appointmentStart: h(-30) }))).toBe(true);
  expect(between(at("dispatched", { appointmentStart: h(26) }))).toBe(true);
  expect(between(at("assigned", { appointmentStart: h(26) }))).toBe(false);
  expect(between(at("assigned", { appointmentStart: h(-9), appointmentEnd: h(3) }))).toBe(true);
  expect(between(at("assigned", { appointmentStart: h(-9), appointmentEnd: h(-7) }))).toBe(false);
  expect(between(at("dispatched", {}))).toBe(false);
});

it("doesn't hold a truck's early arrival against the stop", () => {
  const early = (appointmentStart: string) =>
    ({ ...trip, stops: [{ ...trip.stops?.[0], actualArrival: h(-3), appointmentStart }] }) as Trip;
  expect(headline(early(h(1)), NOW)).toEqual({ title: "In Memphis for 3h", tone: "good" });
  expect(headline(early(h(-2.5)), NOW).tone).toBe("watch");
});

it("puts a changed trip into each span it now runs in, and out of those it left", async () => {
  vi.useFakeTimers({ now: NOW });
  const queries = new QueryClient();
  const key = (from: number, to: number, status: string[]) => [
    "trips",
    "between",
    NOW + from * 3_600_000,
    NOW + to * 3_600_000,
    status,
  ];
  const [now, later, closed] = [
    key(0, 4, ["in_transit"]),
    key(10, 20, ["in_transit"]),
    key(0, 4, ["completed"]),
  ];
  queries.setQueryData(now, { trips: [], more: false });
  for (const old of [later, closed]) queries.setQueryData(old, { trips: [trip], more: false });
  await readTrips(queries, { trips: { get: async () => trip } } as unknown as OllieClient, ["t"]);
  expect([now, later, closed].map((k) => queries.getQueryData<OpenTrips>(k)?.trips.length)).toEqual([
    1, 0, 0,
  ]);
  vi.useRealTimers();
});

it("goes by the trip's own ETA where the list still has the one before", () => {
  const late = (runningLateMinutes: number | null) =>
    ({ ...trip, stops: [{ ...trip.stops?.[0], runningLateMinutes }] }) as Trip;
  const was = item("trip_late", { basis: "eta", minutesLate: 35 });
  expect(tripSays(late(35), was, NOW).title).toBe("35 min late to Memphis");
  expect(tripSays(late(121), was, NOW).title).toBe("2h 1m late to Memphis");
  expect(tripSays(late(null), was, NOW).title).not.toContain("late");
});

it("counts for the menu what the list on screen holds, and only while it is on screen", () => {
  const queries = new QueryClient();
  const queryKey = ["attention", "list", "trips"];
  queries.setQueryData(queryKey, [item("trip_late"), item("trip_held")]);
  expect(listed(queries)).toBe("");
  const leave = new QueryObserver(queries, { queryKey, queryFn: () => [], staleTime: Infinity }).subscribe(
    () => {},
  );
  expect(listed(queries)).toBe("trips:2");
  queries.setQueryData<Item[]>(queryKey, (was) => was?.slice(1));
  expect(listed(queries)).toBe("trips:1");
  leave();
  expect(listed(queries)).toBe("");
});

it("drops a quiet tablet's trip once that is over or has another truck, until the server says what holds", async () => {
  const about = {
    kind: "tablet_silent",
    subject: { type: "device", id: "d", label: "Cab" },
    related: [
      { type: "truck", id: "k", label: "101" },
      { type: "trip", id: "t", label: "TR-9" },
    ],
    facts: {},
  } as unknown as Item;
  const on = (with_: object) => tabletStill(about, { ...trip, truck: { id: "k" }, ...with_ } as Trip);
  expect(on({})).toBe(true);
  expect(on({ truck: { id: "other" } })).toBe(false);
  expect(on({ status: "completed" })).toBe(false);
  expect(tabletStill(about, undefined)).toBe(true);
});

it("says when a trip is due to go, which its own page says by where it goes, until it is dispatched", () => {
  const due = item("trip_dispatch_due", { stopId: "s", stopName: "Dock 4", appointmentStart: h(2) });
  expect(tripWords(due, undefined, NOW)).toMatchObject({
    title: "Not dispatched",
    tone: "watch",
    more: expect.stringMatching(/^Due at Dock 4 .+\.$/),
  });
  const waiting = { ...trip, status: "assigned" } as Trip;
  expect(stillTrue(due, waiting)).toBe(true);
  expect(stillTrue(due, trip)).toBe(false);
  expect(tripSays(waiting, due, NOW)).toEqual(headline(waiting, NOW));
});
