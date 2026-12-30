import { describe, expect, it } from "vitest";
import type { Item } from "../src/attention/attention.js";
import { type CustomerDraft, customerPatch } from "../src/customers/CustomersSection.js";
import { clashes, rateEntries, type StopDraft, stopDraft, stopEntries } from "../src/loads/LoadForm.js";
import {
  candidateSays,
  candidates,
  driverSays,
  type Load,
  type LoadStop,
  likelyDriver,
  loadSays,
  loadStill,
  loadWords,
  phaseOf,
  tripWith,
} from "../src/loads/model.js";
import { filed } from "../src/loads/queries.js";
import type { Trip } from "../src/trips/model.js";

const NOW = Date.parse("2026-12-22T18:00:00Z");
const h = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();
const on = (came: number | null = null, left: number | null = null) => ({
  id: "t",
  tripNumber: "T-1",
  actualArrival: came === null ? null : h(came),
  actualDeparture: left === null ? null : h(left),
});
const stop = (id: string, city: string, at: number | null, trip: LoadStop["trip"] = null) =>
  ({
    id,
    type: id === "p" ? "pickup" : "delivery",
    facility: { id: city, name: `${city} dock`, city, state: "TX" },
    timezone: "America/Chicago",
    appointmentKind: at === null ? "to_schedule" : "appointment",
    appointmentStart: at === null ? null : h(at),
    appointmentEnd: null,
    reference: null,
    trip,
  }) as LoadStop;
const load = (stops: LoadStop[], more: Partial<Load> = {}) =>
  ({
    id: "l",
    loadNumber: "L-1",
    status: "open",
    kind: "freight",
    deliveredAt: null,
    stops,
    ...more,
  }) as Load;

describe("where a load stands", () => {
  it("goes by its own record and the trips on its stops", () => {
    expect(phaseOf(load([stop("p", "Dallas", 5), stop("d", "Waco", 9)]))).toBe("uncovered");
    expect(phaseOf(load([stop("p", "Dallas", 5, on()), stop("d", "Waco", 9)]))).toBe("uncovered");
    expect(phaseOf(load([stop("p", "Dallas", 5, on()), stop("d", "Waco", 9, on())]))).toBe("planned");
    expect(phaseOf(load([stop("p", "Dallas", -5, on(-5)), stop("d", "Waco", 9, on())]))).toBe("moving");
    expect(phaseOf(load([], { deliveredAt: h(-1) }))).toBe("delivered");
    // On the receiver's clock, not the reader's.
    const there = load([stop("p", "Waco", -9), stop("d", "Dallas", -2)], { deliveredAt: h(-1) });
    expect(loadSays(there, NOW).title).toBe("Delivered 11:00 am CST");
    expect(phaseOf(load([], { status: "invoiced", deliveredAt: h(-1) }))).toBe("invoiced");
    expect(phaseOf(load([], { kind: "administrative" }))).toBe("extra");
  });
  it("speaks of the stop that matters", () => {
    expect(loadSays(load([stop("p", "Dallas", 5), stop("d", "Waco", 9)]), NOW)).toEqual({
      title: "Picks up 5:00 pm CST",
      tone: "watch",
    });
    expect(loadSays(load([stop("p", "Dallas", -5, on(-5, -4)), stop("d", "Waco", -1, on())]), NOW)).toEqual({
      title: "Was due 11:00 am CST",
      tone: "bad",
    });
    const loose = {
      ...stop("d", "Waco", -1, on()),
      arrivalGrace: { minutes: 120, source: "customer" },
    } as LoadStop;
    expect(loadSays(load([stop("p", "Dallas", -5, on(-5, -4)), loose]), NOW).tone).toBe("watch");
    expect(loadSays(load([stop("p", "Dallas", null), stop("d", "Waco", 9)]), NOW).title).toBe(
      "Picks up, no appointment yet",
    );
  });
  it("drops an item the load has moved on from", () => {
    const item = (kind: Item["kind"], facts: object = {}) =>
      ({ kind, subject: { id: "l", label: "L-1" }, facts }) as unknown as Item;
    const bare = item("load_uncovered", { loadStopId: "p", stopType: "pickup", appointmentStart: h(5) });
    const waiting = load([stop("p", "Dallas", 5), stop("d", "Waco", 9)]);
    expect(loadStill(bare, waiting)).toBe(true);
    expect(loadWords(bare, waiting, NOW)).toEqual({
      title: "Dallas to Waco, pickup unassigned",
      tone: "watch",
      more: "The pickup is 5:00 pm CST.",
    });
    expect(loadStill(bare, load([stop("p", "Dallas", 5, on()), stop("d", "Waco", 9, on())]))).toBe(false);
    expect(loadStill(item("load_rate_missing"), load([], { rateTotal: 10 }))).toBe(false);
    expect(loadWords(item("load_papers_missing", { missingDocuments: ["pod", "bol"] })).title).toBe(
      "L-1 needs proof of delivery and bill of lading",
    );
  });
});

