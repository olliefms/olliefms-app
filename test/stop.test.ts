import type { Result } from "@olliefms/sdk";
import { describe, expect, it } from "vitest";
import { daysSay, type Hours, hoursSay } from "../src/facilities/hours.js";
import { bookingPatch, stopPatch } from "../src/trips/EditStop.js";
import {
  appointment,
  changesAt,
  hasNotes,
  milesSay,
  papersAt,
  type Stop,
  type Trip,
} from "../src/trips/model.js";

const stop = (over: object) =>
  ({
    id: "ts1",
    type: "pickup",
    timezone: "America/Chicago",
    notes: null,
    load: null,
    loadStop: null,
    facility: null,
    ...over,
  }) as unknown as Stop;

describe("a facility's hours", () => {
  it("name runs of days", () => {
    expect(daysSay(["mon", "tue", "wed", "thu", "fri"])).toBe("Mon to Fri");
    expect(daysSay(["sat", "mon", "tue"])).toBe("Mon, Tue, Sat");
    expect(daysSay(["sun", "mon", "tue", "wed", "thu", "fri", "sat"])).toBe("Daily");
  });
  it("keep a night shift that began the day before", () => {
    const night = (date: string) => ({ date, windows: [{ opens: "22:00", closes: "06:00" }] });
    const hours: Hours = { weekly: [], exceptions: [night("2026-12-23"), night("2026-12-22")] };
    expect(hoursSay(hours, "2026-12-24")).toEqual(["Wed, Dec 23: 10:00 pm to 6:00 am"]);
  });
  it("say what each stretch is for, and only the exceptions still to come", () => {
    const hours: Hours = {
      weekly: [
        { days: ["mon"], opens: "06:00", closes: "14:30", for: "delivery" },
        { days: ["sat"], opens: "00:00", closes: "24:00" },
      ],
      exceptions: [
        { date: "2026-12-24", windows: [{ opens: "06:00", closes: "12:00" }] },
        { date: "2026-12-25", windows: [], note: "Christmas" },
        { date: "2026-07-04", windows: [] },
      ],
    };
    expect(hoursSay(hours, "2026-12-24")).toEqual([
      "Mon 6:00 am to 2:30 pm, deliveries",
      "Sat 24 hours",
      "Thu, Dec 24: 6:00 am to 12:00 pm",
      "Fri, Dec 25: closed (Christmas)",
    ]);
  });
});

it("a stop's papers are its own, and its load's that name no stop and belong there", () => {
  const paper = (id: string, type: string, links: [string, string][], archivedAt: string | null = null) =>
    ({ id, type, archivedAt, links: links.map(([kind, id]) => ({ kind, id })) }) as Result<"documents.get">;
  const found = [
    paper("own", "other", [["tripStop", "ts1"]]),
    paper("own", "other", [["tripStop", "ts1"]]),
    paper("planned", "photo", [["loadStop", "ls1"]]),
    paper("bol", "bol", [["load", "l1"]]),
    paper("other end", "bol", [
      ["load", "l1"],
      ["loadStop", "ls2"],
    ]),
    paper("rate", "rate_confirmation", [["load", "l1"]]),
    paper("old", "bol", [["tripStop", "ts1"]], "2026-12-22T00:00:00Z"),
  ];
  const at = stop({ load: { id: "l1" }, loadStop: { id: "ls1" } });
  expect(papersAt(at, [at], found).map(({ id }) => id)).toEqual(["own", "planned", "bol"]);
  // With two pickups of the load, nobody can say which one its paper is from.
  const two = [at, stop({ id: "ts2", load: { id: "l1" }, loadStop: { id: "ls2" } })];
  expect(papersAt(at, two, found).map(({ id }) => id)).toEqual(["own", "planned"]);
});

it("marks a stop that somebody wrote about", () => {
  expect(hasNotes(stop({}))).toBe(false);
  expect(hasNotes(stop({ loadStop: { notes: "Slow dock" } }))).toBe(true);
  expect(hasNotes(stop({ facility: { driverInstructions: "Gate C" } }))).toBe(true);
});

