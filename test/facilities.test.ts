import { describe, expect, it } from "vitest";
import {
  contactRows,
  contactsOf,
  dateRows,
  draftOf,
  type Facility,
  facilityPatch,
  hoursOf,
  hoursWrong,
  newContact,
  newDate,
  newOpen,
  openRows,
  relocated,
} from "../src/facilities/draft.js";
import type { Hours } from "../src/facilities/hours.js";
import {
  mayTell,
  type Tip,
  tipBody,
  tipDoubt,
  draftOf as tipDraft,
  tipTitle,
  writers,
} from "../src/tips/model.js";

const facility = {
  id: "f1",
  name: "Northgate Memphis",
  address: {
    line1: "1 Dock Road",
    line2: null,
    city: "Memphis",
    state: "TN",
    postalCode: "38118",
    country: "US",
  },
  lat: 35.07,
  lng: -90.05,
  geocode: { status: "geocoded" },
  timezone: "America/Chicago",
  timezoneSource: "coordinates",
  geofenceRadiusMeters: null,
  appointmentRequired: false,
  notes: null,
  driverInstructions: "Gate C",
  tags: ["cold"],
  contacts: [{ name: "Desk", phone: "901-555-0100", forDrivers: true }, { email: "pat@example.com" }],
} as unknown as Facility;

describe("a facility's form", () => {
  it("sends nothing that wasn't changed, and not what the server looked up", () => {
    const was = draftOf(facility);
    expect(facilityPatch(was, was)).toEqual({});
    expect([was.lat, was.timezone]).toEqual(["", ""]);
    expect(facilityPatch({ ...was, appointment: "", timezone: "America/Denver" }, was)).toEqual({
      appointmentRequired: null,
      timezone: "America/Denver",
    });
    expect(facilityPatch({ ...was, tags: "cold, , drop yard" }, was)).toEqual({
      tags: ["cold", "drop yard"],
    });
    expect(facilityPatch({ ...was, driverInstructions: " " }, was)).toEqual({ driverInstructions: null });
  });

  it("sends an address whole, and coordinates as a pair", () => {
    const was = draftOf(facility);
    expect(facilityPatch({ ...was, line1: "2 Dock Road" }, was)).toEqual({
      address: { ...facility.address, line1: "2 Dock Road" },
    });
    const placed = { ...was, lat: "35.1", lng: "-90" };
    expect(facilityPatch(placed, was)).toEqual({ lat: 35.1, lng: -90 });
    expect(facilityPatch(was, placed)).toEqual({ lat: null, lng: null });
    // Set by hand before, they would be dropped with an address that comes without them.
    expect(facilityPatch({ ...placed, line1: "2 Dock Road" }, placed)).toMatchObject({ lat: 35.1, lng: -90 });
    expect(relocated({ ...was, line1: "2 Dock Road" }, was)).toBe(true);
    expect(relocated({ ...was, line2: "Door 4" }, was)).toBe(false);
  });

  it("keeps hours as they are through the form", () => {
    const hours: Hours = {
      weekly: [
        { days: ["mon", "tue"], opens: "22:00", closes: "06:00", for: "delivery" },
        { days: ["sat"], opens: "00:00", closes: "24:00" },
        { days: ["sun"], opens: "08:00", closes: "24:00" },
      ],
      exceptions: [
        { date: "2026-12-24", windows: [], note: "Closed early" },
        {
          date: "2026-12-31",
          windows: [
            { opens: "06:00", closes: "09:00" },
            { opens: "10:00", closes: "12:00" },
          ],
          note: "Half day",
        },
      ],
    };
    expect(hoursOf(openRows(hours), dateRows(hours))).toEqual(hours);
    expect(hoursOf([], [])).toBeNull();
  });

  it("says what is wrong with the hours", () => {
    expect(hoursWrong([], [])).toBe("");
    expect(hoursWrong([{ ...newOpen(), days: [] }], [])).toMatch("at least one day");
    expect(hoursWrong([], [newDate()])).toMatch("weekly hours");
    const day = { ...newDate(), date: "2026-12-25" };
    expect(hoursWrong([newOpen()], [day, { ...day, closed: false }])).toMatch("both closed and open");
    expect(hoursWrong([newOpen()], [day])).toBe("");
  });

  it("keeps the mark on a contact drivers see", () => {
    expect(contactsOf(contactRows(facility))).toEqual(facility.contacts);
    expect(contactsOf([{ ...newContact(), name: " Lee " }])).toEqual([{ name: "Lee" }]);
  });
});

describe("tips", () => {
  const tip = {
    topic: "overnight_parking",
    answer: "ask_first",
    text: null,
    place: null,
    status: "disputed",
    doubts: ["reported", "conflicting"],
  } as unknown as Tip;

  it("says a tip, and why to doubt it", () => {
    expect(tipTitle(tip)).toBe("Overnight parking: Ask first");
    expect(tipTitle({ topic: "hazard", answer: null })).toBe("Hazard");
    expect(tipDoubt(tip)).toBe("Disputed: reported out of date, drivers disagree");
    expect(tipDoubt({ status: "current", doubts: [] })).toBe("");
  });

  it("names who wrote a tip where the office is told", () => {
    const names = new Map([
      ["d1", "Ray Diaz"],
      ["d2", "Ana Cole"],
    ]);
    expect(writers({ driverId: "d1" }, names)).toBe("Ray Diaz");
    expect(writers({ driverId: null, onBehalfOf: ["d1", "d2"] }, names)).toBe("Ray Diaz and Ana Cole");
    expect(writers({}, names)).toBe("");
  });

  it("sends a new tip's own fields, and only what changed of an old one", () => {
    const was = tipDraft(tip);
    expect(tipBody({ ...was, text: " Ring first " })).toEqual({
      topic: "overnight_parking",
      answer: "ask_first",
      text: "Ring first",
    });
    expect(tipBody(was, was)).toEqual({});
    expect(tipBody({ ...was, answer: "", text: "Full by 6 pm" }, was)).toEqual({
      answer: null,
      text: "Full by 6 pm",
    });
  });

  it("is taken from those who were sent there, for a month after", () => {
    const now = Date.parse("2026-12-23T12:00:00Z");
    const trip = { dispatch: { dispatchedAt: "", dispatchedBy: "" }, completion: null, cancellation: null };
    const stop = { skipped: false, actualArrival: null, actualDeparture: null };
    const may = (t: object, s: object) =>
      mayTell({ ...trip, ...t } as never, { ...stop, ...s } as never, now);
    expect(may({}, {})).toBe(true);
    expect(may({ dispatch: null }, {})).toBe(false);
    expect(may({}, { skipped: true })).toBe(false);
    expect(may({}, { actualDeparture: "2026-11-24T12:00:00Z" })).toBe(true);
    expect(may({}, { actualDeparture: "2026-11-22T12:00:00Z" })).toBe(false);
  });
});
