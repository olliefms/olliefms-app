import { describe, expect, test } from "vitest";
import {
  answered,
  type Checklist,
  cameLate,
  checklistPatch,
  covers,
  found,
  type ReportUnit,
  rowsOf,
  waits,
} from "../src/maintenance/inspections.js";
import { pageOf } from "../src/notices/model.js";

type Defect = ReportUnit["defects"][number];
const defect = (more: Partial<Defect> = {}) => ({ certification: null, ...more }) as Defect;
const certified = defect({ certification: { resolution: "repaired" } as Defect["certification"] });
const unit = (more: Partial<ReportUnit> = {}) =>
  ({
    kind: "truck",
    unitNumber: "102",
    condition: "satisfactory",
    items: [],
    defects: [],
    awaitsReview: false,
    ...more,
  }) as ReportUnit;

describe("an inspection report", () => {
  test("names every unit it covers", () => {
    expect(covers({ units: [unit(), unit({ kind: "trailer", unitNumber: "5301" })] })).toBe(
      "Truck 102, Trailer 5301",
    );
  });

  test("says the worst that was found on any unit", () => {
    expect(found([unit()]).title).toBe("No defects");
    const one = unit({ condition: "defects", defects: [defect()] });
    expect(found([unit(), one])).toEqual({ title: "1 defect", tone: "watch" });
    const bad = unit({ condition: "unsafe", defects: [defect(), defect()] });
    expect(found([one, bad])).toEqual({ title: "Unsafe to drive, 3 defects", tone: "bad" });
    const done = unit({ condition: "unsafe", defects: [certified] });
    expect(found([unit(), done])).toEqual({ title: "1 defect, certified", tone: "quiet" });
  });

  test("waits to be certified, then for a driver to review it", () => {
    expect(waits([unit()])).toBe("");
    expect(waits([unit({ defects: [defect(), certified], awaitsReview: true })])).toBe("1 to certify");
    expect(waits([unit({ defects: [certified], awaitsReview: true })])).toBe("Awaiting driver review");
    expect(waits([unit({ defects: [certified] })])).toBe("");
  });

  test("keeps what wasn't asked apart from what was fine, and leaves defects to their own list", () => {
    const item = (label: string, result: ReportUnit["items"][number]["result"]) => ({
      key: label,
      label,
      required: true,
      result,
    });
    expect(
      answered(
        unit({ items: [item("Brakes", "ok"), item("Lights", "defect"), item("Chains", "not_answered")] }),
      ),
    ).toEqual([
      ["OK", ["Brakes"]],
      ["Not asked", ["Chains"]],
    ]);
  });

  test("says when it came long after it was signed", () => {
    const inspectedAt = "2026-12-22T08:00:00Z";
    expect(cameLate({ inspectedAt, receivedAt: "2026-12-22T08:00:20Z" })).toBe(false);
    expect(cameLate({ inspectedAt, receivedAt: "2026-12-22T11:00:00Z" })).toBe(true);
  });
});

describe("the checklist", () => {
  const was: Checklist = {
    standard: { truck: [], trailer: [] },
    truck: [{ key: "own-1", label: "Chains", category: "other" }],
    trailer: [{ key: "own-2", label: "Straps", category: "other" }],
    askPreTrip: true,
    askPostTrip: true,
  };
  const now = { askPreTrip: true, askPostTrip: true, truck: rowsOf(was.truck), trailer: rowsOf(was.trailer) };

  test("sends nothing where nothing was changed", () => {
    expect(checklistPatch(was, now)).toEqual({});
  });
  test("sends only the list that was changed, keeping the items it had", () => {
    const more = { key: "a row of the form", label: " Load bars ", category: "body" as const };
    expect(checklistPatch(was, { ...now, askPostTrip: false, truck: [...now.truck, more] })).toEqual({
      askPostTrip: false,
      truck: [
        { key: "own-1", label: "Chains", category: "other" },
        { label: "Load bars", category: "body" },
      ],
    });
  });
});

test("a notification of defects found opens the report", () => {
  const me = { scopes: ["olliefms:maintenance:read"] } as unknown as Parameters<typeof pageOf>[1];
  expect(pageOf({ path: "/maintenance/inspections/r1" }, me)).toBe("/maintenance/inspections/r1");
});
