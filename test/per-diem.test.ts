import { describe, expect, it } from "vitest";
import { type Statement, statementSays } from "../src/pay/model.js";
import {
  type AwayDay,
  awayTimes,
  inherited,
  lackMiles,
  runs,
  stuck,
  type Terms,
  termsBody,
  termsDraft,
  termsSay,
  uncounted,
  waits,
} from "../src/pay/perDiem.js";

const terms = (own: object, method: Terms["effective"]["method"] = "per_day"): Terms => ({
  own: {
    method: null,
    dailyAmount: null,
    amountPerMile: null,
    leavingShare: null,
    returningShare: null,
    startsOn: null,
    homeMiles: null,
    homeFacilityId: null,
    ...own,
  },
  effective: {
    method,
    dailyAmount: 80,
    amountPerMile: null,
    leavingShare: 50,
    returningShare: 75,
    startsOn: "2026-12-01",
    homeMiles: 25,
  },
});

describe("per diem terms", () => {
  it("sends everything set at a level, since the server replaces it whole", () => {
    const was = termsDraft(
      terms({ method: "per_day", dailyAmount: 80, amountPerMile: 0.1, leavingShare: 50 }),
    );
    expect(termsBody(was, { ...was, dailyAmount: "70" }, "per_day")).toEqual({
      method: "per_day",
      dailyAmount: 70,
      amountPerMile: 0.1,
      homeMiles: null,
      leavingShare: 50,
    });
  });
  it("sends the first day only when it was changed, so an old one doesn't reach back", () => {
    const was = termsDraft(terms({ method: "none", startsOn: "2026-06-01" }, "none"));
    expect(termsBody(was, { ...was, method: "per_day", dailyAmount: "80" }, "per_day")).not.toHaveProperty(
      "startsOn",
    );
    expect(
      termsBody(was, { ...was, method: "per_day", dailyAmount: "80", startsOn: "2026-12-14" }, "per_day"),
    ).toMatchObject({ startsOn: "2026-12-14" });
  });
  it("keeps what was typed for a method that was then changed out of what is saved", () => {
    const was = termsDraft(terms({}, "none"));
    const body = termsBody(was, { ...was, dailyAmount: "90", startsOn: "2026-12-01" }, "none");
    expect(body).toEqual({ method: null, dailyAmount: null, amountPerMile: null, homeMiles: null });
  });
  it("inherits what the server says counts, and asks the level above only for what is set here", () => {
    const own = terms({ dailyAmount: 80 });
    expect(inherited(own)).toMatchObject({ method: "per_day", leavingShare: 50, dailyAmount: undefined });
    expect(inherited(own, { ...own.effective, dailyAmount: 60, leavingShare: 100 })).toMatchObject({
      dailyAmount: 60,
      leavingShare: 50,
    });
  });
  it("says what they come to", () => {
    const now = {
      method: "per_mile",
      dailyAmount: 80,
      amountPerMile: 0.105,
      leavingShare: 75,
      returningShare: 75,
      startsOn: null,
      homeMiles: 25,
    } as const;
    expect(termsSay(now)).toBe("$0.105 per mile");
    expect(termsSay({ ...now, method: "per_day" })).toBe("$80.00 per day");
    expect(termsSay({ ...now, method: "per_day", dailyAmount: null })).toBe("Per day, no amount set");
    expect(termsSay({ ...now, method: "none" })).toBe("Not paid");
  });
});

const away = (day: string, counts: AwayDay["counts"] = "full") => ({ day, counts }) as AwayDay;

describe("days away", () => {
  it("are confirmed by the run, a month of them at most", () => {
    expect(runs(["2026-12-09", "2026-12-08", "2026-12-31", "2027-01-01"])).toEqual([
      { from: "2026-12-08", to: "2026-12-09" },
      { from: "2026-12-31", to: "2027-01-01" },
    ]);
    const long = Array.from({ length: 40 }, (_, i) =>
      new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10),
    );
    expect(runs(long)).toEqual([
      { from: "2026-10-01", to: "2026-10-31" },
      { from: "2026-11-01", to: "2026-11-09" },
    ]);
  });
  it("go under the time away they belong to, from a day out to a day home", () => {
    const times = awayTimes([
      away("2026-12-01", "leaving"),
      away("2026-12-02"),
      away("2026-12-03", null),
      away("2026-12-04", "returning"),
      away("2026-12-05"),
      away("2026-12-07"),
      away("2026-12-08", "leaving"),
    ]);
    expect(times.map((days) => days.map(({ day }) => day.slice(-2)))).toEqual([
      ["08"],
      ["07"],
      ["05"],
      ["01", "02", "03", "04"],
    ]);
  });
});

