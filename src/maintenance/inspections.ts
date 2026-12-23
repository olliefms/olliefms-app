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
/** What the driver found, on one unit or on all a report covers. What is certified is no longer a warning. */
export function found(units: Pick<ReportUnit, "defects">[]): { title: string; tone: Tone } {
  const all = units.flatMap((unit) => unit.defects);
  if (!all.length) return { title: "No defects", tone: "good" };
  const open = all.filter((defect) => !defect.certification);
  const count = defects(all.length);
  if (!open.length) return { title: `${count}, certified`, tone: "quiet" };
  return open.some((defect) => defect.unsafe)
    ? { title: `Unsafe to drive, ${count}`, tone: "bad" }
    : { title: count, tone: "watch" };
}

/** How many defects nobody has certified yet. */
export const uncertified = (units: Pick<ReportUnit, "defects">[]): number =>
  units.flatMap((unit) => unit.defects).filter((defect) => !defect.certification).length;

/** Who has to act on a report next: the shop, or a driver, who signs that the repairs were seen. */
export function waitsOn(units: Pick<ReportUnit, "defects" | "awaitsReview">[]): string {
  const left = uncertified(units);
  if (left) return `${left} to certify`;
  return units.some((unit) => unit.awaitsReview) ? "Driver to review" : "";
}

/**
 * The items of a unit by how they were answered. One with a defect is left out where the defect is listed
 * under it: one defect can stand for two items.
 */
export function answered(unit: Pick<ReportUnit, "items" | "defects">): [name: string, items: string[]][] {
  const of = (result: ReportUnit["items"][number]["result"]) =>
    unit.items.filter((item) => item.result === result).map(({ label }) => label);
  const listed = new Set(unit.defects.map(({ itemKey }) => itemKey));
  const also = unit.items
    .filter((item) => item.result === "defect" && !listed.has(item.key))
    .map(({ label }) => label);
  return (
    [
      ["Also defective", also],
      ["OK", of("ok")],
      ["Not applicable", of("not_applicable")],
      ["Not answered", of("not_answered")],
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

/** Whether anything about to be sent was changed by somebody else since the form was opened. */
export const overtaken = (
  sent: Body<"maintenance.inspections.updateChecklist">,
  was: Checklist,
  now: Checklist,
): boolean =>
  (["truck", "trailer", "askPreTrip", "askPostTrip"] as const).some(
    (name) => sent[name] !== undefined && JSON.stringify(was[name]) !== JSON.stringify(now[name]),
  );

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
