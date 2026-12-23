import type { Body, Result } from "@olliefms/sdk";
import type { Tone } from "../trips/model.js";
import { type Category, unitName } from "./model.js";

export type Report = Result<"maintenance.inspections.get">;
export type ReportUnit = Report["units"][number];
export type Checklist = Result<"maintenance.inspections.getChecklist">;

export const KINDS: Record<Report["kind"], string> = { pre_trip: "Pre-trip", post_trip: "Post-trip" };

/** "Truck 102, Trailer 5301": what a report covers, which needn't be the truck that was driven. */
export const covers = (report: Pick<Report, "units">): string =>
  report.units.map((unit) => unitName({ kind: unit.kind, number: unit.unitNumber })).join(", ");

const defects = (count: number) => (count === 1 ? "1 defect" : `${count} defects`);
const CONDITION: Record<ReportUnit["condition"], { title: string; tone: Tone }> = {
  satisfactory: { title: "No defects", tone: "good" },
  defects: { title: "Defects", tone: "watch" },
  unsafe: { title: "Unsafe to drive", tone: "bad" },
};
/** What the driver found, on one unit or on all a report covers. Once all is certified it is no longer a warning. */
export function found(units: Pick<ReportUnit, "condition" | "defects">[]): { title: string; tone: Tone } {
  const worst = (["unsafe", "defects"] as const).find((c) => units.some(({ condition }) => condition === c));
  if (!worst) return CONDITION.satisfactory;
  const all = units.flatMap((unit) => unit.defects);
  const count = defects(all.length);
  if (all.every((defect) => defect.certification)) return { title: `${count}, certified`, tone: "quiet" };
  return worst === "unsafe"
    ? { title: `${CONDITION.unsafe.title}, ${count}`, tone: "bad" }
    : { title: count, tone: "watch" };
}

/** What a report still waits for. Empty: nothing. */
export function waits(units: Pick<ReportUnit, "defects" | "awaitsReview">[]): string {
  const open = units.flatMap((unit) => unit.defects).filter((defect) => !defect.certification).length;
  if (open) return `${open} to certify`;
  return units.some((unit) => unit.awaitsReview) ? "Awaiting driver review" : "";
}

/** The items of a unit by how they were answered, leaving out those with a defect, which are listed. */
export function answered(unit: Pick<ReportUnit, "items">): [name: string, items: string[]][] {
  const of = (result: ReportUnit["items"][number]["result"]) =>
    unit.items.filter((item) => item.result === result).map(({ label }) => label);
  return (
    [
      ["OK", of("ok")],
      ["Not applicable", of("not_applicable")],
      ["Not asked", of("not_answered")],
    ] satisfies [string, string[]][]
  ).filter(([, items]) => items.length);
}

/** A report signed without signal arrives later, which matters to whoever acts on it. */
export const cameLate = ({ inspectedAt, receivedAt }: Pick<Report, "inspectedAt" | "receivedAt">): boolean =>
  Date.parse(receivedAt) - Date.parse(inspectedAt) > 10 * 60_000;

export type ItemRow = { key: string; known?: string; label: string; category: Category };
export type Own = Checklist["truck"];
export const MOST_ITEMS = 30;

export const rowsOf = (items: Own): ItemRow[] =>
  items.map(({ key, label, category }) => ({ key, known: key, label, category }));

const listOf = (rows: ItemRow[]) =>
  rows.map(({ known, label, category }) => ({
    ...(known ? { key: known } : {}),
    label: label.trim(),
    category,
  }));
const same = (rows: ItemRow[], was: Own) =>
  JSON.stringify(listOf(rows)) === JSON.stringify(listOf(rowsOf(was)));

/** Only the lists and switches that were changed, so what somebody else changed meanwhile stays. */
export function checklistPatch(
  was: Checklist,
  now: Pick<Checklist, "askPreTrip" | "askPostTrip"> & { truck: ItemRow[]; trailer: ItemRow[] },
): Body<"maintenance.inspections.updateChecklist"> {
  return {
    ...(same(now.truck, was.truck) ? {} : { truck: listOf(now.truck) }),
    ...(same(now.trailer, was.trailer) ? {} : { trailer: listOf(now.trailer) }),
    ...(now.askPreTrip === was.askPreTrip ? {} : { askPreTrip: now.askPreTrip }),
    ...(now.askPostTrip === was.askPostTrip ? {} : { askPostTrip: now.askPostTrip }),
  };
}
