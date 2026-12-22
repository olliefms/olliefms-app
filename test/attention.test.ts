import type { OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { type Item, tripWords } from "../src/attention/attention.js";
import { readTrips } from "../src/live.js";
import type { OpenTrips, Trip } from "../src/trips/model.js";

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
const words = (kind: Item["kind"], facts: Item["facts"], about: Trip | undefined = trip) => {
  const { title, tone, more } = tripWords({ kind, facts: { stopId: "s", ...facts } } as Item, about, NOW);
  return [title, tone, more];
};

it.each<[Item["kind"], Item["facts"], string, string, string]>([
  ["trip_late", { basis: "eta", minutesLate: 35 }, "35 min late to Memphis", "bad", ""],
  ["trip_late", { basis: "passed", minutesLate: 70 }, "At least 1h 10m late to Memphis", "bad", ""],
  [
    "trip_late",
    { basis: "plan", minutesLate: 70 },
    "Can't make Memphis on time, about 1h 10m late",
    "bad",
    "Worked out from driving time.",
  ],
  [
    "trip_late",
    { basis: "eta", opensAt: h(20) },
    "Memphis is closed at the ETA",
    "bad",
    "It opens Wed, Dec 23, 8:00 am CST.",
  ],
  [
    "trip_hours_short",
    { minutesLate: 600, rest: "rest", splitHelps: true },
    "Short of hours, about 10h late to Memphis",
    "bad",
    "A 10-hour rest comes first. A split sleeper rest would make every appointment.",
  ],
  ["trip_silent", { minutesSilent: 250 }, "No word for 4h 10m", "watch", "Next is Memphis."],
  ["trip_silent", {}, "No word lately", "watch", "Next is Memphis."],
  ["trip_held", { minutesHeld: 164 }, "Held in Memphis for 2h 44m", "watch", ""],
  ["trip_unassigned", { missing: ["truck", "driver"] }, "No truck or driver yet for Memphis", "watch", ""],
])("says %s %j as a dispatcher would", (kind, facts, ...said) => {
  expect(words(kind, facts)).toEqual(said);
});

it("names the stop as the server does when the trip isn't at hand", () => {
  expect(words("trip_late", { basis: "eta", minutesLate: 35, stopName: "Dock 4" }, undefined)[0]).toBe(
    "35 min late to Memphis".replace("Memphis", "Dock 4"),
  );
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
