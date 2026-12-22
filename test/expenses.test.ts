import { describe, expect, it } from "vitest";
import {
  bodyOf,
  draftOf,
  type Expense,
  fuelGap,
  isDecided,
  lookalikes,
  payChange,
  payWords,
  type Review,
  receiptType,
  sameToDecide,
  touched,
} from "../src/expenses/model.js";

const CHICAGO = "America/Chicago";
const expense = (more: Partial<Expense> = {}): Expense => ({
  id: "exp_1",
  category: "repair",
  status: "submitted",
  disposition: null,
  amount: 100,
  approvedAmount: null,
  incurredOn: "2026-12-20",
  incurredAt: null,
  vendor: "Tire Barn",
  notes: null,
  paidBy: "driver",
  paymentRef: null,
  chargeTo: "fleet",
  billable: false,
  driverId: "drv_1",
  truckId: null,
  trailerId: null,
  tripId: null,
  loadId: null,
  maintenanceId: null,
  jurisdiction: null,
  fuelType: null,
  quantity: null,
  unit: null,
  unitPrice: null,
  odometer: null,
  source: "manual",
  externalRef: null,
  documentIds: [],
  review: null,
  resubmission: null,
  documentsWaived: null,
  voided: null,
  submittedBy: "prn_1",
  createdAt: "2026-12-20T10:00:00.000Z",
  updatedAt: "2026-12-20T10:00:00.000Z",
  ...more,
});

describe("what a review does to a driver's pay", () => {
  // The table in the server's docs/operations/expenses.md.
  it.each([
    ["driver", "fleet", 100, 100],
    ["driver", "fleet", 60, 60],
    ["driver", "fleet", null, 0],
    ["driver", "driver", 100, 0],
    ["driver", "driver", null, 0],
    ["company", "driver", 100, -100],
    ["company", "driver", 60, -100],
    ["company", "driver", null, -100],
    ["company", "fleet", 100, 0],
    ["company", "fleet", 60.1, -39.9],
    ["company", "fleet", null, -100],
  ] as const)("paid by the %s, carried by the %s, %s approved: %s", (paidBy, chargeTo, approved, change) => {
    expect(payChange({ paidBy, chargeTo, amount: 100 }, approved)).toBe(change);
  });
  it("says what is undone when it is decided again", () => {
    expect(payWords(0, "Ruben", 400)).toBe("Ruben is no longer paid back $400.00.");
    expect(payWords(0, "Ruben", -400)).toBe("$400.00 is no longer taken off Ruben's pay.");
    expect(payWords(60, "Ruben", 400)).toBe(
      "Ruben is paid back $60.00 on their next statement, not paid back $400.00 as before.",
    );
    expect(payWords(60, "Ruben", 60)).toBe("Ruben is paid back $60.00 on their next statement, as before.");
  });
  it("is said in words, and to nobody where no driver is named", () => {
    expect(payWords(45.2, "Ruben")).toBe("Ruben is paid back $45.20 on their next statement.");
    expect(payWords(-45.2, "Ruben")).toBe("$45.20 is taken off Ruben's next statement.");
    expect(payWords(-45.2, undefined)).toBe("No driver is named, so nobody's pay changes.");
  });
});

describe("an expense entered twice", () => {
  const twin = (more: Partial<Expense>) => lookalikes(expense(), [expense({ id: "exp_2", ...more })]).length;
  it("is as much, for the same thing, within a day, by the same driver, truck or shop", () => {
    expect(twin({})).toBe(1);
    expect(twin({ incurredOn: "2026-12-21", vendor: null })).toBe(1);
    expect(twin({ driverId: null, vendor: "tire barn " })).toBe(1);
  });
  it("isn't itself, another amount, another day, or one that counts for nothing", () => {
    expect(lookalikes(expense(), [expense()])).toEqual([]);
    expect(twin({ amount: 100.01 })).toBe(0);
    expect(twin({ incurredOn: "2026-12-22" })).toBe(0);
    expect(twin({ driverId: "drv_2", vendor: null })).toBe(0);
    expect(twin({ status: "voided" })).toBe(0);
    expect(twin({ status: "rejected" })).toBe(0);
  });
  it("isn't a toll paid there and back, unless it names the same payment", () => {
    const toll = expense({ category: "toll" });
    expect(lookalikes(toll, [{ ...toll, id: "exp_2" }])).toEqual([]);
    const paid = { ...toll, paymentRef: "8841" };
    expect(lookalikes(paid, [{ ...paid, id: "exp_2" }])).toHaveLength(1);
  });
});

