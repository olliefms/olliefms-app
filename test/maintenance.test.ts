import { describe, expect, it } from "vitest";
import type { Item } from "../src/attention/attention.js";
import { jobPatch, repair } from "../src/maintenance/Actions.js";
import {
  calendar,
  type Due,
  dueSays,
  every,
  guessedDay,
  howFar,
  type Job,
  jobSays,
  maintenanceWords,
  sunday,
  undated,
  unread,
} from "../src/maintenance/model.js";

const TODAY = "2026-12-22";
const due = (more: Partial<Due>) =>
  ({
    unitKind: "truck",
    unitId: "t1",
    unitNumber: "118",
    serviceId: "s1",
    serviceName: "Oil change",
    lastDone: { on: "2026-11-22", odometer: 100_000, engineHours: null, maintenanceId: null },
    dueOn: null,
    dueAtMiles: null,
    milesLeft: null,
    engineHoursLeft: null,
    current: { odometer: null, odometerReadOn: TODAY, engineHours: null, engineHoursReadOn: TODAY },
    needsReading: false,
    state: "ok",
    openMaintenanceId: null,
    ...more,
  }) as Due;
const job = (more: Partial<Job>) =>
  ({
    id: "j1",
    truckId: "t1",
    trailerId: null,
    unitNumber: "118",
    description: "Oil",
    status: "open",
    scheduledFor: null,
    annualInspection: false,
    ...more,
  }) as Job;

