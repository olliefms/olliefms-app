import { describe, expect, it } from "vitest";
import { type Event, entryOf, historyOf } from "../src/history/model.js";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const TRIP = { kind: "trip" as const, clientId: "olliefms-app", invoices: true, billing: true, now: NOW };
const LOAD = { ...TRIP, kind: "load" as const };
const event = (type: string, payload: object = {}, more: Partial<Event> = {}) =>
  ({
    id: 1,
    occurredAt: "2026-12-22T17:00:00Z",
    type,
    entityKind: type.split(".")[0],
    entityId: "e1",
    actorKind: "user",
    actorId: "11111111-1111-4111-8111-11111111aaaa",
    actorName: "Ana Diaz",
    clientId: "olliefms-app",
    clientName: "OllieFMS",
    payload,
    ...more,
  }) as Event;
const updated = (kind: string, before: object, after: object, more: object = {}) =>
  event(`${kind}.updated`, { changed: Object.keys(after), before, after, ...more });
const stop = (id: string, more: object = {}) => ({
  id,
  name: `${id} dock`,
  label: null,
  facility: { id: `f${id}`, name: `${id} dock`, city: "Dallas", state: "TX" },
  timezone: "America/Chicago",
  actualArrival: null,
  actualDeparture: null,
  eta: null,
  notes: null,
  facilityIssues: [],
  ...more,
});

