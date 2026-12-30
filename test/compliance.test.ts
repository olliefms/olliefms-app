import { describe, expect, it } from "vitest";
import type { Item } from "../src/attention/attention.js";
import { addressSays, carriersOf, type Lease, trucksOn } from "../src/compliance/carriers.js";
import {
  type ComplianceRecord,
  complianceWords,
  type Driver,
  leftSays,
  monthAfter,
  papersOf,
  running,
  type Trailer,
  type Truck,
  yearAhead,
} from "../src/compliance/model.js";
import { recordPatch } from "../src/compliance/RecordForm.js";

const TODAY = "2026-12-22";
const record = (more: object) =>
  ({
    id: "r1",
    label: "UCR registration",
    status: "active",
    archived: false,
    renewedById: null,
    tripId: null,
    expiresOn: "2026-12-31",
    holder: { kind: "company", id: null, label: "Company" },
    ...more,
  }) as ComplianceRecord;
const driver = (more: object) =>
  ({
    id: "d1",
    name: "Ruben Ortega",
    terminatedOn: null,
    medicalCardExpiresOn: "2026-12-31",
    licenseExpiresOn: null,
    ...more,
  }) as Driver;
const truck = {
  id: "t1",
  unitNumber: "121",
  inspectionDueOn: null,
  registrationExpiresOn: "2027-02-11",
} as Truck;

describe("what runs out", () => {
  it("gathers dates from records, drivers and equipment, the soonest first", () => {
    const papers = papersOf({ records: [record({})], drivers: [driver({})], trucks: [truck] }, TODAY);
    expect(running(papers).map(({ holder, what }) => `${holder.name}: ${what}`)).toEqual([
      "Ruben Ortega: Medical card",
      "Company: UCR registration",
      "Truck 121: Registration",
    ]);
    expect(papers.filter(({ on }) => on === undefined).map(({ what }) => what)).toEqual([
      "Commercial license",
      "Annual inspection",
    ]);
  });
  it("leaves out what nobody has to renew", () => {
    const gone = [
      record({ status: "renewed" }),
      record({ archived: true, status: "archived" }),
      record({ renewedById: "r2" }),
      record({ holder: { kind: "truck", id: "sold", label: "Truck 9" } }),
      record({ holder: { kind: "driver", id: "d1", label: "Ruben Ortega" } }),
      record({ tripId: "t", status: "expired" }),
    ];
    const others = { id: "x", unitNumber: "77", ownership: "carrier", inspectionDueOn: null } as Trailer;
    expect(
      papersOf(
        { records: gone, drivers: [driver({ terminatedOn: TODAY })], trucks: [], trailers: [others] },
        TODAY,
      ),
    ).toEqual([]);
  });
  it("keeps a unit's records where this person can't see the unit", () => {
    const own = record({ holder: { kind: "truck", id: "t9", label: "Truck 9" } });
    expect(papersOf({ records: [own] }, TODAY)).toHaveLength(1);
  });
  it("counts a carrier's papers only while a truck can be on a lease to it", () => {
    const theirs = record({ holder: { kind: "carrier", id: "c1", label: "Landmark Lines" } });
    const lease = (status: string) => ({ status, carrier: { id: "c1", name: "Landmark Lines" } }) as Lease;
    const [paper] = papersOf({ records: [theirs], leases: [lease("ended"), lease("active")] }, TODAY);
    expect(paper?.holder).toEqual({ kind: "carrier", id: "c1", name: "Landmark Lines" });
    expect(papersOf({ records: [theirs], leases: [lease("ended")] }, TODAY)).toEqual([]);
    expect(papersOf({ records: [theirs] }, TODAY)).toHaveLength(1);
  });
  it("counts the year ahead by month, without what has run out", () => {
    const papers = papersOf(
      { records: [record({}), record({ expiresOn: "2026-12-01" }), record({ expiresOn: "2027-11-30" })] },
      TODAY,
    );
    const year = yearAhead(papers, TODAY);
    expect(year[0]).toEqual({ month: "2026-12", count: 1 });
    expect(year[11]).toEqual({ month: "2027-11", count: 1 });
    expect(year).toHaveLength(12);
    expect(monthAfter("2026-12", 2)).toBe("2027-02");
  });
  it("tells no date from one that never comes", () => {
    expect(leftSays(undefined, TODAY).title).toBe("No date on record");
    expect(leftSays("2028-12-22", TODAY).title).toBe("2 years left");
    expect(leftSays("2031-12-22", TODAY).title).toBe("5 years left");
    expect(leftSays("2029-12-21", TODAY).title).toBe("2 years left");
    expect(leftSays("2028-12-21", TODAY).title).toBe("730 days left");
    expect(leftSays(null, TODAY).title).toBe("No expiration");
    expect(leftSays("2026-12-21", TODAY).title).toBe("Expired 1 day ago");
    expect(leftSays(TODAY, TODAY).title).toBe("Expires today");
  });
});