it("tells an appointment from first come, first served", () => {
  const now = Date.parse("2026-12-22T18:00:00Z");
  const booked = { appointmentStart: "2026-12-22T14:00:00-06:00", appointmentEnd: null };
  expect(appointment(stop({ ...booked, appointmentKind: "appointment" }), now)).toMatch(/^Appointment 2:00/);
  expect(appointment(stop({ ...booked, appointmentKind: "fcfs" }), now)).toMatch(/^First come, first served/);
  // A fuel stop or a shop has only the time somebody planned.
  expect(appointment(stop({ ...booked, appointmentKind: null }), now)).toMatch(/^Planned 2:00/);
  expect(appointment(stop({ ...booked, load: { id: "l1" } }), now)).toMatch(/^Appointment 2:00/);
});

describe("what can be changed at a stop", () => {
  const first = {
    id: "a",
    loadStop: { id: "ls1" },
    actualArrival: null,
    actualDeparture: null,
    skipped: false,
  };
  const reached = { ...first, actualArrival: "x", actualDeparture: "y" };
  const second = { ...first, id: "b" };
  const at = (status: string, stops: object[], office: boolean, i = 0) =>
    changesAt({ status, stops } as unknown as Trip, stops[i] as Stop, office);
  it("leaves times alone once a later stop is reached", () => {
    const stops = [reached, { ...second, actualArrival: "z" }];
    expect(at("in_transit", stops, false)).toMatchObject({ times: false, notes: false });
    expect(at("in_transit", stops, true)).toMatchObject({ times: false, notes: true, booked: true });
    expect(at("in_transit", [reached, second], false)).toMatchObject({ times: true, record: false });
    expect(at("in_transit", [reached, second], false, 1)).toMatchObject({ times: true, record: true });
  });
  it("lets a driver correct the last stop, and nothing on a trip not dispatched or closed", () => {
    expect(at("delivered", [reached], false)).toMatchObject({ times: true, notes: false });
    expect(at("assigned", [first], false)).toMatchObject({ times: false, record: false });
    expect(at("assigned", [first], true)).toMatchObject({ times: true, booking: true, booked: false });
    for (const status of ["completed", "cancelled"])
      expect(at(status, [reached], true)).toMatchObject({ times: false, notes: false, booking: false });
  });
});

describe("an edit of a stop", () => {
  const was = {
    eta: "2026-12-22T10:00",
    actualArrival: "",
    actualDeparture: "",
    appointmentStart: "2026-12-22T09:00",
    appointmentEnd: "2026-12-22T11:00",
    notes: "Gate 4",
  };
  // The same times with their offsets, as the server gave them.
  const raw = {
    eta: "2026-12-22T10:00:00-06:00",
    actualArrival: null,
    actualDeparture: null,
    appointmentStart: "2026-12-22T09:00:00-06:00",
    appointmentEnd: "2026-12-22T11:00:00-06:00",
  };
  it("sends only what changed", () => {
    expect(stopPatch(was, was, raw)).toEqual({});
    expect(stopPatch({ ...was, eta: "" }, was, raw)).toEqual({ eta: null });
    expect(stopPatch({ ...was, notes: " " }, was, raw)).toEqual({ notes: null });
    expect(stopPatch({ ...was, appointmentStart: "" }, was, raw)).toEqual({
      appointmentStart: null,
      appointmentEnd: null,
    });
  });
  it("sends a booking whole, without times when it isn't scheduled", () => {
    const booked = {
      kind: "appointment",
      start: "2026-12-22T09:00",
      end: "",
      reference: "",
      notes: "",
      grace: "",
    };
    expect(bookingPatch(booked, booked, raw)).toEqual({});
    expect(bookingPatch({ ...booked, reference: " 88213 " }, booked, raw)).toEqual({ reference: "88213" });
    expect(bookingPatch({ ...booked, kind: "fcfs", end: "2026-12-22T15:00" }, booked, raw)).toEqual({
      appointmentKind: "fcfs",
      appointmentStart: raw.appointmentStart,
      appointmentEnd: "2026-12-22T15:00",
    });
    expect(bookingPatch({ ...booked, grace: "0" }, booked, raw)).toEqual({ arrivalGraceMinutes: 0 });
    expect(bookingPatch(booked, { ...booked, grace: "120" }, raw)).toEqual({ arrivalGraceMinutes: null });
    expect(bookingPatch({ ...booked, kind: "to_schedule" }, booked, raw)).toEqual({
      appointmentKind: "to_schedule",
    });
  });
});

it("says one mile, and many", () => {
  expect(milesSay(1.2)).toBe("1 mile");
  expect(milesSay(1250.4)).toBe("1,250 miles");
});
