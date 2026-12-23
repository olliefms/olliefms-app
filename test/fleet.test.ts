import { describe, expect, it } from "vitest";
import {
  begun,
  boxesOf,
  changes,
  type Driver,
  draftOf,
  idle,
  type Trailer,
  type Truck,
} from "../src/fleet/model.js";
import { type Known, milesToTake, takeRoad } from "../src/trips/Miles.js";
import type { Trip } from "../src/trips/model.js";
import {
  type Crew,
  crewChanges,
  present,
  stopDrafts,
  type TripStopDraft,
  tripClashes,
  tripStopEntries,
  withTruck,
} from "../src/trips/TripForm.js";

const boxes = boxesOf("driver");
const driver = {
  id: "d",
  name: "Ana Ruiz",
  phone: "555-0100",
  cdlEndorsements: ["H", "N"],
  hasPet: false,
  emergencyContact: { name: "Leo", phone: "555-0111", relationship: null },
  mailingAddress: null,
} as unknown as Driver;

describe("a form's changes", () => {
  const was = draftOf(boxes, driver);
  it("are nothing when nothing changed", () => {
    expect(changes(boxes, was, was)).toEqual({});
    // The country a form starts on is no change by itself.
    expect(changes(boxes, { ...was, "mailingAddress.country": "US" }, was)).toEqual({});
  });
  it("are only the boxes that changed, as the server takes them", () => {
    expect(changes(boxes, { ...was, phone: " ", hasPet: "yes", cdlEndorsements: "" }, was)).toEqual({
      phone: null,
      hasPet: true,
      cdlEndorsements: [],
    });
  });
  it("send a part that is saved whole, whole", () => {
    expect(changes(boxes, { ...was, "emergencyContact.phone": "555-0112" }, was)).toEqual({
      emergencyContact: { name: "Leo", phone: "555-0112", relationship: null },
    });
    const none = { ...was, "emergencyContact.name": "", "emergencyContact.phone": "" };
    expect(changes(boxes, none, was)).toEqual({ emergencyContact: null });
    expect(begun(none, "emergencyContact")).toBe(false);
  });
});

it("the first page finds who sits idle and what stands empty", () => {
  const truck = (id: string, more: object) =>
    ({ id, unitNumber: id, driverIds: [], trailerIds: [], outOfService: false, ...more }) as unknown as Truck;
  const person = (id: string, more: object) =>
    ({ id, name: id, truckId: null, archived: false, terminatedOn: null, ...more }) as unknown as Driver;
  const trailer = (id: string, more: object) =>
    ({
      id,
      unitNumber: id,
      truckId: null,
      outOfService: false,
      needsReview: false,
      ...more,
    }) as unknown as Trailer;
  const found = idle(
    [truck("empty", {}), truck("crewed", { driverIds: ["b"] }), truck("broken", { outOfService: true })],
    [trailer("dropped", {}), trailer("hooked", { truckId: "crewed" }), trailer("new", { needsReview: true })],
    [person("a", {}), person("b", { truckId: "crewed" }), person("gone", { terminatedOn: "2026-12-01" })],
    "2026-12-22",
  );
  expect(found.empty.map(({ id }) => id)).toEqual(["empty"]);
  expect(found.walking.map(({ id }) => id)).toEqual(["a"]);
  expect(found.off.map(({ unit }) => unit.id)).toEqual(["broken"]);
  expect(found.dropped.map(({ id }) => id)).toEqual(["dropped", "new"]);
  expect(found.unchecked.map(({ id }) => id)).toEqual(["new"]);
});

const stop = (id: string, more: object = {}) => ({
  id,
  type: "fuel",
  name: "Truck stop",
  label: null,
  facility: { id: `f-${id}`, name: "Truck stop", city: "Texarkana", state: "AR" },
  timezone: "America/Chicago",
  appointmentStart: "2026-12-22T09:00:00-06:00",
  appointmentEnd: null,
  load: null,
  notes: null,
  actualArrival: null,
  ...more,
});
const trip = (stops: object[], more: object = {}) =>
  ({
    truck: null,
    drivers: [],
    trailers: [],
    tripNumber: "TR-1",
    previousTripId: null,
    loadedMiles: null,
    deadheadMiles: null,
    notes: null,
    stops,
    ...more,
  }) as unknown as Trip;