describe("words", () => {
  const item = (kind: Item["kind"], subject: object, facts: object, related: object[] = []) =>
    ({ kind, subject, facts, related }) as unknown as Item;
  it("says whose paper runs out, and when", () => {
    expect(
      complianceWords(
        item(
          "compliance_expiring",
          { type: "driver", label: "Ruben Ortega" },
          { item: "medical_card", dueOn: "2026-12-31" },
        ),
        TODAY,
      ),
    ).toEqual({
      title: "Ruben Ortega's medical card expires Thu, Dec 31",
      tone: "watch",
      more: "9 days left.",
    });
    expect(
      complianceWords(
        item(
          "compliance_expired",
          { type: "compliance_record", label: "Fuel permit" },
          { item: "record", dueOn: "2026-12-20" },
          [{ type: "truck", label: "114" }],
        ),
        TODAY,
      ),
    ).toMatchObject({ title: "Truck 114: Fuel permit expired Sun, Dec 20", tone: "bad" });
    expect(
      complianceWords(
        item("ifta_return_due", { type: "ifta_return", label: "2026-Q3" }, { dueOn: "2026-10-31" }),
        TODAY,
      ).title,
    ).toBe("The 2026-Q3 fuel tax return is 52 days late");
  });
});

describe("a change to a record", () => {
  const was = {
    name: "",
    number: "A1",
    issuer: "",
    jurisdictions: "KY",
    validFrom: "",
    expiresOn: "2026-12-31",
    carryInCab: true,
    enforcement: "warn" as const,
    notes: "",
    namedInsured: "",
    agentName: "",
    agentEmail: "",
    agentPhone: "",
    premium: "",
    fmcsaFiling: "",
    schedulesUnits: false,
    schedulesDrivers: false,
    coverages: [],
  };
  it("sends only what was changed, and nothing of insurance for a permit", () => {
    expect(recordPatch({ ...was, jurisdictions: "ky" }, was, "permit")).toEqual({});
    expect(recordPatch({ ...was, jurisdictions: "ky; nm", premium: "5" }, was, "permit")).toEqual({
      jurisdictions: ["KY", "NM"],
    });
    expect(recordPatch({ ...was, expiresOn: "", premium: "5.5" }, was, "insurance")).toEqual({
      expiresOn: null,
      premium: 5.5,
    });
  });
});

describe("a lease", () => {
  const truck = (id: string, removedOn: string | null) => ({ id, removedOn });
  it("keeps the trucks taken off on record, and out of those on it", () => {
    const trucks = [truck("a", null), truck("b", TODAY), truck("c", "2026-12-23")] as Lease["trucks"];
    expect(trucksOn({ trucks }, TODAY).map(({ id }) => id)).toEqual(["a", "c"]);
  });
  it("names each carrier once, and an address in one line", () => {
    const to = (id: string, name: string) => ({ carrier: { id, name } }) as Lease;
    expect(carriersOf([to("2", "Zed"), to("1", "Acme"), to("2", "Zed")]).map(({ name }) => name)).toEqual([
      "Acme",
      "Zed",
    ]);
    expect(
      addressSays({ line1: "1 Main", line2: null, city: "Waco", state: "TX", postalCode: "76701" }),
    ).toBe("1 Main, Waco, TX 76701");
    expect(addressSays(null)).toBe("");
  });
});
