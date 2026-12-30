import { OllieApiError } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { allowed, can, featureSays, isRecord, offAt, offers } from "../src/features/model.js";
import {
  along,
  type Feature,
  forgetOff,
  leftIn,
  listOf,
  thenSays,
  whyNot,
} from "../src/features/switching.js";
import { kindsOf } from "../src/notices/model.js";
import { sectionsFor, sectionsWithPast } from "../src/sections.js";
import { rulesOf } from "../src/settings/model.js";
import { tabletHas } from "../src/settings/tablets.js";

const ALL = [
  "loads:read",
  "loads:invoice",
  "receivables:read",
  "compliance:read",
  "maintenance:read",
  "driver-settlements:read",
];
const me = (features?: string[]) => ({ scopes: ALL, scopePrefix: "", ...(features ? { features } : {}) });
const EVERYTHING = ["invoicing", "receivables", "driver_pay", "maintenance", "inspections", "compliance"];
const without = (...off: string[]) => me(EVERYTHING.filter((one) => !off.includes(one)));

it("takes everything as on from a server that says nothing of features", () => {
  expect(can(me(), "invoices.create")).toBe(true);
  expect(offAt(me(), "/billing")).toBeUndefined();
});

it("leaves out what a feature that is off has, its reads too", () => {
  const off = without("invoicing", "receivables");
  expect(can(off, "invoices.create")).toBe(false);
  expect(can(off, "invoices.list")).toBe(false);
  expect(can(off, "loads.list")).toBe(true);
  expect(allowed(off, "invoices.create")).toBe(true);
});

it("among old records offers reading them, and taking something back, but no other change", () => {
  const off = without("invoicing", "receivables");
  expect(offers(off, "invoices.get", true)).toBe(true);
  expect(offers(off, "invoices.void", true)).toBe(true);
  expect(offers(off, "invoices.send", true)).toBe(false);
  expect(offers({ ...off, scopes: ["loads:read"] }, "invoices.void", true)).toBe(false);
});

it("has no section for a feature that is off, whose old records still open", () => {
  const ids = (who: ReturnType<typeof me>, of = sectionsFor) => of(who).map(({ id }) => id);
  const off = without("invoicing", "receivables", "driver_pay", "maintenance", "inspections");
  expect(ids(me())).toEqual(expect.arrayContaining(["billing", "maintenance", "driver-pay"]));
  expect(ids(off)).not.toEqual(expect.arrayContaining(["billing"]));
  expect(ids(off)).not.toContain("maintenance");
  expect(ids(off)).not.toContain("driver-pay");
  expect(ids(off, sectionsWithPast)).toEqual(ids(me()));
});

it("keeps Compliance for licenses and registrations when permits are off", () => {
  const who = { ...without("compliance"), scopes: [...ALL, "assets:read"] };
  expect(sectionsFor(who).map(({ id }) => id)).toContain("compliance");
  expect(offAt(without("compliance"), "/compliance")).toBeUndefined();
  expect(offAt(without("compliance"), "/compliance/all")).toBe("compliance");
  expect(offAt(without("compliance"), "/compliance/leases/1")).toBe("compliance");
  expect(offAt(without("compliance"), "/compliance/carriers/1")).toBe("compliance");
});

it("knows which feature a page belongs to", () => {
  const off = me([]);
  expect(offAt(off, "/billing")).toBe("invoicing");
  expect(offAt(off, "/billing/payments/new")).toBe("receivables");
  expect(offAt(off, "/maintenance/inspections")).toBe("inspections");
  expect(offAt(off, "/maintenance-other")).toBeUndefined();
  expect(offAt(off, "/trips")).toBeUndefined();
});

it("tells a record's address from a list's or a form's", () => {
  const id = "01a2a3d3-1e89-7185-90e1-52ca54efdf35";
  expect(isRecord(`/billing/invoices/${id}`)).toBe(true);
  expect(isRecord("/fuel-tax/returns/2026-Q3")).toBe(true);
  expect(isRecord("/billing/invoices/new")).toBe(false);
  expect(isRecord(`/accounting/bills/${id}/edit`)).toBe(false);
});

const feature = (name: string, needs: string[] = [], neededBy: string[] = [], on = true): Feature => ({
  name,
  summary: name,
  on,
  offSince: null,
  needs,
  neededBy,
  unfinished: [],
});
const chain = (on: boolean) => [
  feature("invoicing", [], ["receivables", "accounting"], on),
  feature("receivables", ["invoicing"], ["factoring"], on),
  feature("factoring", ["receivables"], [], on),
  feature("accounting", ["invoicing"], [], on),
  feature("tracking", [], [], on),
];
const names = (features: Feature[]) => features.map(({ name }) => name);