describe("when a service is due", () => {
  it("says how far off it is by each way it is counted", () => {
    expect(howFar({ dueOn: "2026-12-19", milesLeft: -1200 }, TODAY)).toEqual([
      "Sat, Dec 19, 3 days ago",
      "1,200 mi ago by the last reading",
    ]);
    expect(howFar({ dueOn: TODAY, milesLeft: null, engineHoursLeft: 40 }, TODAY)).toEqual([
      "Tue, Dec 22, today",
      "in 40 engine hours by the last reading",
    ]);
  });
  it("says which day's reading it went by", () => {
    const current = { odometerReadOn: "2026-12-18", engineHoursReadOn: TODAY };
    expect(howFar({ milesLeft: 420, engineHoursLeft: 9, current }, TODAY)).toEqual([
      "in 420 mi by the reading of Fri, Dec 18",
      "in 9 engine hours by today's reading",
    ]);
  });
  it("guesses from the day of the reading, and never a day gone by", () => {
    const read = (odometerReadOn: string | null) => ({
      current: { odometer: 102_000, odometerReadOn, engineHours: null, engineHoursReadOn: null },
    });
    // 2,000 miles in the 20 days to the reading: 1,000 more take 10 days from then.
    const far = { dueAtMiles: 103_000, milesLeft: 1_000 };
    expect(guessedDay(due({ ...far, ...read("2026-12-12") }), TODAY)).toBe(TODAY);
    expect(
      guessedDay(due({ ...far, dueAtMiles: 103_500, milesLeft: 1_500, ...read("2026-12-12") }), TODAY),
    ).toBe("2026-12-27");
    expect(guessedDay(due({ dueAtMiles: 102_100, milesLeft: 100, ...read("2026-12-12") }), TODAY)).toBe(
      TODAY,
    );
    expect(guessedDay(due({ ...far, ...read(null) }), TODAY)).toBeUndefined();
  });
  it("says how often, and that whichever comes first counts", () => {
    expect(every({ everyMiles: 25_000, everyDays: 90 })).toBe(
      "Every 25,000 mi or 90 days, whichever is first",
    );
    expect(every({ everyDays: 1 })).toBe("Every 1 day");
  });
  it("guesses the day from the miles run since it was last done", () => {
    // 3,000 miles in 30 days, and 420 to go.
    expect(guessedDay(due({ dueAtMiles: 103_420, milesLeft: 420 }), TODAY)).toBe("2026-12-27");
    // Never driven, done yesterday, or never read: nothing to go by.
    expect(guessedDay(due({ dueAtMiles: 100_420, milesLeft: 420 }), TODAY)).toBeUndefined();
    const last = (on: string, odometer: number | null) => ({
      lastDone: { on, odometer, engineHours: null, maintenanceId: null },
    });
    expect(
      guessedDay(due({ dueAtMiles: 103_420, milesLeft: 420, ...last("2026-12-21", 100_000) }), TODAY),
    ).toBeUndefined();
    expect(
      guessedDay(due({ dueAtMiles: 103_420, milesLeft: 420, ...last("2026-11-22", null) }), TODAY),
    ).toBeUndefined();
  });
  it("says when work on it is planned, and when a reading is missing", () => {
    expect(dueSays(due({ state: "overdue", openMaintenanceId: "j1" })).title).toBe("Overdue, planned");
    const byMiles = { everyMiles: 10_000, everyEngineHours: null, everyDays: null };
    expect(dueSays(due({ needsReading: true, intervals: byMiles })).title).toBe("Needs an odometer reading");
    const never = { on: "2026-11-22", odometer: null, engineHours: null, maintenanceId: null };
    expect(dueSays(due({ needsReading: true, intervals: byMiles, lastDone: never })).title).toBe(
      "Not counted: no odometer for the last time",
    );
    const byHours = { everyMiles: null, everyEngineHours: 500, everyDays: null };
    expect(dueSays(due({ needsReading: true, intervals: byHours, lastDone: never })).title).toBe(
      "Not counted: no engine hours for the last time",
    );
  });
  it("says what is lost without the reading a service is counted by", () => {
    const none = { odometer: "", engineHours: "" };
    expect(unread({ everyMiles: 10_000, everyEngineHours: null }, none)).toContain("odometer");
    expect(unread({ everyMiles: 10_000, everyEngineHours: null }, { ...none, odometer: "0" })).toBe("");
    expect(unread({ everyMiles: null, everyEngineHours: 500 }, { ...none, odometer: "9" })).toContain(
      "hours",
    );
    expect(unread({ everyMiles: null, everyEngineHours: null }, none)).toBe("");
  });
  it("names a repair in one line, and keeps a long report whole in its notes", () => {
    const unit = { kind: "truck", id: "t", number: "9" } as const;
    const said = (description: string) => repair({ id: "d", category: "brakes", description }, unit);
    expect(said("Left brake drags\nand squeals ")).toMatchObject({
      description: "Left brake drags and squeals",
    });
    expect(said("Left brake drags").notes).toBeUndefined();
    const long = "It pulls left. ".repeat(60);
    expect(said(long).description).toHaveLength(500);
    expect(said(long).notes).toBe(long);
  });
});

