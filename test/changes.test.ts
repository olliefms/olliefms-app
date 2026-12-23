import { expect, it } from "vitest";
import { type Item, stillTrue, tripWords } from "../src/attention/attention.js";
import { changeLine, type TripChange } from "../src/trips/changes.js";
import type { Trip } from "../src/trips/model.js";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const zones = new Map([["s", "America/Chicago"]]);
const text = (words: string) => ({
  text: words,
  start: null,
  end: null,
  timezone: null,
  appointmentKind: null,
});
const time = (
  start: string | null,
  end: string | null = null,
  kind: "appointment" | "fcfs" = "appointment",
) => ({
  text: null,
  start,
  end,
  timezone: null as string | null,
  appointmentKind: kind,
});
const change = (
  what: TripChange["what"],
  was: TripChange["was"],
  now: TripChange["now"],
  stopId = "s",
  stopType: TripChange["stopType"] = null,
) => changeLine({ what, stopId, stopName: "Halvorsen Grain", stopType, was, now }, zones, NOW);

it("gives an appointment old beside new, on the stop's clock", () => {
  expect(
    change(
      "appointment",
      time("2026-12-22T14:00:00-06:00"),
      time("2026-12-23T08:00:00-06:00", "2026-12-23T10:00:00-06:00"),
    ),
  ).toEqual({
    label: "Halvorsen Grain, appointment",
    from: "2:00 pm CST",
    to: "Wed, Dec 23, 8:00 am CST to 10:00 am CST",
  });
  expect(change("appointment", time(null), time("2026-12-23T08:00:00-06:00", null, "fcfs"))).toMatchObject({
    from: "Not scheduled",
    to: "First come, first served, Wed, Dec 23, 8:00 am CST",
  });
});

it("keeps the old time on the old clock when a stop moves to another zone", () => {
  expect(
    change("appointment", time("2026-12-23T08:00:00-05:00"), time("2026-12-23T07:00:00-06:00")),
  ).toMatchObject({ from: "Wed, Dec 23, 8:00 am UTC-5", to: "Wed, Dec 23, 7:00 am CST" });
});

it("names each time's own clock where the server gives it", () => {
  expect(
    change(
      "appointment",
      { ...time("2026-12-23T08:00:00-07:00"), timezone: "America/Denver" },
      { ...time("2026-12-23T07:00:00-06:00"), timezone: "America/Chicago" },
    ),
  ).toMatchObject({ from: "Wed, Dec 23, 8:00 am MST", to: "Wed, Dec 23, 7:00 am CST" });
});

it("says what kind of stop came or went", () => {
  expect(change("stop_removed", text("Dock 4"), null, "x", "pickup")).toEqual({
    label: "Pickup at Halvorsen Grain removed",
    to: "Dock 4",
  });
  expect(change("stop_added", null, text("Dock 4"), "x", "delivery")).toMatchObject({
    label: "Delivery at Halvorsen Grain added",
  });
  expect(change("stop_removed", text("Dock 4"), null, "x", "waypoint")).toEqual({
    label: "Halvorsen Grain removed",
    to: "Dock 4",
  });
});

it("reads the clock of a stop whose zone isn't known", () => {
  expect(
    change(
      "stop_added",
      null,
      { ...time("2026-12-23T08:00:00-05:00", "2026-12-23T22:30:00-05:00"), text: "Dock 4, Macon, GA" },
      "x",
    ),
  ).toEqual({ label: "Halvorsen Grain added", to: "Dock 4, Macon, GA, Wed, Dec 23, 8:00 am to 10:30 pm" });
});

it.each<[TripChange["what"], TripChange["was"], TripChange["now"], string, string]>([
  ["service_type", text("live_load"), text("drop_and_hook"), "Live load", "Drop and hook"],
  ["hazmat", text("no"), text("yes"), "No", "Yes"],
  ["reference", null, text("PU 88"), "None", "PU 88"],
  ["stop_order", text("A\nB"), text("B\nA"), "A, B", "B, A"],
])("says %s in words", (what, was, now, from, to) => {
  expect(change(what, was, now)).toMatchObject({ from, to });
});

it("says where and when a removed stop was", () => {
  expect(change("stop_removed", null, null)).toEqual({ label: "Halvorsen Grain removed" });
  expect(
    change(
      "stop_removed",
      { ...time("2026-12-23T08:00:00-07:00"), text: "Dock 4", timezone: "America/Denver" },
      null,
    ),
  ).toEqual({ label: "Halvorsen Grain removed", to: "Dock 4, Wed, Dec 23, 8:00 am MST" });
});

const item = {
  kind: "trip_unconfirmed",
  urgency: "now",
  subject: { id: "t" },
  related: [{ type: "driver", id: "d", label: "Marcus Bell" }],
  facts: { toConfirm: "cancelled", minutesWaiting: 25 },
} as unknown as Item;

it("asks for the driver who hasn't confirmed, though the trip is over, until they have", () => {
  expect(tripWords(item, undefined, NOW)).toEqual({
    title: "Marcus Bell hasn't confirmed that it was canceled",
    tone: "bad",
    more: "Waiting 25 min.",
  });
  const trip = (waiting: unknown) =>
    ({ status: "cancelled", confirmations: [{ driver: { id: "d" }, waiting }] }) as unknown as Trip;
  expect(stillTrue(item, trip({ what: "cancelled" }))).toBe(true);
  expect(stillTrue(item, trip(null))).toBe(false);
});
