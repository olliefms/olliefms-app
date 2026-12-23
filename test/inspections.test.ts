import { describe, expect, test } from "vitest";
import {
  answered,
  type Checklist,
  cameLate,
  checklistPatch,
  covers,
  found,
  overtaken,
  type ReportUnit,
  rowsOf,
  uncertified,
  waitsOn,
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

  test("warns only of what nobody has certified", () => {
    expect(found([unit()]).title).toBe("No defects");
    const one = unit({ defects: [defect()] });
    expect(found([unit(), one])).toEqual({ title: "1 defect", tone: "watch" });
    const unsafe = defect({ unsafe: true });
    expect(found([one, unit({ defects: [unsafe] })])).toEqual({
      title: "Unsafe to drive, 2 defects",
      tone: "bad",
    });
    const fixed = { ...certified, unsafe: true };
    expect(found([one, unit({ defects: [fixed] })])).toEqual({ title: "2 defects", tone: "watch" });
    expect(found([unit({ defects: [fixed] })])).toEqual({ title: "1 defect, certified", tone: "quiet" });
    expect(uncertified([one, unit({ defects: [fixed, defect()] })])).toBe(2);
  });

  test("keeps what wasn't answered apart from what was fine, and leaves defects to their own list", () => {
    const item = (label: string, result: ReportUnit["items"][number]["result"]) => ({
      key: label,
      label,
      required: true,
      result,
    });
    expect(
      answered(
        unit({
          defects: [defect({ itemKey: "Lights" })],
          items: [
            item("Brakes", "ok"),
            item("Lights", "defect"),
            item("Horn", "defect"),
            item("Chains", "not_answered"),
          ],
        }),
      ),
    ).toEqual([
      ["Also defective", ["Horn"]],
      ["OK", ["Brakes"]],
      ["Not answered", ["Chains"]],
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
  test("doesn't write over a list somebody else changed", () => {
    const theirs = { ...was, trailer: [] };
    expect(overtaken({ truck: [] }, was, theirs)).toBe(false);
    expect(overtaken({ trailer: [{ label: "Tarps" }] }, was, theirs)).toBe(true);
    expect(overtaken({ askPreTrip: false }, was, { ...theirs, askPreTrip: false })).toBe(true);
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

test("a report waits for the shop first, then for a driver", () => {
  const unit = (certified: boolean, awaitsReview: boolean) =>
    ({ awaitsReview, defects: [{ certification: certified ? {} : null }] }) as unknown as Parameters<
      typeof waitsOn
    >[0][number];
  expect(waitsOn([unit(false, true), unit(true, true)])).toBe("1 to certify");
  expect(waitsOn([unit(true, true)])).toBe("Driver to review");
  // A newer report lists the truck's defects, or a driver has signed this one.
  expect(waitsOn([unit(true, false)])).toBe("");
});
