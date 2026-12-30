import { expect, it } from "vitest";
import { type Stop, withinGrace } from "../src/trips/model.js";
import { graceDefault, graceOf, graceSays, ownGrace } from "../src/ui/Grace.js";

it("says a grace in whole days, else in hours and minutes", () => {
  expect([15, 90, 1440, 1500, 2880, 10_080, 7000].map(graceSays)).toEqual([
    "15 min",
    "1h 30m",
    "1 day",
    "25h",
    "2 days",
    "7 days",
    "116h 40m",
  ]);
});

it("says whose grace a stop has, and keeps only its own in a form", () => {
  const theirs = { minutes: 120, source: "customer" } as const;
  const strict = { minutes: 0, source: "stop" } as const;
  const none = { minutes: 0, source: null };
  expect([theirs, strict, none, null].map(graceOf)).toEqual([
    "2h (customer)",
    "None (stop)",
    undefined,
    undefined,
  ]);
  expect([theirs, strict, none, null].map(ownGrace)).toEqual(["", "0", "", ""]);
  expect([theirs, strict, none].map(graceDefault)).toEqual(["Default: 2h", "Default", "Default: none"]);
});

it("says that a truck came within the grace only when it came after the time booked", () => {
  const stop = (more: object) =>
    ({
      appointmentStart: "2026-12-29T08:00:00Z",
      appointmentEnd: null,
      actualArrival: "2026-12-29T08:40:00Z",
      eta: null,
      lateMinutes: 0,
      runningLateMinutes: null,
      skipped: false,
      arrivalGrace: { minutes: 60, source: "load" },
      ...more,
    }) as unknown as Stop;
  const NOW = Date.parse("2026-12-29T08:10:00Z");
  const within = (one: Stop, now = NOW) => withinGrace(one, now);
  expect(within(stop({}))).toBe(true);
  expect(within(stop({ actualArrival: "2026-12-29T07:50:00Z" }))).toBe(false);
  expect(within(stop({ appointmentEnd: "2026-12-29T09:00:00Z" }))).toBe(false);
  expect(within(stop({ actualArrival: "2026-12-29T09:30:00Z", lateMinutes: 90 }))).toBe(false);
  // Nobody knows when it came.
  expect(within(stop({ lateMinutes: null }))).toBe(false);
  expect(within(stop({ actualArrival: null, eta: "2026-12-29T08:30:00Z" }))).toBe(true);
  expect(within(stop({ actualArrival: null, eta: "2026-12-29T09:30:00Z", runningLateMinutes: 90 }))).toBe(
    false,
  );
  const coming = stop({ actualArrival: null, eta: "2026-12-29T08:30:00Z" });
  expect(within(coming, Date.parse("2026-12-29T12:00:00Z"))).toBe(false);
  expect(within({ ...coming, etaOpensAt: "2026-12-29T10:00:00Z" })).toBe(false);
  // A driver isn't told of it.
  expect(within(stop({ arrivalGrace: null }))).toBe(false);
});