describe("a form's body", () => {
  it("for a new one holds what is filled in", () => {
    const now = {
      category: "fuel",
      amount: "412.20",
      paidBy: "company",
      incurredOn: "2026-12-20",
      unit: "gal",
    };
    expect(bodyOf({ ...now, quantity: "110.5", vendor: " Pilot " }, undefined, true, CHICAGO)).toEqual({
      category: "fuel",
      amount: 412.2,
      paidBy: "company",
      incurredOn: "2026-12-20",
      unit: "gal",
      quantity: 110.5,
      vendor: "Pilot",
    });
  });
  it("for a change holds only what changed, and empties what was cleared", () => {
    const was = draftOf(expense({ billable: true, loadId: "lod_1" }), CHICAGO);
    expect(bodyOf(was, was, true, CHICAGO)).toEqual({});
    expect(bodyOf({ ...was, vendor: "", billable: "" }, was, true, CHICAGO)).toEqual({
      vendor: null,
      billable: false,
    });
  });
  it("keeps to the fleet's clock, whatever the browser's is", () => {
    // 11:30 at night on the 18th in Chicago, and the 19th in New York.
    const was = draftOf(
      expense({ incurredOn: "2026-12-18", incurredAt: "2026-12-19T05:30:00.000Z" }),
      CHICAGO,
    );
    expect(was.time).toBe("23:30");
    expect(bodyOf({ ...was, incurredOn: "2026-07-01" }, was, true, CHICAGO).incurredAt).toBe(
      "2026-07-02T04:30:00.000Z",
    );
  });
  it("writes a state as the server keeps it", () => {
    expect(bodyOf({ jurisdiction: "tn" }, {}, true, CHICAGO)).toEqual({ jurisdiction: "TN" });
  });
  it("drops fuel's details once it isn't fuel", () => {
    const was = draftOf(
      expense({ category: "fuel", fuelType: "diesel", quantity: 10, unit: "gal", unitPrice: 4 }),
      CHICAGO,
    );
    expect(bodyOf({ ...was, category: "parts" }, was, true, CHICAGO)).toEqual({
      category: "parts",
      fuelType: null,
      quantity: null,
      unit: null,
      unitPrice: null,
    });
  });
  it("moves the moment with the day", () => {
    const was = draftOf(expense({ incurredAt: "2026-12-20T15:30:00.000Z" }), CHICAGO);
    expect(bodyOf({ ...was, incurredOn: "2026-12-19" }, was, true, CHICAGO)).toEqual({
      incurredOn: "2026-12-19",
      incurredAt: "2026-12-19T15:30:00.000Z",
    });
    expect(bodyOf({ ...was, time: "" }, was, true, CHICAGO)).toEqual({ incurredAt: null });
  });
  it("from a driver names nothing the office decides", () => {
    const now = {
      category: "toll",
      amount: "5",
      driverId: "drv_1",
      chargeTo: "fleet",
      loadId: "l",
      billable: "yes",
    };
    expect(bodyOf(now, undefined, false, CHICAGO)).toEqual({ category: "toll", amount: 5 });
  });
});

describe("changes made meanwhile", () => {
  it("matter to a decision when they change what is decided on", () => {
    expect(sameToDecide(expense(), expense({ updatedAt: "2026-12-21T00:00:00.000Z" }))).toBe(true);
    for (const more of [
      { amount: 101 },
      { notes: "Two tires" },
      { documentIds: ["doc_1"] },
      { chargeTo: "driver" as const },
      { status: "approved" as const },
      { incurredAt: "2026-12-20T10:00:00.000Z" },
    ])
      expect(sameToDecide(expense(), expense(more))).toBe(false);
  });
  it("matter to a patch only where it writes", () => {
    expect(touched({ vendor: "X" }, expense(), expense({ notes: "Y" }))).toBe(false);
    expect(touched({ vendor: "X" }, expense(), expense({ vendor: "Y" }))).toBe(true);
  });
  it("can be this person's own decision, whose answer was lost", () => {
    const shown = expense();
    const review = { reviewedAt: "2026-12-21T00:00:00.000Z", reviewedBy: "prn_2", note: null };
    const approved = expense({ status: "approved", approvedAmount: 100, review });
    const is = (now: Expense, asked: Review) => isDecided(now, asked, shown, "prn_2");
    expect(is(approved, { decision: "approve" })).toBe(true);
    expect(is(approved, { decision: "approve", approvedAmount: 60 })).toBe(false);
    expect(is(approved, { decision: "approve", chargeTo: "driver" })).toBe(false);
    expect(is(approved, { decision: "approve", billable: true })).toBe(false);
    expect(is(approved, { decision: "reject", note: "No" })).toBe(false);
    // Somebody else's, or on terms that weren't asked for: the driver would get nothing back.
    expect(isDecided(approved, { decision: "approve" }, shown, "prn_3")).toBe(false);
    expect(is({ ...approved, chargeTo: "driver" }, { decision: "approve" })).toBe(false);
  });
});

it("points out gallons and a price that don't make the amount", () => {
  expect(fuelGap(412.2, 110, 3.749)).toBeUndefined();
  expect(fuelGap(412.2, 11, 3.749)).toBe(41.24);
  expect(fuelGap(0, 11, 3.749)).toBeUndefined();
});
it("files each receipt as what it is", () => {
  expect(receiptType("fuel")).toBe("fuel_receipt");
  expect(receiptType("repair")).toBe("receipt");
});