describe("a trip's stops", () => {
  const mine = trip([
    stop("p", {
      type: "pickup",
      load: { id: "l", loadNumber: "LD-1" },
      actualArrival: "2026-12-22T08:00:00-06:00",
    }),
    stop("f"),
  ]);
  const was = stopDrafts(mine);
  const [pickup, fuel] = was as [TripStopDraft, TripStopDraft];
  it("aren't sent when they are as they were", () => expect(tripStopEntries([...was], was)).toBeUndefined());
  it("are sent whole when one is new, moved or gone", () => {
    expect(tripStopEntries([pickup], was)).toEqual([{ id: "p" }]);
    expect(tripStopEntries([fuel, pickup], was)).toEqual([{ id: "f" }, { id: "p" }]);
    const planned = {
      ...fuel,
      key: "n",
      load: { stopId: "ls", number: "LD-2", says: "" },
      start: "",
      end: "",
    };
    const { id: _, ...fresh } = planned;
    expect(tripStopEntries([...was, fresh], was)?.[2]).toEqual({ loadStopId: "ls" });
  });
  it("say a time again when the place changed, as it is on that place's clock", () => {
    const place = { id: "x", label: "Elsewhere" };
    expect(tripStopEntries([pickup, { ...fuel, place }], was)?.[1]).toEqual({
      id: "f",
      facilityId: "x",
      appointmentStart: "2026-12-22T09:00",
      appointmentEnd: null,
    });
  });
  it("lose the name for a spot when they move from it", () => {
    const named = stopDrafts(trip([stop("f", { label: "Pump 4" })]));
    const [pump] = named as [TripStopDraft];
    const place = { id: "x", label: "Elsewhere" };
    expect(tripStopEntries([{ ...pump, place }], named)?.[0]).toMatchObject({ facilityId: "x", label: null });
  });
  it("clear both times with the first", () =>
    expect(tripStopEntries([pickup, { ...fuel, start: "", end: "2026-12-22T10:00" }], was)?.[1]).toEqual({
      id: "f",
      appointmentStart: null,
      appointmentEnd: null,
    }));
  it("keep what was reached in its place", () => expect(was.map(({ past }) => past)).toEqual([true, false]));
  it("clash only with another change to the plan, not with the truck's progress", () => {
    const further = trip([stop("p", { type: "pickup", eta: "2026-12-22T09:30:00-06:00" }), stop("f")]);
    expect(tripClashes({ stops: [] }, further, mine)).toBe(false);
    expect(tripClashes({ stops: [] }, trip([stop("p", { type: "pickup" })]), mine)).toBe(true);
    expect(tripClashes({ driverId: "a" }, trip([], { drivers: [{ id: "b" }] }), trip([]))).toBe(true);
    // The driver hooked another while the form was open.
    const with_ = (id: string) => trip([], { trailers: [{ id }], trailersFollowTruck: true });
    const kept = (id: string) => ({ trailerIds: [id], trailersFollowTruck: false });
    expect(tripClashes(kept("t1"), with_("t3"), with_("t1"))).toBe(true);
    expect(tripClashes(kept("t3"), with_("t3"), with_("t1"))).toBe(false);
    expect(tripClashes({ notes: "x" }, with_("t3"), with_("t1"))).toBe(false);
    expect(tripClashes({ notes: "x" }, trip([], { drivers: [{ id: "b" }] }), trip([]))).toBe(false);
  });
});