describe("the calendar", () => {
  const kinds = (map: ReturnType<typeof calendar>, day: string) =>
    (map.get(day) ?? []).map(({ kind, what }) => `${kind} ${what}`);
  it("puts bookings, dates and guesses on their days, and what is late on today", () => {
    const map = calendar(
      [
        job({ scheduledFor: "2026-12-28", description: "Tires" }),
        job({ id: "j2", scheduledFor: "2026-12-20", description: "Wipers" }),
        job({ id: "j3", scheduledFor: "2026-12-28", status: "completed", description: "Done" }),
      ],
      [
        due({ dueAtMiles: 103_420, milesLeft: 420 }),
        due({ serviceId: "s2", serviceName: "Brakes", state: "overdue", dueOn: "2026-12-19" }),
        due({ serviceId: "s3", serviceName: "Grease", dueOn: "2027-01-04" }),
      ],
      [{ kind: "trailer", id: "x", number: "5302", inspectionDueOn: "2027-01-19" }],
      TODAY,
    );
    expect(kinds(map, "2026-12-28")).toEqual(["booked Tires"]);
    expect(kinds(map, TODAY)).toEqual(["overdue Wipers", "overdue Brakes"]);
    expect(kinds(map, "2026-12-27")).toEqual(["guess Oil change"]);
    expect(kinds(map, "2027-01-04")).toEqual(["due Grease"]);
    expect(kinds(map, "2027-01-19")).toEqual(["due Annual inspection"]);
  });
  it("shows a service once, where its work is booked", () => {
    const booked = job({ scheduledFor: "2026-12-29", description: "Oil change" });
    const map = calendar([booked], [due({ dueOn: "2026-12-30", openMaintenanceId: "j1" })], [], TODAY);
    expect([...map.keys()]).toEqual(["2026-12-29"]);
    // Planned with no day yet, it still stands on the day it falls due.
    const open = calendar([job({})], [due({ dueOn: "2026-12-30", openMaintenanceId: "j1" })], [], TODAY);
    expect(kinds(open, "2026-12-30")).toEqual(["due Oil change"]);
  });
  it("doesn't call work late that has started, and tells what has no day", () => {
    const map = calendar([job({ scheduledFor: "2026-12-20", status: "in_progress" })], [], [], TODAY);
    expect(kinds(map, TODAY)).toEqual(["working Oil"]);
    const hours = due({ engineHoursLeft: 90 });
    expect(undated([hours, due({ dueOn: "2026-12-30" }), due({ state: "overdue" })], TODAY)).toEqual([hours]);
  });
  it("starts its weeks on Sunday", () => {
    expect(sunday(TODAY)).toBe("2026-12-20");
    expect(sunday("2026-12-20")).toBe("2026-12-20");
  });
});

describe("words", () => {
  const item = (kind: Item["kind"], facts: object, more: object = {}) =>
    ({
      kind,
      subject: { type: "truck", id: "t", label: "109" },
      related: [],
      facts,
      ...more,
    }) as unknown as Item;
  it("says what needs somebody", () => {
    expect(
      maintenanceWords(
        item("maintenance_overdue", { serviceName: "Brake check", dueOn: "2026-12-19", maintenanceId: "j" }),
        TODAY,
      ),
    ).toEqual({
      title: "Truck 109 is overdue: Brake check",
      tone: "bad",
      more: "Due Sat, Dec 19, 3 days ago. A job for it is open.",
    });
    const on = { related: [{ type: "trailer", id: "x", label: "5318" }] };
    expect(
      maintenanceWords(
        item(
          "defect_open",
          { description: "Marker light out", unsafe: false },
          { ...on, subject: { label: "5318" } },
        ),
        TODAY,
      ),
    ).toEqual({ title: "Trailer 5318 has a defect", tone: "watch", more: "Marker light out" });
  });
  it("says how a job stands", () => {
    expect(jobSays(job({ scheduledFor: "2026-12-20" }), TODAY).title).toBe("Was booked for Sun, Dec 20");
    expect(jobSays(job({}), TODAY).title).toBe("Not booked yet");
    expect(jobSays(job({ status: "completed", completed: { on: TODAY, by: "" } }), TODAY).title).toBe(
      "Done Tue, Dec 22",
    );
  });
});

describe("a change to a job", () => {
  const was = {
    category: "inspection" as const,
    description: "Annual",
    scheduledFor: "2026-12-30",
    vendor: "Lone Star",
    workOrderRef: "",
    notes: "",
    odometer: "",
    engineHours: "",
    outOfService: false,
    annualInspection: true,
    defectIds: ["a", "b"],
  };
  it("sends only what was changed", () => {
    expect(jobPatch({ ...was, defectIds: ["b", "a"], vendor: " Lone Star " }, was)).toEqual({});
    expect(jobPatch({ ...was, scheduledFor: "", vendor: "" }, was)).toEqual({
      scheduledFor: null,
      vendor: null,
    });
  });
  it("doesn't leave an oil change marked as the annual inspection", () => {
    expect(jobPatch({ ...was, category: "oil_change" }, was)).toEqual({
      category: "oil_change",
      annualInspection: false,
    });
  });
});
