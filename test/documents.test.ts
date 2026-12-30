import { expect, it } from "vitest";
import {
  aboutOf,
  isLink,
  isRecentlyOwn,
  kindSays,
  pathOf,
  recordSays,
  tagsOf,
  typesFor,
} from "../src/documents/model.js";

const of = (kind: string, parentId: string | null = null) => pathOf({ kind, id: "1", parentId });

it("leads to the page of a record, or of what it is a part of", () => {
  expect(of("load")).toBe("/loads/1");
  expect(of("loadStop", "9")).toBe("/loads/9");
  expect(of("tripStop", "9")).toBe("/trips/9");
  expect(of("driver")).toBe("/fleet/drivers/1");
  expect(of("safetyRecord", "9")).toBe("/fleet/drivers/9");
  expect(of("bill", "vendor")).toBe("/accounting/bills/1");
  expect(of("factoringNotice", "9")).toBe("/customers/9");
  // An older server says nothing of the load a stop is on, and a newer one can know more kinds.
  expect(of("loadStop")).toBeUndefined();
  expect(of("carrierLease")).toBeUndefined();
});

it("names a record by its kind, except where its name says enough", () => {
  expect(recordSays({ kind: "load", name: "L-10507" })).toBe("Load L-10507");
  expect(recordSays({ kind: "driver", name: "Marcus Bell" })).toBe("Marcus Bell");
  expect(recordSays({ kind: "driver", name: null })).toBe("Driver");
  expect(recordSays({ kind: "lease", name: "lease LS-9" })).toBe("Lease LS-9");
  expect(recordSays({ kind: "allDrivers" })).toBe("All drivers");
  expect(kindSays("carrierLease")).toBe("Carrier lease");
});

it("goes by the links alone where the server names nothing", () => {
  const links = [{ kind: "load" as const, id: "1" }];
  expect(aboutOf({ links })).toEqual([{ kind: "load", id: "1", name: null, parentId: null }]);
  expect(aboutOf({ links, about: [] })).toEqual([]);
  expect(isLink({ links }, { kind: "load", id: "1" })).toBe(true);
  // A bill names its own paper: that isn't a link to take off here.
  expect(isLink({ links }, { kind: "bill", id: "1" })).toBe(false);
});

it("offers papers about money only to whoever sees rates, and Other last", () => {
  const all = typesFor(true);
  expect(all.at(-1)).toEqual(["other", "Other"]);
  expect(all).toContainEqual(["ifta", "IFTA"]);
  expect(all.length - typesFor(false).length).toBe(3);
  expect(typesFor(true, true)).toContainEqual(["lease_agreement", "Lease agreement"]);
  expect(typesFor(false, true).map(([type]) => type)).not.toContain("lease_agreement");
  expect(all.some(([type]) => type.startsWith("lease"))).toBe(false);
});

it("lets somebody take back their own paper for a day", () => {
  const document = { uploadedBy: "me", createdAt: "2026-12-30T00:00:00Z" };
  expect(isRecentlyOwn(document, "me", Date.parse("2026-12-30T23:00:00Z"))).toBe(true);
  expect(isRecentlyOwn(document, "me", Date.parse("2026-12-31T01:00:00Z"))).toBe(false);
  expect(isRecentlyOwn(document, "you", Date.parse("2026-12-30T01:00:00Z"))).toBe(false);
});

it("reads tags once each", () => expect(tagsOf(" Tax, 2290,, tax ")).toEqual(["tax", "2290"]));