it("switches along what needs a feature, or what it needs, however far", () => {
  const on = chain(true);
  expect(names(along(on, on[0] as Feature))).toEqual(["receivables", "factoring", "accounting"]);
  expect(along(on, on[2] as Feature)).toEqual([]);
  const off = chain(false);
  expect(names(along(off, off[2] as Feature))).toEqual(["invoicing", "receivables"]);
  // What is that way already isn't named.
  const some = on.map((one) => (one.name === "accounting" ? { ...one, on: false } : one));
  expect(names(along(some, some[0] as Feature))).toEqual(["receivables", "factoring"]);
});

it("says what is unfinished, each thing once", () => {
  const left = (name: string, what: string, count: number) => ({
    ...feature(name),
    unfinished: [{ what, count }],
  });
  expect(
    leftIn([
      left("invoicing", "invoices_unpaid", 1200),
      left("receivables", "invoices_unpaid", 1200),
      left("accounting", "bills_unpaid", 1),
      left("newer", "things_open", 2),
    ]),
  ).toEqual(["1,200 unpaid invoices", "1 unpaid bill", "2 things open"]);
  expect(thenSays([feature("expenses"), feature("constructor")])).toEqual([]);
  expect(listOf(["A", "B", "C"])).toBe("A, B and C");
  expect(featureSays("newer_thing")).toBe("Newer thing");
});

it("explains why a switch was turned down", () => {
  const no = (code: string) =>
    new OllieApiError("settings.features.update", 409, {
      type: `https://olliefms.org/problems/${code}`,
      title: "Conflict",
    });
  expect(whyNot(no("feature-in-use"), [])).toMatch(/direct billing/);
  expect(whyNot(no("feature-needed"), [feature("factoring")])).toMatch(
    /^Factoring: a related feature was just changed/,
  );
});

it("has no notification choices, fleet rules or tablet features of one that is off", () => {
  const off = without("maintenance", "inspections");
  const on = (feature?: string) => !feature || off.features?.includes(feature) === true;
  const choice = (type: string) =>
    ({ type, inApp: true, push: true, webhook: false }) as Parameters<typeof kindsOf>[0][number];
  const types = kindsOf(
    ["maintenance.due", "maintenance.inspection_defects", "compliance.expiring", "trip.changed"].map(choice),
    on,
  ).flatMap(([, kinds]) => kinds.map(({ type }) => type));
  expect(types.sort()).toEqual(["compliance.expiring", "trip.changed"]);
  const setting = (name: string) => ({ name, summary: name, own: null, server: "1", effective: "1" });
  const rules = [setting("HOS_CYCLE"), setting("GEOFENCE")] as Parameters<typeof rulesOf>[0];
  expect(rulesOf(rules, on).map(({ title }) => title)).toEqual(["Arrivals and departures"]);
  expect(tabletHas(off, "defects")).toBe(false);
  expect(tabletHas(off, "trip")).toBe(true);
});

it("drops Compliance with permits off for somebody who sees no driver, truck or trailer", () => {
  const who = { ...without("compliance"), scopes: ["compliance:read"] };
  expect(sectionsFor(who).map(({ id }) => id)).not.toContain("compliance");
});

it("forgets old hours plans and tips once their feature is off", () => {
  const queries = new QueryClient();
  const keys = [["plans", "1"], ["hours"], ["tips", "trip", "1"], ["trips", "open"]];
  for (const key of keys) queries.setQueryData(key, []);
  forgetOff(queries, me());
  expect(queries.getQueryData(["plans", "1"])).toBeDefined();
  forgetOff(queries, me(["hours_of_service"]));
  expect(queries.getQueryData(["plans", "1"])).toBeDefined();
  expect(queries.getQueryData(["tips", "trip", "1"])).toBeUndefined();
  forgetOff(queries, me([]));
  expect(keys.map((key) => queries.getQueryData(key))).toEqual([undefined, undefined, undefined, []]);
});

it("leaves the days for expirations among the rules when maintenance is off", () => {
  const settings = ["MAINTENANCE_DUE_SOON_DAYS", "COMPLIANCE_NOTICE_DAYS"].map((name) => ({ name }));
  const groups = rulesOf(settings as never, (feature) => feature !== "maintenance");
  expect(groups.flatMap(({ rows }) => rows.map(({ setting }) => setting.name))).toEqual([
    "COMPLIANCE_NOTICE_DAYS",
  ]);
});
