import type { Result } from "@olliefms/sdk";
import { describe, expect, it } from "vitest";
import { daysSay, type Hours, hoursSay } from "../src/facilities/hours.js";
import { bookingPatch, stopPatch } from "../src/trips/EditStop.js";
import { appointment, hasNotes, papersAt, type Stop } from "../src/trips/model.js";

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
  expect(papersAt(at, found).map(({ id }) => id)).toEqual(["own", "planned", "bol"]);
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
  it("sends only what changed", () => {
    expect(stopPatch(was, was)).toEqual({});
    expect(stopPatch({ ...was, eta: "" }, was)).toEqual({ eta: null });
    expect(stopPatch({ ...was, notes: " " }, was)).toEqual({ notes: null });
    expect(stopPatch({ ...was, appointmentStart: "" }, was)).toEqual({
      appointmentStart: null,
      appointmentEnd: null,
    });
  });
  it("sends a booking whole, without times when it isn't scheduled", () => {
    const booked = { kind: "appointment", start: "2026-12-22T09:00", end: "", reference: "", notes: "" };
    expect(bookingPatch(booked, booked)).toEqual({});
    expect(bookingPatch({ ...booked, reference: " 88213 " }, booked)).toEqual({ reference: "88213" });
    expect(bookingPatch({ ...booked, kind: "fcfs", end: "2026-12-22T15:00" }, booked)).toEqual({
      appointmentKind: "fcfs",
      appointmentStart: "2026-12-22T09:00",
      appointmentEnd: "2026-12-22T15:00",
    });
    expect(bookingPatch({ ...booked, kind: "to_schedule" }, booked)).toEqual({
      appointmentKind: "to_schedule",
    });
  });
});
