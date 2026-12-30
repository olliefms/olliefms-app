import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { Item } from "../src/attention/attention.js";
import {
  changed,
  labelOf,
  lineOf,
  type Part,
  periodOf,
  ratios,
  share,
  short,
  sorted,
  togetherSays,
  trucksNow,
  unlisted,
} from "../src/home/model.js";
import type { Trip } from "../src/trips/model.js";

const item = (kind: string, urgency: string, n: number, facts = {}) =>
  ({ key: `${kind}${n}`, kind, urgency, section: "billing", facts }) as unknown as Item;
const some = (count: number, kind: string, urgency: string, facts = {}) =>
  Array.from({ length: count }, (_, n) => item(kind, urgency, n, facts));

it("lists what can't wait, a few of each kind, and says the rest in a line for each", () => {
  const items = [
    ...some(6, "trip_late", "now"),
    ...some(1, "trip_silent", "today"),
    ...some(3, "load_ready_to_invoice", "today", { amount: 100.5 }),
    ...some(2, "invoice_short_paid", "today", {}),
  ];
  const { now, rest } = sorted(items);
  expect(now.map(({ key }) => key)).toEqual(["trip_late0", "trip_late1", "trip_late2", "trip_late3"]);
  expect(rest.map(togetherSays)).toEqual([
    "2 more late trips",
    "1 trip with no recent contact",
    "3 loads ready to invoice",
    "2 short-paid invoices",
  ]);
  // A sum only where every one of them has one.
  expect(rest.map(({ amount }) => amount)).toEqual([undefined, undefined, 301.5, undefined]);
  expect(now.length + rest.reduce((sum, { count }) => sum + count, 0)).toBe(items.length);
});

it("leads straight to the one there is, and adds up expenses to review", () => {
  const paid = (n: number, facts: object) => ({
    ...item("expense_to_review", "today", n, facts),
    section: "expenses" as const,
    subject: { type: "expense" as const, id: `e${n}`, label: "parking" },
    related: [{ type: "driver" as const, id: "d", label: "Dan" }],
  });
  const one = paid(1, { category: "parking", vendor: null, cost: 21.5 }) as Item;
  const [alone] = sorted([one]).rest;
  expect(alone?.only).toBe(one);
  expect(labelOf(one)).toBe("Parking");
  expect(lineOf(one, new Map(), "2026-01-01", 0)).toMatchObject({
    to: "/expenses/e1",
    title: "Parking, $21.50",
    facts: ["Dan.", ""],
  });
  const other = paid(2, { category: "fuel", vendor: "Pilot", cost: 100 }) as Item;
  expect(labelOf(other)).toBe("Pilot");
  const [both] = sorted([one, other]).rest;
  expect(both).toMatchObject({ count: 2, amount: 121.5 });
  expect(both?.only).toBeUndefined();
  expect(both && togetherSays(both)).toBe("2 expenses to review");
});

it("counts what the figures lack and nobody is told of, by the company's own days", () => {
  const items = [
    item("load_rate_missing", "today", 1, { deliveredAt: "2026-01-08T03:00:00Z" }),
    item("load_rate_missing", "today", 2, { deliveredAt: "2026-01-09T03:00:00Z" }),
    item("trip_miles_missing", "soon", 3, { deliveredAt: "2026-01-02T03:00:00Z" }),
  ];
  const part = { from: "2026-01-01", to: "2026-01-07" };
  expect(unlisted(3, "load_rate_missing", items, part, "America/Chicago")).toBe(2);
  expect(unlisted(3, "load_rate_missing", items, part, "UTC")).toBe(3);
  expect(unlisted(1, "trip_miles_missing", items, part, "UTC")).toBe(0);
  expect(unlisted(undefined, "trip_miles_missing", items, part, "UTC")).toBe(0);
});

it("names a kind that a newer server has added", () => {
  expect(togetherSays({ kind: "something_new", section: "trips", count: 1, more: false })).toBe(
    "1 other to look at",
  );
});

it("counts each truck once, by the trip it is on", () => {
  const trip = (truck: string, status: string, arrived = false) =>
    ({
      truck: { id: truck },
      status,
      stops: [
        {
          id: "s",
          skipped: false,
          actualArrival: arrived ? "2026-01-01T00:00:00Z" : null,
          actualDeparture: null,
        },
      ],
    }) as unknown as Trip;
  const trucks = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, outOfService: id >= "e" }));
  expect(
    trucksNow(trucks, [
      trip("a", "in_transit"),
      trip("a", "planned"),
      trip("b", "in_transit", true),
      trip("c", "assigned"),
      // Out of service, though its trip isn't over.
      trip("f", "dispatched"),
      trip("sold", "in_transit"),
    ]),
  ).toEqual({ moving: 1, stopped: 1, planned: 1, free: 1, out: 2 });
});