describe("trucks for a load", () => {
  const dallas = { lat: 32.86, lng: -96.93 };
  const waco = { lat: 31.55, lng: -97.15 };
  const elPaso = { lat: 31.76, lng: -106.49 };
  const run = (truck: string, from: number, to: number, city: string) =>
    ({
      id: truck + from,
      tripNumber: `T-${truck}`,
      status: "assigned",
      truck: { id: truck, unitNumber: truck },
      drivers: [],
      stops: [
        { id: "a", type: "pickup", name: "A", timezone: "America/Chicago", appointmentStart: h(from) },
        {
          id: "b",
          type: "delivery",
          name: city,
          facility: { id: city, city },
          timezone: "America/Chicago",
          appointmentStart: h(to),
        },
      ],
    }) as unknown as Trip;
  const rank = (trips: Trip[], ids: string[], places: [string, typeof waco][] = [["Waco", waco]]) =>
    candidates(
      { from: NOW + 5 * 3_600_000, to: NOW + 9 * 3_600_000, at: dallas },
      ids.map((id) => ({ id })),
      trips,
      new Map([
        ["far", elPaso],
        ["near", waco],
        ["late", waco],
      ]),
      new Map(places),
      NOW,
    );
  it("puts one free in time and near first, and one busy then last", () => {
    const ranked = rank(
      [run("busy", 4, 7, "Waco"), run("late", 1, 4.5, "Waco")],
      ["busy", "far", "late", "near"],
    );
    expect(ranked.map(({ truck, fits }) => [truck.id, fits])).toEqual([
      ["near", true],
      ["late", false],
      ["far", false],
      ["busy", false],
    ]);
    const says = ranked.map((c) => candidateSays(c, NOW + 5 * 3_600_000, NOW));
    expect(says[0]).toMatch(/^Free now, ~9\d mi away/);
    expect(says[1]).toMatch(/^Free 4:30 pm CST in Waco after T-late, ~9\d mi away .*, 30 min to get there$/);
    expect(says[3]).toBe("On T-busy at that time");
  });
  it("names who drove a truck last when nobody is seated in it", () => {
    const drivers = [{ id: "d", name: "Luis" }];
    const with_ = (trip: Trip) => ({ ...trip, drivers });
    const [after] = rank([with_(run("late", 1, 4.5, "Waco"))], ["late"]);
    const [busy] = rank([with_(run("busy", 4, 7, "Waco"))], ["busy"]);
    const [idle] = rank([], ["near"]);
    expect([after, busy, idle].map((c) => c && driverSays(c))).toEqual([
      "no driver seated (Luis on T-late)",
      "no driver seated (Luis on T-busy)",
      "no driver seated",
    ]);
    const truck = { id: "late", driverIds: [] as string[] };
    const offered = (c: typeof after, others: string[] = [], seats: string[] = []) =>
      c && likelyDriver({ ...c, truck: { ...truck, driverIds: seats } }, [{ driverIds: others }]);
    expect(offered(after)).toBe("d");
    // Seated in another truck by now, somebody else seated here, or taken by a trip at that time.
    expect(offered(after, ["d"])).toBeUndefined();
    expect(offered(after, [], ["e"])).toBeUndefined();
    expect(offered(busy)).toBeUndefined();
    const done = { ...with_(run("done", -9, -5, "Waco")), status: "delivered", deliveredAt: h(-5) } as Trip;
    const [rested] = rank([done], ["done"]);
    expect(rested && driverSays(rested)).toBe("no driver seated (Luis on T-done)");
    expect(offered(rested)).toBe("d");
  });
  it("doesn't call a truck free when nobody can say that it is", () => {
    const says = (c: Parameters<typeof candidateSays>[0] | undefined) =>
      c && candidateSays(c, NOW + 5 * 3_600_000, NOW);
    // Its last stop's place, or its own, isn't known.
    const [unread] = rank([run("late", 1, 2, "Waco")], ["late"], []);
    expect(unread?.fits).toBe(false);
    expect(says(unread)).toContain("distance unknown");
    // Due an hour ago and not there: free only once it could have come from where it is, or else unknown.
    const [overdue] = rank([run("far", -9, -1, "Waco")], ["far"]);
    expect(overdue?.free).toBeGreaterThan(NOW + 5 * 3_600_000);
    expect(overdue?.fits).toBe(false);
    expect(says(overdue)).toContain("after the pickup time");
    const [lost] = rank([run("silent", -9, -1, "Waco")], ["silent"]);
    expect(lost?.fits).toBe(false);
    expect(says(lost)).toBe("Late on T-silent, availability unknown");
    // A trip with no times could be any time.
    const untimed = { ...run("near", 0, 0, "Waco"), stops: [] } as unknown as Trip;
    const [vague] = rank([untimed], ["near"]);
    expect(vague?.fits).toBe(false);
    expect(says(vague)).toBe("On T-near, no times set");
    // Those not known to be free come after those that are, and before those that are too late.
    expect(
      rank([untimed, run("late", 1, 4.5, "Waco")], ["late", "near", "ok"]).map(({ truck }) => truck.id),
    ).toEqual(["near", "ok", "late"]);
  });
  it("isn't put off by work after the load", () => {
    expect(rank([run("near", 10, 14, "Waco")], ["near"])[0]?.fits).toBe(true);
  });
});

