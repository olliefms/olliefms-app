import { describe, expect, it } from "vitest";
import {
  countsSay,
  type Minimum,
  type MinimumTerms,
  minimumBody,
  minimumDraft,
  minimumSays,
  missingMileSays,
} from "../src/pay/minimumPay.js";
import type { Statement } from "../src/pay/model.js";
import { stuck, waitsSay } from "../src/pay/perDiem.js";

const minimum = (more: Partial<Minimum> = {}): Minimum => ({
  basis: "pay",
  amount: 1200,
  miles: null,
  ratePerMile: null,
  per: "week",
  daysPerWeek: 5,
  whenMissed: "reduce",
  countsEmptyMiles: true,
  countsStopPay: true,
  countsOtherPay: true,
  countsBonuses: false,
  creditsLaterTrips: true,
  startsOn: "2026-12-01",
  ...more,
});
const company = (own: Minimum | null): MinimumTerms => ({
  own,
  effective: own && { ...own, from: "company" },
});

describe("minimum pay", () => {
  it("is said in a line", () => {
    expect(minimumSays(minimum())).toBe("$1,200.00 per week");
    expect(minimumSays(minimum({ basis: "miles", amount: null, miles: 2500, per: "period" }))).toBe(
      "2,500 mi per pay period",
    );
    expect(minimumSays(minimum({ basis: "none", amount: null }))).toBe("None");
    expect(minimumSays(null)).toBe("None");
    expect(countsSay(minimum({ countsStopPay: false }))).toBe("Trip pay, other pay");
    expect(countsSay(minimum({ basis: "miles" }))).toBe("Loaded miles, empty miles");
    expect(missingMileSays(minimum({ ratePerMile: 0.55 }))).toBe("$0.55");
  });

  it("starts as the server would, and is taken away with None", () => {
    const was = minimumDraft(company(null), true);
    expect(minimumBody(was, { ...was, basis: "pay", amount: "1200" }, true)).toEqual({
      basis: "pay",
      amount: 1200,
      per: "week",
      daysPerWeek: 5,
      whenMissed: "reduce",
      countsEmptyMiles: true,
      countsStopPay: true,
      countsOtherPay: true,
      countsBonuses: false,
      creditsLaterTrips: true,
    });
    expect(minimumBody(was, was, true)).toBeNull();
    // The options stay for when it is turned on again.
    const on = minimumDraft(company(minimum({ creditsLaterTrips: false })), true);
    expect(minimumBody(on, { ...on, basis: "none" }, true)).toMatchObject({
      basis: "none",
      creditsLaterTrips: false,
    });
  });

  it("starts a driver's own from the company's, whole, and sends a first day only when it was changed", () => {
    const was = minimumDraft(
      { own: null, effective: { ...minimum({ whenMissed: "lose", countsBonuses: true }), from: "company" } },
      false,
    );
    expect(was.basis).toBe("");
    expect(minimumBody(was, was, false)).toBeNull();
    const body = minimumBody(was, { ...was, basis: "miles", miles: "2500", ratePerMile: "" }, false);
    expect(body).toMatchObject({
      basis: "miles",
      miles: 2500,
      ratePerMile: null,
      whenMissed: "lose",
      countsBonuses: true,
    });
    expect(body).not.toHaveProperty("startsOn");
    expect(body).not.toHaveProperty("amount");
    expect(minimumBody(was, { ...was, basis: "none" }, false)).toEqual({ basis: "none" });
    expect(minimumBody(was, { ...was, basis: "pay", startsOn: "2026-11-28" }, false)).toMatchObject({
      startsOn: "2026-11-28",
    });
  });

  it("starts a driver left out so far from the company's options", () => {
    const own = minimum({ basis: "none", amount: null });
    const terms: MinimumTerms = { own, effective: { ...own, from: "own" } };
    const was = minimumDraft(terms, false, minimum({ creditsLaterTrips: false, countsBonuses: true }));
    expect(was).toMatchObject({
      basis: "none",
      creditsLaterTrips: "false",
      countsBonuses: "true",
      startsOn: "",
    });
  });

  it("forgets the first day of a minimum that no longer counts", () => {
    expect(minimumDraft(company(minimum({ basis: "none", amount: null })), false).startsOn).toBe("");
    expect(minimumDraft(company(minimum()), true).startsOn).toBe("2026-12-01");
  });

  it("holds a draft up until the days missed, or a rate, are entered", () => {
    const draft = (minimumPay: object | null | undefined, status = "draft") =>
      ({ status, incompleteTripIds: [], lines: [], perDiem: null, minimumPay }) as unknown as Statement;
    expect(waitsSay(draft({ needsReview: true, rateMissing: false }))).toBe("Days missed not entered");
    expect(waitsSay(draft({ needsReview: true, rateMissing: true }))).toMatch(/no rate/);
    expect(stuck(draft({ needsReview: false, rateMissing: false }))).toBe(false);
    expect(stuck(draft({ needsReview: true }, "approved"))).toBe(false);
    // A server from before minimum pay.
    expect(stuck(draft(undefined))).toBe(false);
  });
});