describe("a trip's crew", () => {
  const truck = (id: string, driverIds: string[], trailerIds: string[]) =>
    ({ id, driverIds, trailerIds }) as unknown as Truck;
  const one = truck("1", ["ana"], ["t1"]);
  const two = truck("2", ["ben", "cy"], []);
  const none: Crew = { truckId: "", driverIds: [], trailerIds: [], follows: false };
  it("comes with the truck, unless somebody else was chosen", () => {
    const first = withTruck(none, one, undefined);
    expect(first).toEqual({ truckId: "1", driverIds: ["ana"], trailerIds: ["t1"], follows: true });
    expect(withTruck(first, two, one)).toEqual({
      truckId: "2",
      driverIds: ["ben", "cy"],
      trailerIds: [],
      follows: true,
    });
    expect(withTruck({ ...first, driverIds: ["dee"] }, two, one).driverIds).toEqual(["dee"]);
  });
  it("leaves out who is still seated but gone", () =>
    expect(withTruck(none, present(two, [{ id: "ben" }]), undefined).driverIds).toEqual(["cy"]));
  it("is said in full with a new truck, so that the server fills nothing in", () => {
    expect(crewChanges({ ...none, truckId: "1" }, none)).toEqual({
      truckId: "1",
      driverId: null,
      coDriverId: null,
      trailerIds: [],
      trailersFollowTruck: false,
    });
    expect(crewChanges(none, none)).toEqual({});
  });
  it("keeps picked trailers, and those of a truck that is replaced under way", () => {
    const picked = { ...withTruck(none, one, undefined), trailerIds: ["t9"], follows: false };
    expect(withTruck(picked, two, one)).toMatchObject({ trailerIds: ["t9"], follows: false });
    expect(withTruck(withTruck(none, one, undefined), two, one, true)).toMatchObject({
      trailerIds: ["t1"],
      follows: false,
    });
  });
  it("names trailers only where they were picked", () => {
    const first = withTruck(none, one, undefined);
    expect(crewChanges(first, none)).toMatchObject({ trailersFollowTruck: true });
    expect(crewChanges(first, none)).not.toHaveProperty("trailerIds");
    // The truck pulls another since.
    expect(crewChanges({ ...first, trailerIds: ["t2"] }, first)).toEqual({});
    expect(crewChanges({ ...first, follows: false }, first)).toEqual({
      trailerIds: ["t1"],
      trailersFollowTruck: false,
    });
    expect(crewChanges(first, { ...first, follows: false })).toEqual({ trailersFollowTruck: true });
  });
});

it("suggested miles are taken only where somebody should look at them", () => {
  const with_ = (
    loaded: number | null,
    deadhead: number | null,
    review: "incomplete" | "differs" | "empty" | null = "differs",
    more = {},
  ) =>
    trip([], {
      loadedMiles: 300,
      loadedMilesSource: "entered",
      suggestedMiles: { loaded, deadhead, status: "ready", issues: [], legs: [], review },
      ...more,
    });
  // What nobody entered is filled in at once; what somebody did is replaced only by itself.
  expect(milesToTake(with_(412.5, 30))).toEqual({
    fill: { deadheadMiles: 30 },
    replace: [{ loadedMiles: 412.5 }],
  });
  // A few miles apart is only another way of counting, and with nothing to look at nothing is offered.
  expect(milesToTake(with_(310, null))).toEqual({ fill: {}, replace: [] });
  expect(milesToTake(with_(412.5, null, null))).toEqual({ fill: {}, replace: [] });
  // Missing miles come first in what the server says of a trip, and must not hide the others.
  expect(milesToTake(with_(412.5, null, "incomplete")).replace).toEqual([{ loadedMiles: 412.5 }]);
  // Calculated miles are the road's already, whatever the moment shows.
  expect(milesToTake(with_(412.5, null, "differs", { loadedMilesSource: "calculated" }))).toEqual({
    fill: {},
    replace: [],
  });
  expect(milesToTake(trip([]))).toEqual({ fill: {}, replace: [] });
});

describe("taking the road's miles", () => {
  type Answer = Known<"miles">;
  const run = async (answers: (Answer | Error)[]) => {
    const sent: unknown[] = [];
    const update = async (body: object, step: string): Promise<Answer> => {
      sent.push([body, step]);
      const answer = answers[sent.length - 1];
      if (!answer || answer instanceof Error) throw answer ?? new Error("asked too often");
      return answer;
    };
    const end = await takeRoad(["miles"], update, (answer) => answer).catch((e: Error) => e.message);
    return { sent, end };
  };
  const at = (miles: number | null, road: number | null): Answer => ({ miles: { miles, road } });
  it("leaves them to the server where it fills them in", async () => {
    expect((await run([at(452, 452)])).sent).toEqual([[{ miles: null }, ""]]);
  });
  it("enters them where it doesn't, as they are now", async () => {
    expect((await run([at(null, 480), at(480, 480)])).sent).toEqual([
      [{ miles: null }, ""],
      [{ miles: 480 }, "-enter"],
    ]);
  });
  it("enters nothing while the road is still being worked out", async () => {
    expect((await run([at(null, null)])).sent).toHaveLength(1);
  });
  it("says that the old ones are gone where the new ones aren't saved", async () => {
    expect((await run([at(null, 452), new Error("offline")])).end).toContain("old miles were cleared");
  });
});