describe("a load's papers", () => {
  it("tells apart what is filed with a trip that can carry others", () => {
    const found = (id: string, ...links: [string, string][]) =>
      ({ id, links: links.map(([kind, to]) => ({ kind, id: to })) }) as Parameters<typeof filed>[1][number];
    const own = found("a", ["loadStop", "d"], ["trip", "t"]);
    const trips = found("b", ["trip", "t"]);
    const another = found("c", ["load", "other"], ["trip", "t"]);
    const it = load([stop("p", "Dallas", 5, on()), stop("d", "Waco", 9, on())]);
    expect(filed(it, [own, trips, another, own])).toEqual([
      { document: own },
      { document: trips, trip: "T-1" },
    ]);
  });
});

describe("what a form sends", () => {
  const was = [stopDraft(stop("p", "Dallas", 5)), stopDraft(stop("d", "Waco", 9))] as [StopDraft, StopDraft];
  it("sends no stops that are as they were", () => {
    expect(stopEntries([...was], was)).toBeUndefined();
  });
  it("names a kept stop and only what changed of it", () => {
    expect(stopEntries([{ ...was[0], reference: "PU 7" }, was[1]], was)).toEqual([
      { id: "p", reference: "PU 7" },
      { id: "d" },
    ]);
  });
  it("sends a grace by itself: strict, some, or the load's again", () => {
    expect(stopEntries([{ ...was[0], grace: "0" }, was[1]], was)?.[0]).toEqual({
      id: "p",
      arrivalGraceMinutes: 0,
    });
    const set = [{ ...was[0], grace: "60" }, was[1]];
    expect(stopEntries([...was], set)?.[0]).toEqual({ id: "p", arrivalGraceMinutes: null });
    const mine = load([], { arrivalGraceMinutes: null });
    expect(clashes({ arrivalGraceMinutes: 60 }, { ...mine, arrivalGraceMinutes: 0 }, mine)).toBe(true);
  });
  it("says the time again where the place changed, for it is on that place's clock", () => {
    expect(stopEntries([{ ...was[0], place: { id: "x", label: "X" } }, was[1]], was)?.[0]).toEqual({
      id: "p",
      facilityId: "x",
      label: null,
      appointmentKind: "appointment",
      appointmentStart: "2026-12-22T17:00",
      appointmentEnd: null,
    });
  });
  it("lets go of what belonged to the old kind of stop, and says a zone where the place has none", () => {
    expect(stopEntries([{ ...was[0], type: "delivery" }, was[1]], was)?.[0]).toEqual({
      id: "p",
      type: "delivery",
      serviceType: null,
    });
    const place = { id: "x", label: "X", zone: null };
    expect(stopEntries([{ ...was[0], place, zone: "America/Chicago" }, was[1]], was)?.[0]).toMatchObject({
      timezone: "America/Chicago",
      appointmentStart: "2026-12-22T17:00",
    });
  });
  it("finds what others changed only where it would be written over", () => {
    const mine = load([stop("p", "Dallas", 5)], { notes: "old", commodity: "Steel" });
    const theirs = { ...mine, notes: "The gate moved" };
    expect(clashes({ notes: "old, and mine" }, theirs, mine)).toBe(true);
    expect(clashes({ commodity: "Paper" }, theirs, mine)).toBe(false);
    expect(clashes({ stops: [] }, theirs, mine)).toBe(false);
    expect(clashes({ stops: [] }, load([stop("p", "Dallas", 6)]), mine)).toBe(true);
  });
  it("sends the list when one is taken out or moved", () => {
    expect(stopEntries([was[1]], was)).toEqual([{ id: "d" }]);
    expect(stopEntries([was[1], was[0]], was)).toEqual([{ id: "d" }, { id: "p" }]);
  });
  it("treats charges alike", () => {
    const line = { key: "r", id: "r", type: "linehaul" as const, description: "", amount: "100" };
    const lines = [line];
    expect(rateEntries([{ ...line, amount: "100.00" }], lines)).toBeUndefined();
    expect(
      rateEntries([...lines, { key: "n", type: "detention", description: "2 h", amount: "80" }], lines),
    ).toEqual([{ id: "r" }, { type: "detention", description: "2 h", amount: 80 }]);
  });
  it("sends a customer's address whole, and an emptied box as nothing", () => {
    const empty = Object.fromEntries(
      ["name", "phone", "invoiceEmails", "paymentTermsDays", "creditLimit", "arrivalGraceMinutes"]
        .concat(["mcNumber", "dotNumber", "notes"])
        .concat(["line1", "line2", "city", "state", "postalCode"])
        .concat(["legalName", "scac", "carrierPhone", "carrierEmail"])
        .concat([
          "carrierLine1",
          "carrierLine2",
          "carrierCity",
          "carrierState",
          "carrierPostalCode",
          "carrierCountry",
        ])
        .map((name) => [name, ""]),
    ) as unknown as CustomerDraft;
    const before = {
      ...empty,
      name: "A",
      phone: "1",
      line1: "1 Road",
      city: "Waco",
      state: "TX",
      country: "US",
    };
    expect(customerPatch({ ...before, phone: "", city: "Dallas", paymentTermsDays: "0" }, before)).toEqual({
      phone: null,
      paymentTermsDays: 0,
      billingAddress: {
        line1: "1 Road",
        line2: null,
        city: "Dallas",
        state: "TX",
        postalCode: null,
        country: "US",
      },
    });
    expect(customerPatch({ ...before, scac: "lrgr", carrierPhone: " " }, before)).toEqual({
      carrier: { scac: "lrgr" },
    });
    const based = { ...before, carrierLine1: "1 Main", carrierCity: "Waco", carrierState: "TX" };
    expect(customerPatch(before, { ...based, legalName: "A Inc." })).toEqual({
      carrier: { legalName: null, address: null },
    });
  });
});

describe("a trip whose load is canceled", () => {
  const of = (id: string, more: object = {}) => ({ load: { id }, ...more });
  const becomes = (...stops: object[]) => tripWith({ id: "mine" }, { stops } as unknown as Trip);
  const been = { actualArrival: h(-2), actualDeparture: h(-1) };
  it("goes with it when it carries nothing else and hasn't left a stop", () => {
    expect(becomes(of("mine"), of("mine"))).toBe("goes");
    expect(becomes(of("mine", { actualArrival: h(-1) }), of("mine"))).toBe("goes");
    expect(becomes({ load: null, skipped: true, ...been }, of("mine"))).toBe("goes");
  });
  it("stays when it carries another load, on a skipped stop too", () => {
    expect(becomes(of("mine"), of("other"))).toBe("carries more");
    expect(becomes(of("mine"), of("other", { skipped: true }))).toBe("carries more");
  });
  it("stays once it has left a stop, and keeps a load it has reached", () => {
    expect(becomes({ load: null, ...been }, of("mine"))).toBe("under way");
    expect(becomes(of("mine", been), of("mine"))).toBe("picked up");
    expect(becomes(of("mine", { actualArrival: h(-1) }), of("other"))).toBe("at its stop");
  });
});