describe("history", () => {
  it("says of a paper who archived it, and what it was linked to and shared with", () => {
    const of = { ...TRIP, kind: "document" as const };
    expect(entryOf(event("document.archived", { type: "pod" }), of)).toMatchObject({
      title: "Archived",
      who: "Ana Diaz",
    });
    const change = updated(
      "document",
      { links: [{ kind: "load", id: "1" }], audience: [] },
      { links: [{ kind: "trip", id: "2" }], audience: [{ kind: "allDrivers" }] },
    );
    expect(entryOf(change, of)?.lines).toEqual([
      { label: "Link to trip added" },
      { label: "Link to load removed" },
      { label: "Sharing with all drivers added" },
    ]);
  });

  it("says what changed, from what to what", () => {
    expect(entryOf(updated("trip", { loadedMiles: 300 }, { loadedMiles: 460 }), TRIP)).toEqual({
      id: 1,
      at: "2026-12-22T17:00:00Z",
      who: "Ana Diaz",
      lines: [{ label: "Loaded miles", from: "300", to: "460" }],
    });
    expect(
      entryOf(
        updated("load", { rateItems: [] }, { rateItems: [{ id: "r", type: "linehaul", amount: 2400 }] }),
        LOAD,
      )?.lines,
    ).toEqual([{ label: "Line haul", from: "None", to: "$2,400.00" }]);
  });

  it("tells a trip's notes, which its driver reads, from a load's", () => {
    const notes = [{ notes: null }, { notes: "Call" }] as const;
    expect(entryOf(updated("trip", ...notes), TRIP)?.lines[0]?.label).toBe("Driver notes");
    expect(entryOf(updated("load", ...notes), LOAD)?.lines[0]?.label).toBe("Internal notes");
  });

  it("keeps a value the reader may not see out, and says that it changed", () => {
    const hidden = event("trip.updated", { changed: ["payRates", "driverId"], before: {}, after: {} });
    expect(entryOf(hidden, TRIP)?.lines).toEqual([
      { label: "Trip pay changed" },
      { label: "Drivers changed" },
    ]);
  });

  it("names a team once, and a driver by name", () => {
    const crew = (...names: string[]) => names.map((name) => ({ id: name, name }));
    const change = event("trip.updated", {
      changed: ["driverId", "coDriverId"],
      before: { driverId: [], coDriverId: [] },
      after: { driverId: crew("Ana", "Bo"), coDriverId: crew("Ana", "Bo") },
    });
    expect(entryOf(change, TRIP)?.lines).toEqual([{ label: "Drivers", from: "None", to: "Ana, Bo" }]);
  });

  it("says what happened to a trip as one thing", () => {
    const dispatch = updated(
      "trip",
      { status: "assigned", dispatch: null },
      { status: "dispatched", dispatch: { dispatchedAt: "x" } },
    );
    expect(entryOf(dispatch, TRIP)).toMatchObject({ title: "Dispatched", lines: [] });
    const cancel = updated(
      "load",
      { status: "open", cancellation: null },
      { status: "cancelled", cancellation: { reason: "customer_cancelled", note: "Call them" } },
    );
    expect(entryOf(cancel, LOAD)).toMatchObject({
      title: "Canceled",
      lines: [
        { label: "Reason", to: "Customer canceled" },
        { label: "Note", to: "Call them" },
      ],
    });
    const arrived = updated(
      "trip",
      { stops: [stop("A"), stop("B")] },
      { stops: [stop("A", { actualArrival: "2026-12-22T09:15:00-06:00" }), stop("B")] },
      { source: "geofence" },
    );
    expect(entryOf({ ...arrived, actorKind: "system", actorName: null }, TRIP)).toMatchObject({
      title: "Arrived at A dock, 9:15 am CST",
      who: "Geofence",
      lines: [],
    });
  });

  it("says which stop changed, was added, removed or moved", () => {
    const lines = (before: object[], after: object[]) =>
      entryOf(updated("trip", { stops: before }, { stops: after }), TRIP)?.lines;
    expect(lines([stop("A")], [stop("A", { notes: "Gate 4" }), stop("B")])).toEqual([
      { label: "A dock, stop notes", from: "None", to: "Gate 4" },
      { label: "B dock added" },
    ]);
    expect(lines([stop("A"), stop("B")], [stop("B")])).toEqual([{ label: "A dock removed" }]);
    expect(lines([stop("A"), stop("B")], [stop("B"), stop("A")])).toEqual([
      { label: "Stop order", from: "A dock, B dock", to: "B dock, A dock" },
    ]);
  });

  it("names a program that isn't this app, and what acted by itself", () => {
    const by = (more: Partial<Event>) => entryOf(event("trip.created", {}, more), TRIP);
    expect(by({})).not.toHaveProperty("through");
    expect(by({ clientId: "https://claude.ai/x", clientName: "Claude (claude.ai)" })?.through).toBe(
      "Claude (claude.ai)",
    );
    expect(by({ actorKind: "system", actorName: null })?.who).toBe("Automatic");
    expect(by({ actorKind: "device", actorName: "114" })?.who).toBe("Truck 114's tablet");
  });

  it("tells two people of one name apart", () => {
    const other = "22222222-2222-4222-8222-22222222bbbb";
    const said = historyOf(
      [event("trip.created"), event("trip.created", {}, { id: 2, actorId: other })],
      TRIP,
    );
    expect(said.map(({ who }) => who)).toEqual(["Ana Diaz (aaaa)", "Ana Diaz (bbbb)"]);
  });

  it("says what is filed under it, and an invoice only once", () => {
    expect(entryOf(event("document.created", { type: "pod" }), TRIP)?.title).toBe("Proof of delivery added");
    expect(
      entryOf(event("check_call.created", { status: "delayed", delayReason: "weather" }), TRIP),
    ).toMatchObject({
      title: "Check call: delayed",
      lines: [{ label: "Reason", to: "Weather" }],
    });
    expect(entryOf(event("invoice.created", { invoiceNumber: "INV-1" }), LOAD)).toMatchObject({
      title: "Invoice INV-1 added",
      to: "/billing/invoices/e1",
    });
    const billed = updated("load", { invoice: null }, { invoice: { invoiceNumber: "INV-1" } });
    expect(entryOf(billed, LOAD)).toBeUndefined();
    expect(entryOf(billed, { ...LOAD, invoices: false })?.lines).toEqual([
      { label: "Invoice", from: "None", to: "INV-1" },
    ]);
  });

  it("shows no money and no pay on a trip", () => {
    const said = (kind: string, before: object, after: object, reader = TRIP) =>
      entryOf(updated(kind, before, after), reader)?.lines;
    expect(said("trip", { payRates: { hourlyRate: 20 } }, { payRates: { hourlyRate: 25 } })).toEqual([
      { label: "Trip pay changed" },
    ]);
    expect(said("expense", { amount: 22 }, { amount: 12 })).toEqual([{ label: "Amount changed" }]);
    expect(said("expense", { unitPrice: 3.8999 }, { unitPrice: 3.9 }, LOAD as never)).toEqual([
      { label: "Unit price", from: "$3.8999", to: "$3.90" },
    ]);
  });

  it("shows ids and codes as neither, and leaves what somebody typed as it is", () => {
    const id = "11111111-1111-4111-8111-11111111aaaa";
    expect(entryOf(updated("expense", { documentIds: [] }, { documentIds: [id] }), LOAD)?.lines).toEqual([
      { label: "Documents changed" },
    ]);
    expect(
      entryOf(updated("load", { customerRef: null }, { customerRef: "2026-12-01" }), LOAD)?.lines,
    ).toEqual([{ label: "Customer reference", from: "None", to: "2026-12-01" }]);
  });

  it("doesn't say that rates changed when a load was billed", () => {
    const line = { id: "r", type: "linehaul", amount: 100, billedOn: null };
    const billed = updated("load", { rateItems: [line] }, { rateItems: [{ ...line, billedOn: "INV-2" }] });
    expect(entryOf(billed, LOAD)).toBeUndefined();
    const masked = event("load.updated", {
      changed: ["status", "invoice", "rateItems"],
      before: { status: "open", invoice: null },
      after: { status: "invoiced", invoice: { invoiceNumber: "INV-1" } },
    });
    expect(entryOf(masked, LOAD)?.lines).toEqual([{ label: "Status", from: "Open", to: "Invoiced" }]);
  });

  it("credits nobody with a trip that dispatched itself, and names a program it doesn't know", () => {
    const next = updated(
      "trip",
      { dispatch: null },
      { dispatch: { dispatchedAt: "x" } },
      { afterTrip: "T-1" },
    );
    expect(entryOf(next, TRIP)?.title).toBe("Dispatched automatically");
    expect(entryOf({ ...next, clientId: "x", clientName: null }, TRIP)?.through).toBe("another program");
  });

  it("gives each time on its own stop's clock", () => {
    const moved = updated(
      "load",
      { stops: [stop("A", { appointmentStart: "2026-12-23T08:00:00-06:00" })] },
      {
        stops: [
          stop("A", { appointmentStart: "2026-12-23T08:00:00-08:00", timezone: "America/Los_Angeles" }),
        ],
      },
    );
    expect(entryOf(moved, LOAD)?.lines).toEqual([
      { label: "A dock, appointment", from: "Wed, Dec 23, 8:00 am CST", to: "Wed, Dec 23, 8:00 am PST" },
    ]);
    const call = event("check_call.created", {
      status: "other",
      eta: "2026-12-22T21:00:00Z",
      tripStopId: "s",
    });
    expect(entryOf(call, { ...TRIP, zones: new Map([["s", "America/Chicago"]]) })).toMatchObject({
      title: "Check call",
      lines: [{ label: "ETA", to: "3:00 pm CST" }],
    });
  });

  it("keeps what was said when an expense came back, and why a ticket was voided", () => {
    const again = { resubmittedAt: "x", note: "Receipt attached" };
    expect(
      entryOf(
        updated(
          "expense",
          { status: "rejected", resubmission: null },
          { status: "submitted", resubmission: again },
        ),
        LOAD,
      ),
    ).toMatchObject({
      title: "Expense resubmitted",
      lines: [{ label: "Note", to: "Receipt attached" }],
    });
    const voided = event("scale_ticket.voided", {
      reason: "dup",
      changed: ["voided"],
      before: { voided: null },
      after: { voided: { reason: "dup" } },
    });
    expect(entryOf(voided, TRIP)).toMatchObject({
      title: "Scale ticket voided",
      lines: [{ label: "Reason", to: "dup" }],
    });
  });
});