it("works out rates only from what is there", () => {
  const on = { from: "2026-01-01", to: "2026-01-07" };
  const work = {
    trips: 1,
    tripsWithoutMiles: 0,
    loadedMiles: 900,
    emptyMiles: 100,
    pickups: { onTime: 3, of: 4 },
    deliveries: { onTime: 0, of: 0 },
  };
  const revenue = { total: 2500, loads: 1, loadsWithoutRevenue: 0 };
  expect(ratios({ ...on, work, revenue } as Part)).toEqual({
    miles: 1000,
    empty: 0.1,
    pickups: 0.75,
    deliveries: undefined,
    aMile: 2.5,
    costAMile: undefined,
  });
  expect(ratios({ ...on, revenue } as Part).aMile).toBeUndefined();
});

it("says how a figure changed, and nothing where there was none before", () => {
  expect(changed(110, 100)).toEqual({ up: true, by: "10%" });
  expect(changed(50, 100)).toEqual({ up: false, by: "50%" });
  expect(changed(100.1, 100)).toEqual({ up: null, by: "0%" });
  expect(changed(100, 0)).toBeUndefined();
  expect(changed(1000, 100)).toBeUndefined();
  expect(changed(undefined, 5)).toBeUndefined();
  expect(changed(0.96, 0.95, true)).toEqual({ up: true, by: "1 pt" });
  expect(changed(0.5, 0, true)).toEqual({ up: true, by: "50 pts" });
});

it("rounds a share to all or nothing only where it is", () => {
  expect([0, 0.001, 0.5, 0.995, 1].map(share)).toEqual(["0%", "1%", "50%", "99%", "100%"]);
});

it("knows the periods it offers, and shortens numbers", () => {
  expect(periodOf("91").days).toBe(91);
  expect(periodOf("5").days).toBe(28);
  expect(periodOf(null).days).toBe(28);
  expect([950, 12_400, 1_250_000].map(short)).toEqual(["950", "12.4K", "1.3M"]);
});

it("says each thing that waits for the office in its own words, and leads to it", () => {
  const office = (kind: string, section: string, facts: object, related: object[] = [], label = "Dan") =>
    ({
      ...item(kind, "today", 1, facts),
      section,
      subject: { type: "x", id: "s1", label },
      related,
    }) as unknown as Item;
  const said = (one: Item) => {
    const { to, title, tone, facts } = lineOf(one, new Map(), "2026-03-10", 0);
    return [to, title, tone, facts.filter(Boolean).join(" ")];
  };
  const period = { periodStart: "2026-03-01", periodEnd: "2026-03-07" };
  expect(said(office("settlement_to_approve", "driver_pay", { ...period, dueOn: "2026-03-08" }))).toEqual([
    "/driver-pay/statements/s1",
    "Dan: pay statement to review",
    "bad",
    expect.stringMatching(/^.*Mar 1.* to .*Mar 7.*\. Pay date was .*Mar 8.*\.$/),
  ]);
  expect(
    said(office("settlement_to_pay", "driver_pay", { ...period, dueOn: "2026-03-10", cost: 900 })),
  ).toEqual([
    "/driver-pay/statements/s1",
    "Dan: pay statement to pay, $900.00",
    "watch",
    expect.stringContaining("Pay date "),
  ]);
  const bonus = office(
    "bonus_to_review",
    "driver_pay",
    { ...period, cost: 50 },
    [{ type: "driver", label: "Eve" }],
    "Safe",
  );
  expect(said(bonus).slice(0, 2)).toEqual(["/driver-pay/bonuses", "Eve: bonus to review, $50.00"]);
  expect(
    said(
      office("bill_due", "accounting", { vendor: "Joe's", dueOn: "2026-03-08", cost: 60 }, [], "J-1"),
    ).slice(0, 3),
  ).toEqual(["/accounting/bills/s1", "Joe's bill late, $60.00", "bad"]);
  expect(said(office("bank_lines_to_match", "accounting", { lines: 1 }, [], "Checking")).slice(0, 2)).toEqual(
    ["/accounting/bank/s1", "Checking, 1 line"],
  );
  expect(said(office("trailer_to_check", "equipment", {}, [], "T9")).slice(0, 2)).toEqual([
    "/fleet/trailers/s1",
    "Trailer T9 added by a driver",
  ]);
  expect(said(office("tip_to_review", "facilities", { topic: "hazard" }, [], "Dock"))[0]).toBe("/facilities");
});

it("calls every kind the server has by its name", () => {
  const spec = readFileSync("node_modules/@olliefms/sdk/dist/generated/schema.d.ts", "utf8");
  const kinds = spec.match(/(?:"[a-z_]+" \| )*"trip_late"(?: \| "[a-z_]+")*/)?.[0] ?? "";
  const names = [...kinds.matchAll(/[a-z_]+/g)].map(([name]) => name as Item["kind"]);
  expect(names.length).toBeGreaterThan(20);
  for (const kind of names)
    expect(togetherSays({ kind, section: "trips", count: 2, more: false }), kind).not.toContain("others");
});