describe("what a statement waits for", () => {
  const perDiem = {
    taxFree: 0,
    overLimit: 0,
    daysToReview: [],
    homeMissing: false,
    termsIncomplete: false,
    tripsNotOver: [],
  };
  const draft = (more: object = {}, theirs: object = {}) =>
    ({
      status: "draft",
      incompleteTripIds: [],
      lines: [{ kind: "trip_pay" }],
      perDiem: { ...perDiem, ...more },
      ...theirs,
    }) as unknown as Statement;
  const says = (statement: Statement) => statementSays(statement, "2026-12-22").title;
  it("is nothing on a server from before per diem", () => {
    const { perDiem: _, ...old } = draft();
    expect(stuck(old as Statement)).toBe(false);
    expect(says(old as Statement)).toBe("Needs approval");
  });
  it("is named", () => {
    expect(says(draft())).toBe("Needs approval");
    expect(says(draft({ daysToReview: ["2026-12-09", "2026-12-08"] }))).toBe("2 days away to review");
    expect(waits(draft({ daysToReview: ["2026-12-09", "2026-12-08"] })).days[0]).toBe("2026-12-08");
    expect(says(draft({ homeMissing: true }))).toBe("Per diem: no home location");
    expect(says(draft({ termsIncomplete: true }))).toBe("Per diem: no amount set");
    expect(says(draft({ tripsNotOver: ["t"] }))).toBe("Per diem: 1 trip not over yet");
    expect(says(draft({ daysToReview: ["2026-12-09"] }, { incompleteTripIds: ["t"] }))).toBe(
      "Pay incomplete for 1 trip",
    );
  });
  it("is the miles of a trip whose own pay is known", () => {
    const lines = [
      { kind: "trip_pay", tripId: "flat", amount: 100 },
      { kind: "trip_pay", tripId: "mile", amount: null },
      { kind: "trip_pay", tripId: "fine", amount: 100 },
    ];
    expect(
      lackMiles(draft({}, { lines, incompleteTripIds: ["flat", "mile"] })).map(({ tripId }) => tripId),
    ).toEqual(["flat"]);
  });
  it("is no home location only with a trip to be away on, as the server has it", () => {
    expect(stuck(draft({ homeMissing: true }, { lines: [] }))).toBe(false);
  });
});

describe("the days that weren't counted", () => {
  const now = Date.parse("2026-12-25T18:00:00Z");
  const gaps = (
    counted: { from: string; to: string }[] | undefined,
    from = "2026-01-01",
    to = "2026-12-31",
  ) => uncounted({ items: [], counted }, from, to, now);

  it("are what lies before, between and after, up to two days ago", () => {
    expect(
      gaps([
        { from: "2026-03-01", to: "2026-04-30" },
        { from: "2026-11-20", to: "2026-12-10" },
      ]),
    ).toEqual([
      { from: "2026-01-01", to: "2026-02-28" },
      { from: "2026-05-01", to: "2026-11-19" },
      { from: "2026-12-11", to: "2026-12-23" },
    ]);
  });
  it("are none where all was counted, the last days still being on their way", () => {
    expect(gaps([{ from: "2026-01-01", to: "2026-12-23" }])).toEqual([]);
    expect(gaps([{ from: "2025-01-01", to: "2025-12-31" }], "2025-01-01", "2025-12-31")).toEqual([]);
  });
  it("are all of them where none was, and unknown with an older server", () => {
    expect(gaps([], "2025-01-01", "2025-12-31")).toEqual([{ from: "2025-01-01", to: "2025-12-31" }]);
    expect(gaps(undefined)).toEqual([]);
  });
});
